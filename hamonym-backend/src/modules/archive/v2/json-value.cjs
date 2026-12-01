'use strict';

const { invalid } = require('./errors.cjs');

const MAX_BYTES = 2 * 1024 * 1024;
const BAD_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
const pointer = (base, name) => base + '/' + String(name).replace(/~/g, '~0').replace(/\//g, '~1');

function isRecord(value) {
  return value !== null && typeof value === 'object' &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function jsonCopy(value) {
  let nodes = 0;
  const ancestors = new Set();

  function inspect(item, path, depth) {
    if (++nodes > 100000 || depth > 40) invalid(path, 'document-complexity');
    if (item === null || typeof item === 'boolean') return;
    if (typeof item === 'string') {
      if (item.length > MAX_BYTES || /[\u0000\uD800-\uDFFF]/u.test(item)) invalid(path, 'invalid-json-string');
      return;
    }
    if (typeof item === 'number') {
      if (!Number.isFinite(item) || Object.is(item, -0) ||
          (Number.isInteger(item) && !Number.isSafeInteger(item))) invalid(path, 'invalid-json-number');
      return;
    }
    if (!Array.isArray(item) && !isRecord(item)) invalid(path, 'invalid-json-value');
    if (Array.isArray(item) && Object.getPrototypeOf(item) !== Array.prototype) invalid(path, 'invalid-json-array');
    if (ancestors.has(item)) invalid(path, 'cyclic-json-value');
    ancestors.add(item);
    const keys = Reflect.ownKeys(item).filter(key => !(Array.isArray(item) && key === 'length'));
    if (Array.isArray(item) && (keys.length !== item.length ||
        keys.some((key, index) => key !== String(index)))) invalid(path, 'invalid-json-array');
    for (const key of keys) {
      const propertyPath = pointer(path, key);
      const descriptor = Object.getOwnPropertyDescriptor(item, key);
      if (typeof key !== 'string' || /[\u0000\uD800-\uDFFF]/u.test(key) || BAD_KEYS.has(key) || !descriptor.enumerable ||
          !Object.hasOwn(descriptor, 'value')) invalid(propertyPath, 'invalid-json-property');
      inspect(descriptor.value, propertyPath, depth + 1);
    }
    ancestors.delete(item);
  }

  inspect(value, '', 0);
  const encoded = JSON.stringify(value);
  if (Buffer.byteLength(encoded) > MAX_BYTES) invalid('', 'document-size');
  return JSON.parse(encoded);
}

module.exports = { isRecord, jsonCopy, pointer, MAX_BYTES };


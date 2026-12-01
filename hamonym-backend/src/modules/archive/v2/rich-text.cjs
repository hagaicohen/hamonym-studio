'use strict';

const { invalid } = require('./errors.cjs');

const TAG = /^<(\/?)(p|h[2-6]|strong|em|u|ol|ul|li|br)( ?\/| start="[1-9][0-9]{0,3}")?>/;
const BLOCKS = new Set(['p','h2','h3','h4','h5','h6','ol','ul','li']);

function validateRichText(value, path) {
  // Tag grammar intentionally excludes attributes except for ordered-list numbering.
  // Text and entities are preserved exactly, never reparsed as a second HTML fragment.
  const stack = [];
  let cursor = 0;
  while ((cursor = value.indexOf('<', cursor)) !== -1) {
    const match = TAG.exec(value.slice(cursor));
    if (!match) invalid(path, 'unsafe-story-markup');
    const [, closing, tag, attr] = match;
    if ((attr && (tag === 'br' ? !/^ ?\/$/.test(attr) : tag !== 'ol' || !attr.startsWith(' start='))) ||
        (closing && (attr || tag === 'br'))) invalid(path, 'unsafe-story-markup');
    if (closing) {
      if (stack.pop() !== tag) invalid(path, 'unbalanced-story-markup');
    } else if (tag !== 'br') {
      const parent = stack.at(-1);
      if ((tag === 'li' && parent !== 'ol' && parent !== 'ul') ||
          ((parent === 'ol' || parent === 'ul') && tag !== 'li') ||
          (BLOCKS.has(tag) && parent && parent !== 'li' && tag !== 'li')) {
        invalid(path, 'invalid-story-structure');
      }
      stack.push(tag);
      if (stack.length > 20) invalid(path, 'story-markup-depth');
    }
    cursor += match[0].length;
  }
  if (stack.length) invalid(path, 'unbalanced-story-markup');
}

module.exports = { validateRichText };


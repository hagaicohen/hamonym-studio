'use strict';

const { invalid } = require('./errors.cjs');
const { requireSuperAdmin } = require('./principal.cjs');
const { isRecord, jsonCopy, pointer } = require('./json-value.cjs');
const { documentProfile } = require('./studio-profile.cjs');

const CAPABILITIES = Object.freeze({
  mode:'ARCHIVE_READ_ONLY', donate:false, checkout:false, cart:false, recurring:false,
  ambassadorJoin:false, registration:false, rewards:false, publicWrites:false,
  liveFeed:false, polling:false, publish:false, mediaUpload:false,
});

function envelope(value, keys) {
  if (!isRecord(value)) invalid('/','expected-object');
  for (const key of Object.keys(value)) if (!keys.includes(key)) invalid(pointer('',key),'unsupported-field');
  for (const key of keys) if (!Object.hasOwn(value,key)) invalid(pointer('',key),'required-field');
}

function validateFormat(documentFormatVersion, document) {
  if (documentFormatVersion !== 1) invalid('/documentFormatVersion','unsupported-studio-profile');
  documentProfile(document,'/document');
}

function serializeDraft({principal, input}) {
  requireSuperAdmin(principal);
  const payload = jsonCopy(input);
  envelope(payload,['documentFormatVersion','document']);
  validateFormat(payload.documentFormatVersion,payload.document);
  return jsonCopy({archiveDocumentFormat:2,...payload});
}

function loadDraft({principal, storedDocument}) {
  requireSuperAdmin(principal);
  const stored = jsonCopy(storedDocument);
  if (!isRecord(stored)) invalid('/','invalid-stored-document');
  if (!Object.hasOwn(stored,'archiveDocumentFormat')) {
    // Preserve old stored values. The V1 renderer and V1 API retain their existing validator.
    return {archiveDocumentFormat:1,document:stored,capabilities:CAPABILITIES};
  }
  envelope(stored,Object.hasOwn(stored,'privateMedia')
    ? ['archiveDocumentFormat','documentFormatVersion','document','privateMedia']
    : ['archiveDocumentFormat','documentFormatVersion','document']);
  if (Object.hasOwn(stored,'privateMedia') && (!Array.isArray(stored.privateMedia) || stored.privateMedia.length > 100)) {
    invalid('/privateMedia','invalid-stored-private-media');
  }
  if (stored.archiveDocumentFormat !== 2) invalid('/archiveDocumentFormat','unsupported-archive-format');
  validateFormat(stored.documentFormatVersion,stored.document);
  return {...stored,capabilities:CAPABILITIES};
}

module.exports = { serializeDraft, loadDraft };


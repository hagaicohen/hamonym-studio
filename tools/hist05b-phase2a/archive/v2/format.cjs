'use strict';

// The presence of a format marker reserves the document for versioned readers.
const isVersioned = document => document != null && Object.hasOwn(document, 'archiveDocumentFormat');
const legacySql = alias => `NOT (${alias}.document ? 'archiveDocumentFormat')`;

module.exports = { isVersioned, legacySql };

'use strict';

class ArchiveContractError extends Error {
  constructor(status, code, path = '') {
    super(code);
    this.name = 'ArchiveContractError';
    this.status = status;
    this.code = code;
    this.issues = path ? [{ path, reason: code }] : [];
  }
}

function invalid(path, reason) {
  throw new ArchiveContractError(422, reason, path || '/');
}

module.exports = { ArchiveContractError, invalid };


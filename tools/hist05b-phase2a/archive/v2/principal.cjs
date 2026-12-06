'use strict';

const { ArchiveContractError } = require('./errors.cjs');

function requireSuperAdmin(principal) {
  if (!principal) throw new ArchiveContractError(401,'authentication-required');
  if (principal.isSuperAdmin !== true) throw new ArchiveContractError(403,'super-admin-required');
}

module.exports = { requireSuperAdmin };

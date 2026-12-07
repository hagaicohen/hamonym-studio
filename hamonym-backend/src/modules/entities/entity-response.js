const credentialFields = [
  'cardcom_terminal_number', 'cardcom_api_username', 'cardcom_api_password_encrypted',
  'cardcom_terminal', 'cardcom_api_name', 'cardcom_api_password'
];

function entityResponse(row) {
  if (!row) return row;
  const safe = { ...row };
  safe.cardcom_configured = Boolean(
    row.cardcom_terminal_number && row.cardcom_api_username && row.cardcom_api_password_encrypted
  );
  for (const field of credentialFields) delete safe[field];
  return safe;
}

module.exports = { credentialFields, entityResponse };

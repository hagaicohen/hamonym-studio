function safeErrorMeta(error) {
  const status = error?.response?.status ?? error?.statusCode;
  const responseCode = error?.response?.data?.ResponseCode;
  const code = error?.code;
  return {
    code: typeof code === 'string' && (/^(?:ERR_[A-Z_]+|E[A-Z_]+|[0-9A-Z]{5})$/.test(code)) ? code : undefined,
    httpStatus: Number.isInteger(status) && status >= 100 && status <= 599 ? status : undefined,
    providerCode: (typeof responseCode === 'number' || typeof responseCode === 'string') &&
      /^-?\d{1,8}$/.test(String(responseCode)) ? Number(responseCode) : undefined,
  };
}

// Express route templates carry no parameters. Never fall back to the raw URL,
// even for an unmatched route or when middleware rejected the request.
function safeRequestRoute(req) {
  const route = req.route?.path;
  return typeof route === 'string' && route.startsWith('/') ? route : '[no route template]';
}

module.exports = { safeErrorMeta, safeRequestRoute };

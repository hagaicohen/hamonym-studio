// Keep v11 Int64 identifiers exact before the default Axios JSON conversion.
// Consume quoted strings atomically so numbers in strings are never rewritten.
module.exports = function parseLpResult(raw) {
  if (typeof raw !== 'string') return raw;
  return JSON.parse(raw.replace(/"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g,
    token => /^-?\d{16,}$/.test(token) ? JSON.stringify(token) : token));
};

const amountFormat = new Intl.NumberFormat('he-IL', {maximumFractionDigits: 2});

/** Use the reported currency only. Unitless amounts stay unitless. */
export function formatPortalAmount(value: string | number | null | undefined, currency?: string | null): string {
  if (value == null || typeof value === 'string' && !/^-?\d+(?:\.\d+)?$/.test(value.trim())) return '—';
  const amount = Number(value);
  if (!Number.isFinite(amount)) return '—';
  if (!currency || !/^[A-Z]{3}$/.test(currency) || !Intl.supportedValuesOf('currency').includes(currency)) {
    return amountFormat.format(amount);
  }
  return new Intl.NumberFormat('he-IL', {style:'currency',currency,currencyDisplay:'narrowSymbol',
    minimumFractionDigits:0}).format(amount);
}

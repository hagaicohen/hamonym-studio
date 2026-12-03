export function opensCustomDonation(selection: string | null, allowed: boolean): boolean {
  return allowed && selection === 'other';
}

export function donationAmountValue(
  selection: string | null, input: string, presets?: readonly { amount?: unknown }[],
): number {
  const value = selection === 'other'
    ? Number(input.replace(/[₪,\s]/g, ''))
    : selection === null ? 0 : Number(presets?.[Number(selection)]?.amount);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

export function formatCustomDonationInput(value: string, caret: number): { text: string; caret: number } {
  const digitCount = value.slice(0, caret).replace(/[^0-9]/g, '').length;
  const text = value.replace(/[^0-9]/g, '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  let offset = 0;
  let seen = 0;
  while (offset < text.length && seen < digitCount) {
    if (text[offset] !== ',') seen++;
    offset++;
  }
  return { text, caret: offset };
}

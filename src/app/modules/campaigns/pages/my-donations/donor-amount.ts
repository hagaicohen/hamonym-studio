import { draftCents } from './giving-draft';

export function editAmount(raw: string) {
  if (raw === '') return { text: '', cents: null };
  if (!/^\d+(?:\.\d{0,2})?$/.test(raw)) return null;
  const [whole, fraction] = raw.split('.');
  const digits = whole.replace(/^0+(?=\d)/, '');
  const cents = draftCents(digits + (fraction ? '.' + fraction : ''));
  if (cents === null) return null;
  const text = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (fraction === undefined ? '' : '.' + fraction);
  return { text, cents };
}

export function pastedAmount(value: string) {
  const input = value.trim();
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(input)) return null;
  return input.replace(/,/g, '');
}

export function caretAt(text: string, digits: number) {
  let at = 0;
  while (at < text.length && digits > 0) {
    if (text[at++] !== ',') digits--;
  }
  return at;
}

import { validCampaignSlug } from '../simple-studio/studio-slug';

export { validCampaignSlug };

export function availableSlugFormat(value: string) {
  return validCampaignSlug(value) && !generatedSlug(value) && !/^(create|discover)$/i.test(value);
}

// Parse only a single segment. Never let URL normalization collapse slashes or dot segments.
export function enteredSlug(value: string, baseUri: string): string {
  const input = value.trim();
  const prefix = new URL('/campaigns/', baseUri).href;
  const segment = input.startsWith(prefix) ? input.slice(prefix.length) : input;
  if (!segment || /[/?#\\]/.test(segment)) return input;
  try {
    const decoded = decodeURIComponent(segment);
    if (/[/?#%\\]/.test(decoded)) return input;
    return decoded.normalize('NFC').replace(/ +/g, '-');
  } catch { return input; }
}

// The server names an unsaved address draft-<timestamp>-<random>. It is never a chosen address.
export function generatedSlug(slug: string | undefined): boolean {
  return /^draft-\d{13}-[a-z0-9]{5}$/.test(slug ?? '');
}

function shape(value: string): string {
  return value.normalize('NFC').toLowerCase().trim()
    .replace(/[\s_]+/gu, '-')
    .replace(/[^\p{L}\p{N}-]/gu, '')
    .replace(/-+/g, '-')
    .slice(0, 70)
    .replace(/^-+|-+$/g, '');
}

export function hebrewSlug(title: string): string {
  return shape(title.replace(/[\u0591-\u05C7]/g, ''));
}

const LETTERS: Record<string, string> = {
  'א':'a','ב':'b','ג':'g','ד':'d','ה':'h','ו':'v','ז':'z','ח':'ch','ט':'t','י':'y','כ':'k','ך':'ch','ל':'l',
  'מ':'m','ם':'m','נ':'n','ן':'n','ס':'s','ע':'a','פ':'p','ף':'f','צ':'tz','ץ':'tz','ק':'k','ר':'r','ש':'sh','ת':'t',
};

// A vocalized suggestion only. Unpointed Hebrew does not encode every vowel.
function transliterate(word: string): string {
  if (word === 'קמפיין') return 'kampain';
  if (word === 'שבת') return 'shabbat';
  if (word === 'ירושלים') return 'yerushalayim';
  const letters = [...word];
  return letters.map((letter, i) => {
    if (letter === 'ו' && i > 0) return 'o';
    if (letter === 'י' && i > 0) return 'i';
    if (letter === 'ה' && i === letters.length - 1 && i > 0) return 'a';
    const next = letters[i+1];
    const vowel = next && !'האויע'.includes(next) && (i === 0 || !'אויע'.includes(letter)) &&
      (i === 0 || (i % 2 === 0 && !'אויע'.includes(letters[i-1]))) ? 'a' : '';
    return LETTERS[letter] + vowel;
  }).join('');
}

export function englishSlug(title: string): string {
  const latin = title.replace(/[\u0591-\u05C7'"׳״]/g, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[א-ת]+/gu, transliterate);
  return shape(latin).replace(/[^a-z0-9-]/g, '').replace(/-+/g, '-').replace(/^-+|-+$/g, '');
}

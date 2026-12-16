/** Canvas routes use the same section and field identifiers as the existing Inspector. */
export interface CanvasSectionTarget {
  part: string;
  label: string;
  field: string;
  secondary?: string;
  colors?: readonly { field: string; label: string }[];
  module?: 'ambassadors' | 'donors' | 'rewards' | 'updates' | 'comments' | 'sponsors' | 'races';
}

export function canvasRecordId(record: Record<string, unknown>): string | null {
  const id = record['businessId'] ?? record['id'];
  if (typeof id === 'number' && Number.isFinite(id)) return String(id);
  return typeof id === 'string' && id.trim() ? id : null;
}

export const CANVAS_SECTIONS: Readonly<Record<string, CanvasSectionTarget>> = {
  header: { part: 'header', colors: [{ field: 'bg', label: 'רקע' }, { field: 'textColor', label: 'טקסט' }], label: 'כותרת עליונה', field: 'logo', secondary: 'action' },
  hero: { part: 'hero', label: 'פתיחת הקמפיין', field: 'image', secondary: 'title' },
  campaignInfo: { part: 'campaignInfo', label: 'מידע על הקמפיין', field: 'layout', secondary: 'manager' },
  title: { part: 'title', label: 'כותרת גוף הקמפיין', field: 'title', secondary: 'subtitle' },
  stats: { part: 'stats', label: 'נתוני גיוס', field: 'showRaised', secondary: 'showProgress' },
  donationBox: { part: 'donationBox', colors: [{ field: 'boxBg', label: 'רקע' }, { field: 'boxText', label: 'טקסט' }, { field: 'boxAccent', label: 'הדגשה' }], label: 'תיבת התרומה', field: 'boxHeading', secondary: 'boxLayout' },
  donate: { part: 'donate', colors: [{ field: 'bg', label: 'רקע' }, { field: 'textColor', label: 'טקסט' }, { field: 'borderColor', label: 'מסגרת' }], label: 'כפתור התרומה', field: 'text', secondary: 'bg' },
  rewards: { part: 'rewards', module: 'rewards', label: 'תשורות', field: 'heading', secondary: 'layout' },
  share: { part: 'share', colors: [{ field: 'bg', label: 'רקע' }, { field: 'color', label: 'טקסט' }], label: 'שיתוף', field: 'text', secondary: 'mode' },
  nav: { part: 'nav', colors: [{ field: 'bg', label: 'רקע' }, { field: 'color', label: 'טקסט' }, { field: 'activeColor', label: 'הדגשה' }], label: 'ניווט', field: 'items', secondary: 'mobileStyle' },
  story: { part: 'story', label: 'סיפור הקמפיין', field: 'heading' },
  ambassadors: { part: 'ambassadors', module: 'ambassadors', label: 'שגרירים', field: 'heading', secondary: 'layout' },
  donors: { part: 'donors', module: 'donors', label: 'תורמים', field: 'heading', secondary: 'layout' },
  updates: { part: 'updates', module: 'updates', label: 'עדכונים', field: 'heading', secondary: 'layout' },
  comments: { part: 'comments', module: 'comments', label: 'תגובות', field: 'heading', secondary: 'layout' },
  sponsors: { part: 'sponsors', module: 'sponsors', label: 'שותפים', field: 'heading', secondary: 'layout' },
  footer: { part: 'footer', colors: [{ field: 'bg', label: 'רקע' }, { field: 'textColor', label: 'טקסט' }, { field: 'accent', label: 'הדגשה' }], label: 'תחתית הדף', field: 'footerRightTitle', secondary: 'bg' },
  theme: { part: 'theme', colors: [{ field: 'primary', label: 'הדגשה' }, { field: 'ink', label: 'טקסט' }, { field: 'surface', label: 'רקע' }], label: 'עיצוב כללי', field: 'font', secondary: 'primary' },
  races: { part: 'races', module: 'races', label: 'מסלולי הרשמה', field: 'heading', secondary: 'layout' },
};

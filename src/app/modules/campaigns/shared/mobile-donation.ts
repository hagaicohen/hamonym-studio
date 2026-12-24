import type { CampaignDraft } from '../services/campaign-studio-state.service';

export const CAMPAIGN_ENDED = 'הקמפיין הסתיים ולא ניתן לבצע תרומות נוספות';

type DonationCampaign = Pick<CampaignDraft, 'status' | 'isHidden' | 'campaignLifecycle' | 'endDateTime'>;

export function mobileDonationAvailable(draft: DonationCampaign): boolean {
  return !draft.isHidden && (draft.status === 'published' || draft.status === 'ended');
}

export function donationEnded(draft: DonationCampaign): boolean {
  const end = draft.endDateTime;
  return draft.status === 'ended' || (draft.campaignLifecycle !== 'ongoing' && !!end && !(Date.parse(end) > Date.now()));
}

export function jerusalemEnd(instant: string): string {
  const time = Date.parse(instant);
  if (!Number.isFinite(time)) return '';
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(time).replace(' ', 'T');
}

/** Select a legible label without altering the saved campaign color. */
export function donationLabelColor(background: string): string {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(background.trim());
  if (!match) return '#fff';
  const hex = match[1].length === 3 ? match[1].replace(/./g, '$&$&') : match[1];
  const [r, g, b] = [0, 2, 4].map(offset => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#000' : '#fff';
}

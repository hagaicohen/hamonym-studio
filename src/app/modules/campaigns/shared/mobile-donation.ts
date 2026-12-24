import type { CampaignDraft } from '../services/campaign-studio-state.service';

export function mobileDonationAvailable(
  draft: Pick<CampaignDraft, 'status' | 'isHidden' | 'campaignLifecycle' | 'endDateTime'>,
  fallbackEnd?: string,
): boolean {
  if (draft.status !== 'published' || draft.isHidden) return false;
  const end = draft.endDateTime || fallbackEnd;
  return draft.campaignLifecycle === 'ongoing' || !end || Date.parse(end) > Date.now();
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

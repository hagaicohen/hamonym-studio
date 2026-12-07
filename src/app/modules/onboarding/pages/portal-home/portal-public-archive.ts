import manifest from './portal-public-archive.json';
import type { PortalSettings } from './portal-settings.service';

interface PublicMetric {
  value: string;
  currency: string | null;
}

export interface PublicArchiveCard {
  id: string;
  approvalReference: string;
  title: string;
  organizer: string | null;
  description: string | null;
  category: string | null;
  accent: string | null;
  studioAccent: string | null;
  raised: PublicMetric | null;
  target: PublicMetric | null;
  comparable: boolean;
  supporters: string | null;
  storyPath: string | null;
  cover: {file:string; width:number; height:number} | null;
}

export const PUBLIC_ARCHIVE_CARDS: readonly PublicArchiveCard[] = manifest.campaigns;
export const PUBLIC_ARCHIVE_DEFAULT_ACCENT = manifest.defaultAccent;
export const PUBLIC_ARCHIVE_VISIBLE = manifest.historicalVisible;
export const PUBLIC_ARCHIVE_CATEGORY_ACCENTS: Readonly<Record<string,string>> = manifest.categoryAccents;

export function publicArchiveAccent(campaign: PublicArchiveCard, settings: PortalSettings): string {
  const category = settings.categories.find(row => row.id === campaign.category);
  const categoryAccent = category ? category.accent : PUBLIC_ARCHIVE_CATEGORY_ACCENTS[campaign.category ?? ''];
  const overrides = settings.publicArchiveAccents;
  const campaignAccent = overrides && Object.hasOwn(overrides,campaign.id) ? overrides[campaign.id] : campaign.accent;
  return campaign.studioAccent ?? campaignAccent ?? categoryAccent ??
    ((settings.layoutConfigured ?? !!settings.revision) ? settings.defaultAccent : PUBLIC_ARCHIVE_DEFAULT_ACCENT);
}

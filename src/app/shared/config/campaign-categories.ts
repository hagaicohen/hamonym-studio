import { CATEGORY_CATALOG } from './shared-category-catalog';
export interface CampaignCategory { id: string; label: string; icon: string; sub: string[]; }
export const CAMPAIGN_CATEGORY_CATALOG: CampaignCategory[] = CATEGORY_CATALOG.flatMap(row =>
  row.campaign ? [{ id:row.id, ...row.campaign }] : []);

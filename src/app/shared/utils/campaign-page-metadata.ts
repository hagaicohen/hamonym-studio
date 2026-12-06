import { Meta, Title } from '@angular/platform-browser';
import { campaignDisplayText } from './campaign-display-text';

export function setCampaignPageMetadata(
  title: Title, meta: Meta, name: unknown, description: unknown, browserTitle?: string,
): string {
  const cleanName = campaignDisplayText(name);
  const cleanDescription = campaignDisplayText(description);
  title.setTitle(browserTitle || cleanName || 'המונים');
  for (const [attribute, key, content] of [
    ['property','og:title',cleanName],
    ['name','twitter:title',cleanName],
    ['name','description',cleanDescription],
    ['property','og:description',cleanDescription],
  ] as const) {
    if (content) meta.updateTag({[attribute]:key,content}, `${attribute}="${key}"`);
    else meta.removeTag(`${attribute}="${key}"`);
  }
  return cleanName;
}

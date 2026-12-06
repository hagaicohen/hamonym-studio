import { Observable, catchError, combineLatest, map, of, startWith, timeout } from 'rxjs';
import { campaignCategoryId } from '../../../shared/config/shared-category-catalog';
import { CAMPAIGN_CATEGORY_CATALOG } from '../../../shared/config/campaign-categories';
import type { ArchiveApiService, ConvertedArchivePreview } from './archive-api.service';

interface ArchiveFact {
  sourceValue: string | null;
  proposal: string | null;
  manualValue: string | null;
}

export interface HistoricalHeroFacts {
  manager: ArchiveFact;
  location: ArchiveFact;
  category: ArchiveFact;
  title?: ArchiveFact;
  summary?: ArchiveFact;
  organizer?: ArchiveFact;
  hero?: ArchiveFact;
  showCatalogStrip?: boolean;
  privatePreview?: boolean;
  organizationManager?: {name: string; verified: true; approvedForDisplay: true};
}

export function applyHistoricalHeroFacts(document: ConvertedArchivePreview['document'], facts: HistoricalHeroFacts): void {
  const hero = document.content['hero'];
  const title = document.content['title'];
  if (hero && facts.title?.manualValue != null) hero['title'] = facts.title.manualValue;
  if (hero && facts.organizer?.manualValue != null) hero['subtitle'] = facts.organizer.manualValue;
  if (hero && facts.hero?.manualValue) hero['splitEnabled'] = facts.hero.manualValue === 'split';
  if (title && facts.summary?.manualValue != null) title['description'] = facts.summary.manualValue;

  const info = document.content['campaignInfo'] ?? {};
  if (facts.showCatalogStrip) {
    const resolve = (fact: ArchiveFact | undefined) =>
      String(fact?.manualValue ?? fact?.sourceValue ?? '').trim();
    const manager = resolve(facts.manager);
    const organizer = resolve(facts.organizer);
    const location = resolve(facts.location) || 'כל הארץ';
    const categoryId = campaignCategoryId(resolve(facts.category));
    const category = CAMPAIGN_CATEGORY_CATALOG.find(item => item.id === categoryId);
    const organizationManager = facts.organizationManager?.verified === true && facts.organizationManager.approvedForDisplay === true
      ? facts.organizationManager.name.trim() : '';
    const categoryText = category?.label ?? '';
    document.content['campaignInfo'] = {...info, layout:'strip', catalogStrip:true, attachToHero:true,
      manager, organizer, organizationManager, location, categoryId:category?.id, privatePortal: facts.privatePreview === true, category:categoryText, categoryIcon:category?.icon ?? info['categoryIcon'],
      showManager:!!manager, showLocation:!!location, showCategory:!!categoryText, showCountdown:false};
    document.visible['campaignInfo'] = !!(manager || organizer || location || categoryText);
    document.deviceVisibility = {...document.deviceVisibility, campaignInfo:'both'};
    for (const order of Object.values(document.sectionOrder ?? {})) {
      const previous = order.indexOf('campaignInfo');
      if (previous >= 0) order.splice(previous,1);
      order.splice(order.indexOf('hero') + 1, 0, 'campaignInfo');
    }

    return;
  }
  const hasExistingInfo = ['manager', 'location', 'category'].some(key => String(info[key] ?? '').trim());
  const preserve = hasExistingInfo || document.visible['campaignInfo'] === true;
  if (preserve && [facts.manager, facts.location, facts.category].every(field => field.manualValue === null)) return;

  const manager = facts.manager.manualValue ?? (preserve ? String(info['manager'] ?? '') : facts.manager.sourceValue);
  const location = facts.location.manualValue ?? (preserve ? String(info['location'] ?? '') : facts.location.sourceValue);
  const categoryId = facts.category.manualValue ?? (preserve ? null : facts.category.sourceValue ?? facts.category.proposal);
  const category = CAMPAIGN_CATEGORY_CATALOG.find(item => item.id === categoryId);
  const existingCategory = preserve && facts.category.manualValue === null ? String(info['category'] ?? '') : '';
  if (!preserve && !manager && !location && !category) return;

  const inferred = !facts.category.manualValue && !facts.category.sourceValue;
  document.content['campaignInfo'] = {
    ...info,
    layout: 'strip',
    manager: manager ?? '',
    showManager: preserve && facts.manager.manualValue === null ? info['showManager'] : !!manager,
    location: location ?? '',
    showLocation: preserve && facts.location.manualValue === null ? info['showLocation'] : !!location,
    category: category ? category.label + (inferred ? ' (מוצעת)' : '') : existingCategory,
    categoryIcon: category?.icon ?? (existingCategory ? info['categoryIcon'] : undefined),
    subcategory: existingCategory ? info['subcategory'] : '',
    showCategory: existingCategory ? info['showCategory'] : !!category,
    showCountdown: false,
  };
  const newlyVisible = (!!facts.manager.manualValue || !!facts.location.manualValue || !!category);
  if ((preserve && document.visible['campaignInfo'] !== true && !newlyVisible) ||
      (!manager && !location && !category && !existingCategory)) return;
  document.visible['campaignInfo'] = true;
  document.deviceVisibility = { ...document.deviceVisibility, campaignInfo: 'both' };
  for (const order of Object.values(document.sectionOrder ?? {})) {
    if (!order.includes('campaignInfo')) order.splice(order.indexOf('hero') + 1, 0, 'campaignInfo');
  }
}

export function withLocalHistoricalHeroFacts<T extends { document: ConvertedArchivePreview['document'] }>(
  preview: Observable<T>, api: ArchiveApiService, id: string,
): Observable<T> {
  const source: Observable<HistoricalHeroFacts | null> = api.localHistoricalHeroFacts(id);
  const facts = source.pipe(
    timeout(5000), catchError(() => of(null)), startWith(null),
  );
  return combineLatest([preview, facts]).pipe(map(([projection, value]) => {
    if (!value) return projection;
    const document = structuredClone(projection.document);
    applyHistoricalHeroFacts(document, value);
    return { ...projection, document };
  }));
}

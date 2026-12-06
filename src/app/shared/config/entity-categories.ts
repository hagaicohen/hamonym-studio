import { CATEGORY_CATALOG } from './shared-category-catalog';
export interface EntityCategory {
  id: string;
  label: string;
}

const RAW_ENTITY_CATEGORIES: EntityCategory[] = CATEGORY_CATALOG.flatMap(row =>
  row.entityLabel ? [{ id:row.id, label:row.entityLabel }] : []);

const HEBREW_COLLATOR = new Intl.Collator('he-IL', { sensitivity: 'base' });

// Sorted alphabetically (he-IL collation) by label — every consumer (dropdown
// and chip pickers alike) imports this single ordered array, so sorting it
// once here keeps them all in sync automatically. "אחר" (Other) is pinned
// last regardless — it starts with א like several real categories, and
// alphabetizing it in would bury it near the top instead of at the
// conventional catch-all spot.
export const ENTITY_CATEGORIES: EntityCategory[] = [
  ...RAW_ENTITY_CATEGORIES
    .filter((c) => c.id !== 'other')
    .sort((a, b) => HEBREW_COLLATOR.compare(a.label, b.label)),
  ...RAW_ENTITY_CATEGORIES.filter((c) => c.id === 'other'),
];

export const categoryKey = (id: string): string => `categories.${id}`;

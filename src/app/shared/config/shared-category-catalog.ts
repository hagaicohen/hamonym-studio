import catalog from './category-catalog.json';
import { signal } from '@angular/core';

export interface SharedCategory {
  id: string;
  entityLabel?: string;
  campaign?: { label: string; icon: string; sub: string[] };
}

/** Existing identifiers remain unchanged. Domain labels are retained for legacy documents. */
export const CATEGORY_CATALOG: readonly SharedCategory[] = catalog;

const presentation = signal<ReadonlyMap<string,{label:string;icon:string}>>(new Map());
export function setCategoryPresentation(rows: ReadonlyArray<{id:string;label:string;icon:string}>): void {
  presentation.set(new Map(rows.map(row=>[row.id,row])));
}
export function categoryPresentation(id: string) {
  return presentation().get(id);
}

export function categoryLabelOverride(id: string): string | undefined {
  const category = CATEGORY_CATALOG.find(row => row.id === id);
  const original = category?.campaign?.label || category?.entityLabel || id;
  const label = categoryPresentation(id)?.label;
  return label !== original ? label : undefined;
}

// Campaigns created with the older editor can store its exact catalog label.
// This lookup reads that representation without joining unrelated IDs by name.
export function campaignCategoryId(value: string | null): string | null {
  return CATEGORY_CATALOG.find(row=>row.id===value)?.id ??
    CATEGORY_CATALOG.find(row=>row.campaign?.label===value)?.id ?? null;
}

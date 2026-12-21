import { GivingDraft, GivingTarget, draftCents, paymentYear } from './giving-draft';
import { CATEGORY_CATALOG, campaignCategoryId, categorySearchText, sharedCategoryName, setCategoryPresentation } from '../../../../shared/config/shared-category-catalog';

describe('R2 private planning', () => {
  const target: GivingTarget = {kind:'campaign', id:'1', label:'A'};
  let draft: GivingDraft;
  beforeEach(() => { draft = new GivingDraft({kind:'personal',userId:'1'}); });
  it('retains explicit amounts when adding a preferred target twice', () => {
    draft.add(target);
    draft.allocations.get('campaign:1')!.cents = 200;
    draft.add(target);
    draft.toggle(target);
    draft.toggle(target);
    expect(draft.balance(0)).toBe(-200);
    expect(draft.preferences.size).toBe(0);
  });
  it('splits exact cents after counting commitments once and separates target types', () => {
    draft.budget = 1000;
    draft.includeExisting = true;
    draft.add(target);
    draft.add({...target,kind:'organization'});
    draft.distribute(101);
    expect([...draft.allocations.values()].map(row=>row.cents)).toEqual([450,449]);
    expect(draft.balance(101)).toBe(0);
    expect(draft.balance(null)).toBeNull();
    draft.distribute(1100);
    expect(draft.balance(1100)).toBe(-999);
  });
  it('does not share state between personal and organizational drafts', () => {
    draft.add(target);
    expect(new GivingDraft({kind:'organization', organizationId:'1'}).allocations.size).toBe(0);
  });
  it('rejects negative, sub-cent, empty and out-of-range amounts', () => {
    for (const n of [-1,0.009,null,1000001]) expect(draftCents(n)).toBeNull();
    expect(draftCents(25.04)).toBe(2504);
  });
  it('groups payments by the year displayed, without inventing dates', () => {
    expect(paymentYear('2025-12-31T23:59:00.000Z')).toBe('2025');
    expect(paymentYear(null)).toBe('');
  });
  it('applies a published name without altering the historical selection', () => {
    try {
      setCategoryPresentation([{id:'health',label:'Published',icon:'heart'}]);
      expect(sharedCategoryName('health')).toBe('Published');
      expect(campaignCategoryId('health')).toBe('health');
    } finally {
      setCategoryPresentation([]);
    }
    expect(sharedCategoryName('health')).toBe(CATEGORY_CATALOG.find(row=>row.id==='health')!.campaign!.label);
  });
  it('preserves identifiers and both historical label sets for search', () => {
    expect(new Set(CATEGORY_CATALOG.map(c=>c.id)).size).toBe(CATEGORY_CATALOG.length);
    for (const c of CATEGORY_CATALOG) {
      expect(campaignCategoryId(c.id)).toBe(c.id);
      if (c.entityLabel) expect(categorySearchText(c.id)).toContain(c.entityLabel);
      if (c.campaign) {
        expect(categorySearchText(c.id)).toContain(c.campaign.label);
        expect(campaignCategoryId(c.campaign.label)).toBe(c.id);
      }
    }
  });
});

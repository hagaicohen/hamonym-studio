import type { DonationAmbassador } from './cart.types';
import { Injectable, computed, inject, signal } from '@angular/core';
import { CampaignStateService } from '../core/campaign-state.service';
import { CartCampaign, CartEntry, RaceCartInput, formatCurrency, lineQty, lineTotal } from './cart.types';

const EMPTY_CAMPAIGN: CartCampaign = { content: { donate: { boxAmounts: [] }, rewards: { items: [] } }, management: { modules: { races: { items: [] } } } };
const SEED_ELEMENT_ID = 'ham-cart-seed';


const newId = () => String(Date.now()) + '-' + Math.random().toString(36).slice(2, 8);

/**
 * Session cart shared by reward cards and checkout. Selection itself never charges.
 */
@Injectable({ providedIn: 'root' })
export class CartStoreService {
  private readonly campaignState = inject(CampaignStateService);
  private seedCampaign?: CartCampaign;
  private readonly ambassador = signal<string | undefined>(undefined);
  private get pageAmbassadorId() { return this.ambassador(); }
  private selectedAmbassadorId?: string;
  setPageAmbassador(id?: string): void {
    this.ambassador.set(id);
    this.selectedAmbassadorId = undefined;
  }
  selectDonationAmbassador(id?: string): void { this.selectedAmbassadorId = id; }
  private get donationAmbassadorId(): string | undefined { return this.selectedAmbassadorId ?? this.pageAmbassadorId; }
  private publicCampaign?: CartCampaign;
  usePublicCampaign(campaign: CartCampaign): void { this.publicCampaign = campaign; }
  readonly entries = signal<CartEntry[]>([]);
  readonly toast = signal<{ text: string; id: number } | null>(null);

  readonly count = computed(() => this.entries().reduce((n, x) => n + lineQty(x), 0));
  readonly grandTotal = computed(() => this.entries().reduce((a, x) => a + lineTotal(x), 0));
  readonly dueNow = computed(() => this.entries().reduce((a, x) => a + (+x.price || 0) * lineQty(x), 0));
  readonly hasRecurring = computed(() => this.entries().some(x => x.recurring));
  rewardIndex(entry: CartEntry): number {
    if (!entry || entry.kind !== 'reward') return -1;
    const rows = this.campaign().content?.rewards?.items ?? [];
    if (entry.businessId) return rows.findIndex(r => (r.businessId || r.id) === entry.businessId);
    const i = entry.sourceIndex ?? -1;
    return rows[i] && !rows[i].businessId && !rows[i].id ? i : -1;
  }
  rewardQuantity(index: number): number {
    return this.entries().reduce((sum,item)=>sum + (item.ambassadorId===this.pageAmbassadorId &&
      this.rewardIndex(item)===index && item.qty>0 ? item.qty : 0),0);
  }
  readonly selectedRewards = computed(() => new Set(this.entries()
    .filter(x=>x.qty>0 && x.ambassadorId===this.pageAmbassadorId)
    .map(x=>this.rewardIndex(x)).filter(i=>i>=0)));
  /** Refresh OnPush tiles after external cart updates as well as after rendering. */
  readonly tileSync = signal(0);
  private readonly tiles = new Set<{ refresh(): void }>();
  /** A live tile of the page (until it is destroyed). */
  addTile(tile: { refresh(): void }): void { this.tiles.add(tile); }
  removeTile(tile: { refresh(): void }): void { this.tiles.delete(tile); }
  /** The sync: every live tile renders its state now (the old DOM sync was synchronous, also after a render from outside Angular). */
  syncTiles(): void {
    this.tileSync.update(n => n + 1);
    this.tiles.forEach(tile => tile.refresh());
  }

  /** Reads a static seed when the page is a standalone export. */
  loadSeed(): void {
    try {
      const seed = JSON.parse(document.getElementById(SEED_ELEMENT_ID)?.textContent || 'null') as { campaign?: CartCampaign; cart?: CartEntry[] } | null;
      this.seedCampaign = seed?.campaign;
      if (Array.isArray(seed?.cart)) this.entries.set(seed!.cart.map(x => ({ ...x })));
    } catch { /* invalid seed */ }
  }

  campaign(): CartCampaign {
    if (this.publicCampaign) return this.publicCampaign;
    const live = this.campaignState.peek() as CartCampaign | undefined;
    if (live?.content) return live;
    return this.seedCampaign || EMPTY_CAMPAIGN;
  }

  notify(text: string): void { this.toast.set({ text, id: Date.now() }); }

  private update(fn: (list: CartEntry[]) => CartEntry[]): void { this.entries.update(list => fn([...list])); }

  addReward(index: number): boolean {
    if (!Number.isInteger(index) || index<0) return false;
    const reward = this.campaign().content?.rewards?.items?.[index];
    if (!reward) return false;
    const price = Number(reward.amount);
    if (!Number.isFinite(price) || price < 0) { this.notify('מחיר התשורה אינו תקין'); return false; }
    const match = this.entries().find(x => this.rewardIndex(x) === index && x.ambassadorId === this.pageAmbassadorId);
    const selectedQty = this.entries().filter(x => this.rewardIndex(x) === index)
      .reduce((total, x) => total + x.qty, 0);
    if (reward.stockEnabled && selectedQty >= Number(reward.quantity || 0)) { this.notify('לא נותר מלאי לתשורה הזו'); return false; }
    this.update(list => match
      ? list.map(x => x === match ? { ...x, qty: x.qty + 1 } : x)
      : [...list, { uid: newId(), kind: 'reward', ambassadorId: this.pageAmbassadorId, businessId:reward.businessId || reward.id, sourceIndex: index, title: String(reward.name || 'תשורה'), info: String(reward.description || ''), price, qty: 1 }]);
    this.notify('התשורה נוספה לסל');
    return true;
  }

  toggleReward(index: number): boolean {
    if (!Number.isInteger(index) || index<0) return false;
    const isReward = (x: CartEntry) => this.rewardIndex(x) === index && x.ambassadorId === this.pageAmbassadorId;
    if (!this.entries().some(isReward)) return this.addReward(index);
    this.update(list => list.filter(x => !isReward(x)));
    this.notify('בחירת התשורה בוטלה');
    return true;
  }

  /** Adds (or replaces) the donation chosen in a rendered donation box. */
  addDonation(box: Element | null, ambassador?: DonationAmbassador, presets = this.campaign().content?.donate?.boxAmounts): boolean {
    if (!box) return false;
    const chosen = box.querySelector<HTMLElement>('[data-donation-choice].donation-selected,[data-donation-choice].is-chosen,[data-donation-other].donation-selected,[data-donation-other].is-chosen');
    if (ambassador && !chosen) return false;
    const customInput = box.querySelector<HTMLInputElement>('.donation-custom-entry input');
    let amount: number, recurring = false, months = 1;
    if (chosen?.hasAttribute('data-donation-other')) {
      amount = Number(String(customInput?.value || '').replace(/[₪,\s]/g, ''));
    } else {
      const preset = presets?.[Number(chosen?.dataset['donationChoice'] ?? 0)];
      if (!preset) { this.notify('בחרו תחילה סכום לתרומה'); return false; }
      amount = Number(preset.amount);
      recurring = preset.kind === 'recurring';
      months = recurring ? Math.max(1, Math.floor(Number(preset.months) || 1)) : 1;
    }
    if (!Number.isFinite(amount) || amount <= 0) { this.notify('יש להזין סכום תרומה תקין'); customInput?.focus(); return false; }
    const line = {
      kind: 'donation' as const, ambassadorId: ambassador?.id ?? this.donationAmbassadorId, ambassadorName: ambassador?.name, price: amount, qty: 1, recurring, months,
      title: recurring ? 'תרומה חודשית' : 'תרומה חד־פעמית',
      info: recurring ? `${months} חודשים · ${formatCurrency(amount)} לחודש` : 'למען הקמפיין'
    };
    this.update(list => {
      const i = ambassador ? -1 : list.findIndex(x => x.kind === 'donation' && x.selectionBased === true && x.ambassadorId === line.ambassadorId);
      if (i >= 0) list[i] = { ...list[i], ...line };
      else list.push({ uid: newId(), selectionBased: !ambassador, ...line });
      return list;
    });
    this.notify('התרומה נכללה בסל');
    return true;
  }

  addRace(data: RaceCartInput): boolean {
    if (!data || !Number.isFinite(+data.unitPrice) || +data.unitPrice < 0) return false;
    const participants = Array.isArray(data.participants) ? data.participants : [];
    const qty = participants.length || Math.max(1, Math.floor(Number(data.qty) || 1));
    this.update(list => [...list, {
      uid: newId(), kind: 'race', ambassadorId: this.pageAmbassadorId, sourceIndex: data.raceIndex, title: String(data.title || 'הרשמה למירוץ'),
      info: String(data.type || 'הרשמה רגילה'), price: Number(data.unitPrice), qty,
      participants: participants.map(p => ({ ...p })), contact: data.contact ? { ...data.contact } : null
    }]);
    this.notify('ההרשמה נוספה לסל');
    return true;
  }

  remove(index: number): void { this.update(list => { list.splice(index, 1); return list; }); }

  changeQty(index: number, delta: number): void {
    const item = this.entries()[index];
    if (!item) return;
    const qty = Math.max(0, (item.qty || 1) + delta);
    if (qty === 0) { this.remove(index); return; }
    const original = item.kind === 'reward' ? this.campaign().content?.rewards?.items?.[this.rewardIndex(item)] : undefined;
    const otherQty = item.kind === 'reward' ? this.entries().filter(x =>
      x.uid !== item.uid && x.kind === 'reward' && this.rewardIndex(x) === this.rewardIndex(item)).reduce((total, x) => total + x.qty, 0) : 0;
    if (item.kind==='reward' && delta>0 && (!original || Number(original.amount)!==item.price)) {
      this.notify('התשורה השתנתה. יש לבחור אותה מחדש.'); return;
    }
    if (delta>0 && original?.stockEnabled && qty + otherQty > Number(original.quantity || 0)) { this.notify('לא ניתן לעבור את המלאי הזמין'); return; }
    this.update(list => list.map((x, i) => i === index ? { ...x, qty } : x));
  }

  reset(): void { this.entries.set([]); }
  removeSelectedDonation(): void { this.update(list => list.filter(x => !(x.kind === 'donation' && x.selectionBased === true && x.ambassadorId === this.donationAmbassadorId))); }

  exportCart(): CartEntry[] {
    return this.entries().map(x => ({ ...x, participants: x.participants?.map(p => ({ ...p })), contact: x.contact ? { ...x.contact } : null }));
  }
}

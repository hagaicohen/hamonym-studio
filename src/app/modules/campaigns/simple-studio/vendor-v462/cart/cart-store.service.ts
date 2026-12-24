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
  // Scoped to the current cart and charge group. No donor data or persistent preference.
  readonly methodChoice = signal<{ group: string; method: string } | null>(null);
  private readonly campaignState = inject(CampaignStateService);
  private seedCampaign?: CartCampaign;
  private readonly ambassador = signal<string | undefined>(undefined);
  private get pageAmbassadorId() { return this.ambassador(); }
  private selectedAmbassadorId?: string;
  private pageName?: string;
  setPageAmbassador(id?: string, name?: string): void {
    this.pageName = id ? name : undefined;
    this.ambassador.set(id);
    this.selectedAmbassadorId = undefined;
  }
  selectDonationAmbassador(id?: string): void { this.selectedAmbassadorId = id; }
  private currentDonation() {
    const entries = this.entries();
    return entries.find(x => x.kind === 'donation' && x.currentDonation)
      ?? entries.find(x => x.kind === 'reward' && x.currentDonation)
      ?? entries.find(x => x.kind === 'donation' && x.selectionBased && !x.ambassadorId);
  }

  /** Explicit card action only. Page navigation must never rewrite existing lines. */
  attributeCurrent(person: DonationAmbassador): boolean {
    if (!person.id || !person.name) return false;
    const current = this.currentDonation();
    const rewardsOnly = !current && this.entries().some(x => x.kind === 'reward' && !x.ambassadorId && x.price > 0);
    if (!current && !rewardsOnly) return false;
    this.update(list => list.map(x => x === current ||
      (!current?.recurring && x.kind === 'reward' && (!x.ambassadorId || (x.currentDonation && x.ambassadorId === current?.ambassadorId)))
      ? { ...x, ambassadorId: person.id, ambassadorName: person.name, currentDonation: true }
      : x));
    return true;
  }

  setSimpleDonation(price: number, recurring: boolean, custom = false): void {
    const current = this.selectedLine();
    if (!Number.isFinite(price) || price <= 0) {
      this.removeSelectedDonation();
      return;
    }
    const line: CartEntry = {
      ...current, uid: current?.uid ?? newId(), kind: 'donation', title: 'תרומה', info: '', price, qty: 1,
      recurring, selectionBased: true, currentDonation: true, amountKey: custom ? 'other' : undefined,
      ambassadorId: this.pageAmbassadorId ?? current?.ambassadorId,
      ambassadorName: this.pageAmbassadorId ? this.pageName : current?.ambassadorName
    };
    this.update(list => {
      const next = list.map(entry => entry === current ? line :
        entry.currentDonation ? { ...entry, currentDonation: false } : entry);
      if (!current) next.push(line);
      return next;
    });
  }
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
  private inContext(entry: CartEntry): boolean {
    return entry.ambassadorId === this.pageAmbassadorId || (!this.pageAmbassadorId && !!entry.currentDonation);
  }

  readonly selectedLine = computed(() => {
    const matches = this.entries().filter(x => x.kind === 'donation' && x.selectionBased && this.inContext(x));
    return matches.find(x => x.currentDonation) ?? matches.at(-1);
  });

  amountKey(presets = this.campaign().content?.donate?.boxAmounts): string | null {
    const line = this.selectedLine();
    if (!line) return null;
    if (line.amountKey === 'other') return 'other';
    const matches = (i: number) => {
      const preset = presets?.[i];
      return !!preset && Number(preset.amount) === line.price && (preset.kind === 'recurring') === !!line.recurring;
    };
    if (line.amountKey != null && matches(Number(line.amountKey))) return line.amountKey;
    const i = presets?.findIndex((_, index) => matches(index)) ?? -1;
    return i < 0 ? 'other' : String(i);
  }

  setPrivacy(ids: Set<string>, isAnonymous: boolean): void {
    this.update(lines => lines.map(x => ids.has(x.uid) ? { ...x, isAnonymous } : x));
  }

  rewardQuantity(index: number): number {
    return this.entries().reduce((sum,item)=>sum + (this.inContext(item) &&
      this.rewardIndex(item)===index && item.qty>0 ? item.qty : 0),0);
  }
  readonly selectedRewards = computed(() => new Set(this.entries()
    .filter(x=>x.qty>0 && this.inContext(x))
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
    const match = this.entries().find(x => this.rewardIndex(x) === index && this.inContext(x));
    const selectedQty = this.entries().filter(x => this.rewardIndex(x) === index)
      .reduce((total, x) => total + x.qty, 0);
    if (reward.stockEnabled && selectedQty >= Number(reward.quantity || 0)) { this.notify('לא נותר מלאי לתשורה הזו'); return false; }
    this.update(list => match
      ? list.map(x => x === match ? { ...x, qty: x.qty + 1 } : x)
      : [...list, { uid: newId(), kind: 'reward', ambassadorId: this.pageAmbassadorId, ambassadorName: this.pageName, businessId:reward.businessId || reward.id, sourceIndex: index, title: String(reward.name || 'תשורה'), info: String(reward.description || ''), price, qty: 1 }]);
    this.notify('התשורה נוספה לסל');
    return true;
  }

  toggleReward(index: number): boolean {
    if (!Number.isInteger(index) || index<0) return false;
    const isReward = (x: CartEntry) => this.rewardIndex(x) === index && this.inContext(x);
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
    return this.saveDonation(amount, recurring, months, chosen?.hasAttribute('data-donation-other') ? 'other' : chosen?.dataset['donationChoice'] ?? '0', ambassador);
  }

  setCustomAmount(amount: number): boolean {
    if (!Number.isFinite(amount) || amount <= 0) return false;
    return this.saveDonation(amount, false, 1, 'other');
  }

  addPreset(key: string): boolean {
    if (!/^\d+$/.test(key)) return false;
    const preset = this.campaign().content?.donate?.boxAmounts?.[Number(key)];
    if (!preset || !Number.isFinite(Number(preset.amount)) || Number(preset.amount) <= 0) return false;
    const recurring = preset.kind === 'recurring';
    return this.saveDonation(Number(preset.amount), recurring, recurring ? Math.max(1, Math.floor(Number(preset.months) || 1)) : 1, key);
  }

  private saveDonation(amount: number, recurring: boolean, months: number, amountKey: string, ambassador?: DonationAmbassador): boolean {
    const current = this.currentDonation();
    const retained = !ambassador && !this.pageAmbassadorId && current?.currentDonation ? current : undefined;
    const line = {
      currentDonation: true, amountKey,
      kind: 'donation' as const, ambassadorId: ambassador?.id ?? retained?.ambassadorId ?? this.donationAmbassadorId, ambassadorName: ambassador?.name ?? retained?.ambassadorName ?? this.pageName, price: amount, qty: 1, recurring, months,
      title: recurring ? 'תרומה חודשית' : 'תרומה חד־פעמית',
      info: recurring ? `${months} חודשים · ${formatCurrency(amount)} לחודש` : 'למען הקמפיין'
    };
    this.update(list => {
      list = list.map(x => x.currentDonation && x.kind === 'donation' ? { ...x, currentDonation: false } : x);
      const i = ambassador ? -1 : list.findIndex(x => x.kind === 'donation' && x.selectionBased &&
        (retained?.kind === 'donation' ? x.uid === retained.uid : x.ambassadorId === line.ambassadorId));
      if (i >= 0) list[i] = { ...list[i], ...line };
      else list.push({ uid: newId(), selectionBased: true, ...line });
      return list;
    });
    if (amountKey !== 'other' || ambassador) this.notify('התרומה נכללה בסל');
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

  reset(): void { this.methodChoice.set(null); this.entries.set([]); }
  removeSelectedDonation(): void {
    const entry = this.selectedLine();
    if (entry) this.update(lines => lines.filter(x => x.uid !== entry.uid));
  }

  exportCart(): CartEntry[] {
    return this.entries().map(x => ({ ...x, participants: x.participants?.map(p => ({ ...p })), contact: x.contact ? { ...x.contact } : null }));
  }
}

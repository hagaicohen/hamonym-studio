import { Component, inject, InjectionToken, output, signal } from '@angular/core';
import { CampaignStateService } from './campaign-state.service';
import { legacyIntro, MEDIA_RADII, OPENING_HEIGHTS, editLogo, type LogoSlot as Slot } from './hero-options';
import { ImageProcessorService } from '../media/image-processor.service';
import { MediaStoreService } from '../media/media-store.service';

export const ORGANIZATION_LOGO = new InjectionToken<() => string>('Organization logo');

@Component({
  selector: 'ham-hero-options',
  standalone: true,
  template: `
    <div class="sizes">
      <label>גובה תמונה
        <select #height (change)="size('height', height.value)">
          @if (!heights.includes(hero.height)) { <option selected disabled>מותאם אישית</option> }
          @for (px of heights; track px; let i = $index) {
            <option [value]="px" [selected]="hero.height === px">{{ names[i] }} · {{ px }}px</option>
          }
        </select>
      </label>
      <label>פינות התמונה
        <select #radius (change)="size('mediaRadius', radius.value)">
          @if (!radii.includes(hero.mediaRadius)) { <option selected disabled>כפי שנשמר</option> }
          @for (px of radii; track px; let i = $index) {
            <option [value]="px" [selected]="hero.mediaRadius === px">{{ corners[i] }}</option>
          }
        </select>
      </label>
    </div>
    @for (slot of slots; track slot) {
      @if (slot === 'media' || hero.splitEnabled) {
        <section>
          <label class="toggle"><input type="checkbox" [checked]="visible(slot)"
            (change)="setLogo(slot, {visible: $any($event.target).checked})">
            {{ slot === 'media' ? 'לוגו על התמונה' : 'לוגו באזור התוכן' }}
          </label>
          <div class="actions">
            <button type="button" [disabled]="!organization || busy()" (click)="setLogo(slot, {logo:organization, visible:true})">לוגו הארגון</button>
            <button type="button" [disabled]="busy()" (click)="file.click()">העלאת לוגו</button>
            <input hidden style="display:none" type="file" #file accept="image/png,image/jpeg,image/webp,image/svg+xml" (change)="upload(slot,file)">
            @if (source(slot)) { <button type="button" (click)="setLogo(slot,{logo:'',visible:false})">הסרה</button> }
          </div>
          @if (visible(slot)) {
            @if (!source(slot)) { <small>בחרו לוגו להצגה</small> }
            <label>מיקום
              <select #pos (change)="setLogo(slot,{position:pos.value})">
                @for (p of slot === 'media' ? anchors : contentPositions; track p[0]) {
                  <option [value]="p[0]" [selected]="position(slot) === p[0]">{{ p[1] }}</option>
                }
              </select>
            </label>
            @if (slot === 'media') { <small>אם המיקום חופף לכותרת או לכפתור הניגון, הלוגו יוצג בפינה פנויה.</small> }
          }
        </section>
      }
    }
    @if (error()) { <small role="alert">{{ error() }}</small> }
  `,
  styles: [`
    :host { display:grid; gap:14px; min-width:0; direction:rtl; text-align:right }
    section,label { display:grid; min-width:0; gap:7px; font-size:14px; font-weight:600 }
    .toggle,.actions,.sizes { display:flex; flex-wrap:wrap; align-items:center; gap:8px }
    .toggle input { width:auto; margin:0 }
    .sizes label { flex:1 1 125px }
    select,button { font:inherit; font-size:13px; border:1px solid #d8dfeb; border-radius:8px; padding:8px; background:white; color:inherit; cursor:pointer }
    select { width:100%; min-width:0 }
    button:disabled { opacity:.5; cursor:default }
    button:hover:enabled { border-color:var(--accent,#6750bc) }
    small[role=alert] { color:#a11 }
  `]
})
export class HeroOptionsComponent {
  private readonly state = inject(CampaignStateService);
  private readonly processor = inject(ImageProcessorService);
  private readonly store = inject(MediaStoreService);
  private readonly entity = inject(ORGANIZATION_LOGO, {optional:true});
  readonly changed = output<void>();
  readonly busy = signal(false);
  readonly error = signal('');
  readonly slots = ['media','content'] as const;
  readonly heights = OPENING_HEIGHTS;
  readonly radii = MEDIA_RADII;
  readonly names = ['קומפקטי','רגיל','גבוה','גדול מאוד'];
  readonly corners = ['ישרות','מעוגלות קלות','מעוגלות'];
  readonly alignments = [['right','ימין'],['center','מרכז'],['left','שמאל']];
  readonly contentPositions = [
    ['beside-right','לצד הכותרת מימין'],['beside-left','לצד הכותרת משמאל'],
    ...this.alignments.map(([x,label]) => [x,'מעל הכותרת · '+label])
  ];
  readonly anchors = [['top','למעלה'],['middle','באמצע'],['bottom','למטה']].flatMap(([y,name]) =>
    this.alignments.map(([x,label]) => [y+'-'+x,name+' · '+label]));
  get hero(): any { return this.state.current.content.hero; }
  get organization(): string {
    const m = this.state.current.management;
    return this.entity?.() || m?.organizer?.logoUrl || m?.organization?.logoUrl || m?.organizerLogo || '';
  }
  source(slot: Slot): string {
    const h = this.hero;
    if (legacyIntro(h)) return slot === 'content' ? h.orgLogo : '';
    return slot === 'media' ? h.orgLogo : h.contentLogo?.logo;
  }
  visible(slot: Slot): boolean {
    const h = this.hero;
    if (slot === 'media') return !legacyIntro(h) && !!h.showOrgLogo;
    return legacyIntro(h) ? h.showOrgLogo !== false && !!h.orgLogo : !!h.contentLogo?.visible;
  }
  position(slot: Slot): string {
    return slot === 'media' ? this.hero.logoAnchor || 'top-right' : this.hero.contentLogo?.position || (legacyIntro(this.hero) ? 'beside-right' : 'right');
  }
  size(key: 'height'|'mediaRadius', value: string): void {
    this.state.change(() => {
      this.hero[key] = Number(value);
      if (key === 'height') this.hero.customOpeningHeight = true;
    }, false);
    this.changed.emit();
  }
  setLogo(slot: Slot, patch: {visible?: boolean; logo?: string; position?: string}): void {
    this.state.change(() => {
      if (patch.visible && patch.logo === undefined && !this.source(slot)) patch.logo = this.organization;
      editLogo(this.hero, slot, patch);
    }, false);
    this.changed.emit();
  }
  async upload(slot: Slot, input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.busy()) return;
    const hero = this.hero;
    this.busy.set(true);
    this.error.set('');
    try {
      const logo = await this.store.save(await this.processor.process(file,'logo'));
      if (hero === this.hero) this.setLogo(slot,{logo,visible:true});
    } catch { this.error.set('לא ניתן לטעון את הלוגו. נסו קובץ תמונה אחר.'); }
    finally { this.busy.set(false); }
  }
}

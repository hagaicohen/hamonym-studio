import { Component, inject, InjectionToken, output, signal } from '@angular/core';
import { CampaignStateService } from './campaign-state.service';
import { ABOVE, ANCHORS, ANCHOR_NAMES, legacyIntro, MEDIA_RADII, OPENING_HEIGHTS, editLogo, type LogoSlot as Slot } from './hero-options';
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
    <h3>לוגואים בקמפיין</h3>
    @for (slot of slots; track slot) {
      @if (slot === 'media' || hero.splitEnabled) {
        @let label = slot === 'media' ? 'לוגו ראשי' : 'לוגו באזור התוכן';
        <section [attr.aria-label]="label">
          <label class="toggle">
            <strong>{{ label }}</strong>
            <span>{{ visible(slot) ? 'מוצג' : 'מוסתר' }}</span>
            <span class="track" [class.on]="visible(slot)">
              <input type="checkbox" role="switch" [attr.aria-label]="label" [checked]="visible(slot)"
                     (change)="setLogo(slot, {visible: $any($event.target).checked})">
            </span>
          </label>
          <div class="actions">
            <div class="thumb">
              @if (preview(slot); as src) { <img [src]="src" [alt]="label"> }
              @else { <small>ללא לוגו</small> }
            </div>
            <button type="button" [disabled]="busy()" (click)="file.click()">{{ source(slot) ? 'החלפת לוגו' : 'העלאת לוגו' }}</button>
            <button type="button" [disabled]="!organization || busy()" (click)="setLogo(slot, {logo:organization, visible:true})">שימוש בלוגו העמותה</button>
            <input hidden style="display:none" type="file" #file accept="image/png,image/jpeg,image/webp,image/svg+xml" (change)="upload(slot,file)">
            @if (source(slot)) { <button type="button" class="remove" (click)="setLogo(slot,{logo:'',visible:false})">הסרה</button> }
          </div>
          <div class="placement">
            <div class="logo-grid" role="group" [attr.aria-label]="'מיקום ' + label">
              @for (p of slot === 'media' ? anchors : contentPositions; track p[0]) {
                <button type="button" [class.above]="p[0].startsWith('above-')" [class.side]="p[0]==='beside-left'"
                  [attr.title]="p[1]" [attr.aria-label]="p[1]" [attr.aria-pressed]="position(slot)===p[0]"
                  (click)="setLogo(slot,{position:p[0]})"></button>
              }
            </div>
            <small>{{ positionName(slot) }}</small>
          </div>
          @if (slot === 'media') {
            <div class="logo-design">
              @for (key of hero.logoResponsive === false ? ['logoWidth'] : ['logoWidth','logoWidthMobile']; track key) {
                <label class="wide">{{ key==='logoWidthMobile' ? 'גודל במובייל' : 'גודל' }} · {{ hero[key] || 110 }}px
                  <input type="range" min="40" [max]="key==='logoWidthMobile'?200:280" [value]="hero[key] || 110" (input)="design(key,+$any($event.target).value)">
                </label>
              }
              <label>מסגרת<select [value]="frame" (change)="design('logoBorderStyle',$any($event.target).value)">
                <option value="none">ללא מסגרת</option><option value="solid">קו רציף</option><option value="dashed">קו מקווקו</option><option value="dotted">נקודות</option><option value="double">קו כפול</option>
              </select></label>
              <label>צבע מסגרת<input type="color" [disabled]="frame==='none'" [value]="hero.logoBorderColor || '#ffffff'" (input)="design('logoBorderColor',$any($event.target).value)"></label>
              <label>עובי מסגרת · {{frame==='none' ? 0 : hero.logoBorderWidth}}px<input type="range" min="1" max="16" [disabled]="frame==='none'" [value]="hero.logoBorderWidth || 1" (input)="design('logoBorderWidth',+$any($event.target).value)"></label>
              <label>עיגול פינות · {{hero.logoRadius ?? 12}}px<input type="range" min="0" max="80" [value]="hero.logoRadius ?? 12" (input)="design('logoRadius',+$any($event.target).value)"></label>
            </div>
          }
          @if (visible(slot) && !source(slot)) { <small>בחרו לוגו להצגה</small> }
        </section>
      }
    }
    @if (error()) { <small role="alert">{{ error() }}</small> }
  `,
  styles: [`
    :host { display:grid; gap:12px; min-width:0; direction:rtl; text-align:right; color:#263b36 }
    :host h3 { margin:3px 0 0; font-size:17px; color:inherit }
    :host section, :host label { display:grid; min-width:0; gap:8px; font-size:14px; font-weight:600; margin:0 }
    :host section { padding:12px; border:1px solid #dce4df; border-radius:12px; background:white }
    :host .toggle,.actions,.sizes { display:flex; flex-wrap:wrap; align-items:center; gap:8px }
    .toggle strong { margin-inline-end:auto; font-size:15px }
    .toggle span { font-size:12px; color:#526d66 }
    .toggle .track { position:relative; width:44px; height:24px; border-radius:18px; background:#85948f }
    .toggle .track.on { background:#21695e }
    .toggle .track::after { content:''; position:absolute; top:3px; left:3px; width:18px; height:18px; background:white; border-radius:50%; pointer-events:none }
    .toggle .track.on::after { left:23px }
    .toggle .track:focus-within { outline:2px solid #6843ba; outline-offset:2px }
    :host .track input[type=checkbox] {
      position:absolute; inset:0; cursor:pointer; opacity:0; width:100%!important; height:100%!important;
      min-height:0!important; padding:0!important; margin:0!important; border:0;
    }
    :host .placement { grid-template-columns:auto minmax(0,1fr); align-items:center }
    .thumb { display:grid; place-items:center; width:58px; height:42px; border-radius:6px; background:#f3f7f5; color:#526d66 }
    .thumb img { width:54px; height:38px; object-fit:contain }
    :host .actions button { color:#21695e; padding:7px; min-height:34px; font-size:13px }
    :host .actions .remove { color:#65746f; border:0; padding:4px }
    .placement {display:grid;gap:10px}
    .logo-grid {display:grid;direction:rtl;grid-template-columns:repeat(3,34px);gap:3px}
    :host .logo-grid button {padding:0;min-width:0;height:29px;display:grid;place-items:center;border-radius:5px}
    .logo-grid button:before {content:'';width:11px;height:8px;border-radius:2px;background:#a7b9b4}
    .logo-grid button.above {background:#edf5f0;margin-bottom:4px}
    .logo-grid button.side {grid-column:3}
    :host .logo-grid button[aria-pressed=true] {background:var(--accent,#216c60)}
    .logo-grid button[aria-pressed=true]:before {background:white}
    .logo-design {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
    .logo-design .wide {grid-column:1/-1}
    :host .logo-design label {display:grid;gap:4px;font-size:13px;min-width:0}
    :host .logo-design input {width:100%;min-width:0;box-sizing:border-box;height:36px;padding:2px}
    :host .logo-design select { height:36px; min-height:36px; padding:5px 10px; font-size:14px }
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
    ...this.alignments.map(([x,label]) => [x,'מעל הכותרת · '+label]),
    ['beside-right','לצד הכותרת מימין'],['beside-left','לצד הכותרת משמאל']
  ];
  readonly anchors = [
    ...ABOVE.map((x,i)=>[x,'מעל ה־HERO · '+this.alignments[i][1]]),
    ...ANCHORS.map((x,i)=>[x,ANCHOR_NAMES[i]])
  ];
  positionName(slot: Slot) {
    return (slot==='media'?this.anchors:this.contentPositions).find(p=>p[0]===this.position(slot))?.[1];
  }
  get frame() { return this.hero.logoBorderWidth ? this.hero.logoBorderStyle || 'solid' : 'none'; }
  design(key: string, value: number|string) {
    this.state.change(()=>{
      this.hero[key]=value;
      this.hero.customLogoStyle=true;
      if (key==='logoBorderStyle' && value!=='none') this.hero.logoBorderWidth ||= 1;
      if (key==='logoRadius') this.hero.logoShape='square';
    },false);
    this.changed.emit();
  }
  get hero(): any { return this.state.current.content.hero; }
  get organization(): string {
    const m = this.state.current.management;
    return this.entity?.() || m?.organizer?.logoUrl || m?.organization?.logoUrl || m?.organizerLogo || '';
  }
  preview(slot: Slot): string {
    return this.store.resolve(this.source(slot) || '');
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
    if (slot === 'media') return this.hero.logoAnchor || 'top-right';
    return this.hero.contentLogo?.position || (legacyIntro(this.hero) ? 'beside-right' : 'right');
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

import { CurrencyPipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { normalizeStatsHex, previewStats, STATS_DEMO_TOTAL, StatsPreviewSource } from './stats-preview-data';
import { STUDIO_AMBASSADOR_STATS_PREVIEW, StudioAmbassadorStats } from '../../studio-fundraising-data';
import { FundraisingBoxComponent } from '../../../shared/components/fundraising-box.component';
import { BALANCED_STATS_PRESET, isStatsVisibilityKey, STATS_PRESETS, statsPreset } from '../../../shared/components/fundraising-design';
import { Component, inject, input, signal } from '@angular/core';
import { InspectorService } from './inspector.service';

export const STATS_CATEGORIES = [
  ['all', 'כל האפשרויות'], ['layout', 'פריסה ומיקום'], ['appearance', 'מראה'],
  ['colors', 'צבעים'], ['text', 'טקסט'], ['advanced', 'מתקדם'], ['content', 'מידע ופעולות'],
] as const;

type Category = typeof STATS_CATEGORIES[number][0];
type Control = {
  key: string;
  label: string;
  kind: 'checkbox' | 'color' | 'range' | 'select';
  fallback?: boolean | number | string;
  choices?: readonly (readonly [string, string])[];
  min?: number;
  max?: number;
};
const choice = (key: string, label: string, choices: readonly (readonly [string, string])[]): Control =>
  ({ key, label, kind: 'select', choices });
const toggle = (key: string, label: string): Control => ({ key, label, kind: 'checkbox' });
const number = (key: string, label: string, min: number, max: number): Control => ({ key, label, kind: 'range', min, max });
const color = (key: string, label: string): Control => ({ key, label, kind: 'color' });

const groups: ReadonlyArray<{ category: Category; controls: readonly Control[] }> = [
  { category: 'appearance', controls: [
    choice('meter', 'מד התקדמות', [['horizontal', 'פס אופקי'], ['circular', 'טבעת'], ['none', 'ללא מד']]),
    choice('meterPosition', 'מיקום המד', [['above', 'מעל הסכום'], ['below', 'מתחת לסכום'], ['side', 'לצד הסכום (טבעת)']]),
    choice('percentPosition', 'מיקום האחוז', [['meter', 'ליד המד או הסכום'], ['metric', 'מדד נפרד'], ['hidden', 'מוסתר']]),
    number('meterSize', 'עובי המד', 4, 18), toggle('icons', 'הצגת אייקונים'),
    choice('iconPosition', 'מיקום האייקון', [['before', 'לפני'], ['above', 'מעל'], ['after', 'אחרי']]),
    toggle('tiles', 'אריחי מדדים'), number('tileRadius', 'פינות האריחים', 0, 20), toggle('animated', 'אנימציית התקדמות בגיוס'),
  ] },
  { category: 'layout', controls: [
    choice('location', 'מיקום התיבה', [['sidebar', 'סיידבר / מיקום רגיל'], ['hero', 'על ה־HERO (כאשר נתמך)']]),
    choice('align', 'יישור', [['start', 'ימין'], ['center', 'מרכז'], ['end', 'שמאל']]),
    number('padding', 'ריווח פנימי', 8, 40), number('gap', 'ריווח בין מדדים', 0, 24),
    choice('metricLayout', 'סידור מדדים', [['horizontal', 'אופקי'], ['vertical', 'אנכי']]),
    choice('metricOrder', 'סדר המדדים', [
      ['donors-days-percent', 'תורמים, ימים, אחוז'], ['donors-percent-days', 'תורמים, אחוז, ימים'],
      ['days-donors-percent', 'ימים, תורמים, אחוז'], ['days-percent-donors', 'ימים, אחוז, תורמים'],
      ['percent-donors-days', 'אחוז, תורמים, ימים'], ['percent-days-donors', 'אחוז, ימים, תורמים'],
    ]),
  ] },
  { category: 'colors', controls: [
    color('bg', 'רקע'), color('accent', 'הדגשה'), color('text', 'טקסט'),
    color('tileBg', 'רקע אריחים'), color('tileText', 'טקסט אריחים'),
  ] },
  { category: 'text', controls: [
    number('amountSize', 'גודל סכום', 20, 54), number('metricSize', 'גודל מדדים', 12, 30), toggle('bold', 'הדגשת סכום'),
  ] },
  { category: 'advanced', controls: [
    toggle('borderEnabled', 'מסגרת'), color('border', 'צבע מסגרת'), number('borderWidth', 'עובי מסגרת', 1, 5),
    number('radius', 'פינות', 0, 30), number('opacity', 'אטימות רקע (%)', 30, 100), toggle('shadow', 'צל'), toggle('glass', 'זכוכית'),
  ] },
  { category: 'content', controls: [
    toggle('showRaised', 'סכום שגויס'), toggle('showGoal', 'יעד הגיוס'), toggle('showDonors', 'תורמים'),
    toggle('showDays', 'ימים שנותרו'), toggle('showProgress', 'מד ואחוז'),
  ] },
];

const palettes = [
  ['#217e68', '#e5f0eb', '#ffffff'], ['#365b8a', '#e7eef8', '#ffffff'],
  ['#7856a5', '#eee7f6', '#ffffff'], ['#a57537', '#f5eadb', '#ffffff'],
] as const;

const appearanceGroups = [
  { title: 'שילובי פתיחה', description: 'בחירת שילוב אינה מגבילה התאמה אישית', block: 'presets', keys: [] },
  { title: 'אנימציית התקדמות בגיוס', description: 'הסכום, האחוז ומד ההתקדמות יעלו בהדרגה בכניסה לקמפיין.', block: 'animation', keys: ['animated'] },
  { title: 'מד התקדמות', keys: ['meter', 'meterPosition', 'percentPosition', 'meterSize'] },
  { title: 'אייקונים ואריחים', keys: ['icons', 'iconPosition', 'tiles', 'tileRadius'] },
] as const;

const groupPresentation = {
  layout: { title: 'פריסה ומיקום', description: 'מבנה התיבה וסידור המדדים' },
  colors: { title: 'פלטות וצבעים', description: 'התאמה למיתוג הקמפיין', block: 'palette' },
  text: { title: 'טיפוגרפיה', description: 'גופן הקמפיין עובר בירושה' },
  advanced: { title: 'מעטפת התיבה' },
  content: { title: 'נראות המדדים', block: 'visibility' },
};

@Component({
  selector: 'ham-stats-inspector',
  standalone: true,
  imports: [FundraisingBoxComponent, CurrencyPipe, DecimalPipe, NgTemplateOutlet],
  templateUrl: './stats-inspector.component.html',
  styleUrl: './stats-inspector.component.css',
})
export class StatsInspectorComponent {
  readonly category = input<string>('all');
  readonly wide = input(false);
  readonly categories = STATS_CATEGORIES;
  readonly ui = inject(InspectorService);
  get presets() {
    return this.ui.archiveStats ? STATS_PRESETS.filter(preset => preset.id !== BALANCED_STATS_PRESET) : STATS_PRESETS;
  }
  readonly presetDesign = statsPreset;
  get thumbnailData() { return previewStats(this.ui.statsPreviewData(this.previewDevice()), 'demo'); }
  get thumbnailProgress(): boolean {
    const data = this.thumbnailData;
    return data['showRaised'] !== false && data['showGoal'] !== false && data['showProgress'] !== false;
  }
  readonly presetsMetricList = [{ key: 'donors', label: 'תורמים' }, { key: 'days', label: 'ימים' }] as const;
  readonly replay = signal(0);
  readonly draftRange = signal<{ key: string; value: number } | null>(null);
  replayPreview(): void {
    if (this.previewDesign.animated && this.previewData) this.replay.update(value => value + 1);
  }

  rangeValue(control: Control): number {
    const draft = this.draftRange();
    return draft?.key === control.key ? draft.value : Number(this.value(control));
  }

  get previewDesign() {
    const design = this.ui.statsPreviewDesign(this.previewDevice());
    const scope = this.scope();
    const draft = this.draftRange();
    return draft && (scope === 'shared' || scope === this.previewDevice()) ? { ...design, [draft.key]: draft.value } : design;
  }
  readonly source = signal<StatsPreviewSource>('real');
  readonly previewDevice = signal<'desktop' | 'mobile'>('desktop');
  readonly demoRaised = signal(STATS_DEMO_TOTAL);
  readonly segmented = ['align', 'metricLayout', 'meter'];
  readonly currency = this.ui.statsCurrency();
  readonly palettes = palettes;
  readonly devices = [['shared', 'משותף'], ['desktop', 'דסקטופ'], ['mobile', 'מובייל']] as const;
  readonly scope = this.ui.statsScope;
  readonly context = signal('normal');
  private readonly loadPersonalStats = inject(STUDIO_AMBASSADOR_STATS_PREVIEW, { optional: true });
  private readonly ambassador = signal<StudioAmbassadorStats | null>(null);
  readonly personalLoading = signal(false);
  async chooseContext(context: string): Promise<void> {
    this.context.set(context);
    if (this.source() !== 'real' || context !== 'ambassador' || this.ambassador() || this.personalLoading() ||
        !this.loadPersonalStats || !this.ui.statsAmbassadorAmountsVisible()) return;
    this.personalLoading.set(true);
    try {
      this.ambassador.set(await this.loadPersonalStats());
    } catch {
      this.ambassador.set(null);
    } finally {
      this.personalLoading.set(false);
    }
  }

  clearScope(): void {
    const scope = this.scope();
    if (scope !== 'shared') this.ui.clearStatsScope(scope);
  }

  applyPalette([accent, tileBg, bg]: typeof palettes[number]): void {
    this.ui.updateStatsDesign(this.scope(), { accent, tileBg, bg });
  }

  setPreviewDevice(device: 'shared' | 'desktop' | 'mobile'): void {
    if (device !== 'shared') this.previewDevice.set(device);
  }

  setSource(source: StatsPreviewSource): void {
    this.source.set(source);
    if (source === 'real') void this.chooseContext(this.context());
  }

  updateDemo(): void {
    if (this.source() !== 'demo') return;
    this.demoRaised.update(value => value >= 300000 ? STATS_DEMO_TOTAL : value + 40000);
  }

  get previewData() {
    const actual = this.ui.statsPreviewData(this.previewDevice());
    if (this.context() !== 'ambassador') return previewStats(actual, this.source(), this.demoRaised());
    if (!this.ui.statsAmbassadorAmountsVisible()) return null;
    if (this.source() === 'demo') return previewStats(actual, 'demo', this.demoRaised());
    const ambassador = this.ambassador();
    return ambassador ? { ...actual, ...ambassador, days: null } : null;
  }

  get readout() { return this.previewData; }

  get groups() {
    const category = this.wide() ? this.category() : this.ui.statsCategory();
    const sections: { title: string; description?: string; block?: string; controls: readonly Control[] }[] = [];
    for (const [key] of STATS_CATEGORIES) {
      if (category !== 'all' && key !== category) continue;
      const descriptor = groups.find(group => group.category === key);
      if (!descriptor) continue;
      if (key === 'appearance') {
        for (const { keys, ...presentation } of appearanceGroups)
          sections.push({ ...presentation, controls: descriptor.controls.filter(control => (keys as readonly string[]).includes(control.key)) });
      } else if (key !== 'all') {
        if (key === 'content') sections.push({ title: 'נתוני תצוגה', description: 'לקריאה בלבד · מקור הנתונים אינו עורך העיצוב', block: 'readout', controls: [] });
        sections.push({ ...groupPresentation[key], controls: descriptor.controls });
      }
    }
    return sections;
  }

  disabledReason(control: Control): string | undefined {
    if (this.visibilityLocked(control)) return 'המדד מוסתר בהגדרות המשותפות.';
    if (control.key === 'location' && !this.ui.statsLocationAvailable()) return 'מיקום על ה־HERO זמין בפריסת פנורמה מתאימה.';
    if (['meterPosition', 'meterSize'].includes(control.key) && this.ui.statsSetting('meter', this.scope()) === 'none')
      return 'זמין כשנבחר מד התקדמות.';
    if (control.key === 'iconPosition' && !this.ui.statsSetting('icons', this.scope())) return 'זמין כשהאייקונים מוצגים.';
    if (control.key === 'tileRadius' && !this.ui.statsSetting('tiles', this.scope())) return 'זמין כשאריחי המדדים מוצגים.';
    if (['border', 'borderWidth'].includes(control.key) && !this.ui.statsSetting('borderEnabled', this.scope())) return 'זמין כשהמסגרת מוצגת.';
    return undefined;
  }

  colorValue(control: Control): string {
    const custom = normalizeStatsHex(String(this.ui.statsSetting(control.key, this.scope()) ?? ''));
    return custom ?? (control.key === 'accent' ? normalizeStatsHex(this.ui.statsAccent()) ?? '#217e68' :
      control.key === 'text' || control.key === 'tileText' ? '#203b32' :
      control.key === 'tileBg' || control.key === 'border' ? '#dce6e0' : '#ffffff');
  }

  setColor(control: Control, field: HTMLInputElement): void {
    const value = normalizeStatsHex(field.value);
    field.value = value ?? this.colorValue(control);
    if (value && !this.disabledReason(control)) this.ui.updateStatsSetting(control.key, value, this.scope());
  }

  visibilityLocked(control: Control): boolean {
    return this.scope() !== 'shared' && isStatsVisibilityKey(control.key) && this.ui.statsSetting(control.key, 'shared') === false;
  }

  value(control: Control): string | number | boolean {
    return this.ui.statsSetting(control.key, this.scope()) ?? control.fallback ?? (control.kind === 'color' ? this.ui.statsAccent() : false);
  }

  change(control: Control, event: Event): void {
    if (this.disabledReason(control)) return;
    const field = event.target as HTMLInputElement;
    if (control.kind === 'range' && (!field.value || !field.validity.valid)) return;
    const value = control.kind === 'checkbox' ? field.checked : control.kind === 'range' ? field.valueAsNumber : field.value;
    this.draftRange.set(null);
    this.ui.updateStatsSetting(control.key, value, this.scope());
  }
}

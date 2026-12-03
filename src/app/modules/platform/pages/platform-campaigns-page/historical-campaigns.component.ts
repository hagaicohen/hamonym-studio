import { CurrencyPipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, DestroyRef, effect, ElementRef, inject, OnDestroy, OnInit, viewChildren } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { EMPTY, catchError, switchMap } from 'rxjs';
import { AuthService } from '../../../../core/services/auth.service';
import { CAMPAIGN_CATEGORY_CATALOG } from '../../../../shared/config/campaign-categories';
import { HmIconComponent } from '../../../../shared/ui/design-system/icon.component';
import { ArchiveApiService, ArchiveMedia } from '../../../campaigns/simple-studio/archive-api.service';
import { AdminDetailsDrawerComponent } from '../../components/admin-details-drawer/admin-details-drawer.component';

type Outcome = 'success' | 'failed' | 'unknown';
type Conversion = 'private' | 'local' | 'pending' | 'processing' | 'reviewed' | 'error';
type SortKey = 'id' | 'title' | 'category' | 'location' | 'target' | 'raised' | 'progress' | 'outcome' | 'conversion' | 'planned';
type FilterKey = 'outcome' | 'category' | 'organizer' | 'location' | 'draft' | 'planned' | 'cardImage';
type EditKey = 'title' | 'summary' | 'category' | 'tags' | 'organizer' | 'manager' | 'location' | 'image' | 'hero';

interface Field<T> {
  sourceValue: T | null;
  proposal: T | null;
  manualValue: T | null;
  confidence?: string | null;
  evidence?: string | null;
}

interface Metric {
  value: string;
  unit: string;
  currency: string | null;
}

interface HistoricalCampaign {
  id: string;
  sourceId: string;
  originalUrl: string;
  publishedOn: string;
  endDate: string | null;
  ended: boolean;
  archiveId: string | null;
  target: Metric | null;
  raised: Metric | null;
  supporters: Metric | null;
  outcome: Outcome;
  suggestedOutcome: Outcome;
  conversion: Conversion;
  baseConversion: Conversion;
  reviewed: boolean;
  previewId: string | null;
  batchPreviewId?: string | null;
  templatePreviewId?: string | null;
  preparation: boolean;
  missing?: Record<string,number>;
  archiveExceptions?: {content: string[]; pendingRights?: number} | null;
  preferredPreviewId?: string | null;
  revision: number;
  planned: boolean;
  imageOptions: {id: string; label: string}[];
  cardHandle: string | null;
  cardImageValue: string | null;
  hasCardImage: boolean;
  comparable: boolean;
  verified: boolean;
  conflict: boolean;
  hasMediaCandidate: boolean;
  metadata: Record<EditKey, Field<string | string[]>>;
}

interface Change {
  id: string;
  revision: number;
  fields?: Partial<Record<EditKey, string>>;
  planned?: boolean;
  preparation?: boolean;
  outcome?: Outcome;
  reviewed?: boolean;
}

interface Catalog {
  rows: HistoricalCampaign[];
  counts: Record<HistoricalCampaign['outcome'], number>;
  located: number;
}

@Component({
  selector: 'app-historical-campaigns',
  standalone: true,
  imports: [CurrencyPipe, DecimalPipe, NgTemplateOutlet, RouterLink, FormsModule, AdminDetailsDrawerComponent, HmIconComponent],
  templateUrl: './historical-campaigns.component.html',
  styleUrl: './historical-campaigns.component.css',
})
export class HistoricalCampaignsComponent implements OnInit, OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly archive = inject(ArchiveApiService);
  private readonly destroyRef = inject(DestroyRef);
  readonly templateSample = inject(ActivatedRoute).snapshot.data['historicalTemplateSample'] === true;
  selectionFilter = '';
  private readonly endpoint = '/api/local/historical-campaigns';
  private readonly collator = new Intl.Collator('he', {numeric: true, sensitivity: 'base'});
  private readonly categories = new Map(CAMPAIGN_CATEGORY_CATALOG.map(category => [category.id, category.label]));
  readonly taxonomy = CAMPAIGN_CATEGORY_CATALOG;
  readonly covers = new Map<string, string>();
  private readonly requestedCovers = new Map<string, string>();
  private readonly coverTargets = viewChildren<ElementRef<HTMLElement>>('coverTarget');
  private coverObserver?: IntersectionObserver;

  constructor() {
    effect(() => this.observeCovers(this.coverTargets()));
  }
  readonly outcomeLabels = { success: 'הצליח', failed: 'לא הצליח', unknown: 'לא ידוע' };
  readonly outcomeStyles = { success: 'status-active', failed: 'status-disabled', unknown: 'status-warning' };
  readonly conversionLabels = {private: 'טיוטה פרטית', local: 'הומר מקומית', pending: 'ממתין להמרה',
    processing: 'בתהליך', reviewed: 'נבדק', error: 'שגיאת המרה'};
  outcomeStyle(row: HistoricalCampaign): string { return this.outcomeStyles[row.outcome]; }
  outcomeLabel(row: HistoricalCampaign): string { return this.outcomeLabels[row.outcome]; }
  readonly fields: {key: EditKey; label: string}[] = [
    {key:'title', label:'שם הקמפיין'}, {key:'summary', label:'תקציר'}, {key:'category', label:'קטגוריה'},
    {key:'tags', label:'תגיות'}, {key:'organizer', label:'גוף מארגן'}, {key:'manager', label:'מנהל הקמפיין'},
    {key:'location', label:'מיקום'}, {key:'image', label:'תמונת כרטיס מהמקור'}, {key:'hero', label:'תבנית HERO'},
  ];
  readonly sortColumns: {key: SortKey; label: string}[] = [
    {key:'title', label:'קמפיין'}, {key:'category', label:'קטגוריה'}, {key:'location', label:'מיקום'},
    {key:'target', label:'יעד'}, {key:'raised', label:'הישג'}, {key:'progress', label:'אחוז'},
    {key:'outcome', label:'תוצאה'}, {key:'conversion', label:'המרה'}, {key:'planned', label:'הצגה מתוכננת'},
  ];
  readonly filterFields: {key: FilterKey; label: string}[] = [
    {key:'cardImage',label:'תמונת כרטיס'},
    {key:'outcome',label:'תוצאה'}, {key:'category',label:'קטגוריה'}, {key:'organizer',label:'גוף מארגן'},
    {key:'location',label:'מיקום'}, {key:'draft',label:'מצב טיוטה'}, {key:'planned',label:'הצגה מתוכננת'},
  ];
  readonly additionalFilters = this.filterFields.filter(field => !['category','planned'].includes(field.key));
  filters = this.emptyFilters();
  query = '';
  sorting: SortKey = 'title';
  ascending = true;
  page = 1;
  pageSize = 25;
  readonly selected = new Set<string>();
  editing?: HistoricalCampaign;
  draft?: {fields: Record<EditKey, string>; outcome: Outcome; planned: boolean; reviewed: boolean};
  private originalDraft = '';
  saving = false;
  saveError = '';
  feedback = '';
  catalog?: Catalog;
  loading = false;
  error = '';

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    const token = this.auth.getToken();
    if (!token) {
      this.error = 'יש להתחבר מחדש כ־Super Admin.';
      return;
    }
    this.error = '';
    this.loading = true;
    this.http.get<Catalog>(this.endpoint + '/portal' + (this.templateSample ? '/sample' : ''), {
      headers: { Authorization: 'Bearer ' + token },
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: catalog => {
        this.catalog = catalog;
        this.loading = false;
        this.observeCovers(this.coverTargets());
      },
      error: error => {
        this.loading = false;
        this.error = [401, 403].includes(error.status)
          ? 'קריאת מצאי הארכיון דורשת הרשאת Super Admin.'
          : 'מצאי הארכיון המקומי אינו זמין כרגע.';
      },
    });
  }

  private emptyFilters(): Record<FilterKey, string> {
    return {outcome:'', category:'', organizer:'', location:'', draft:'', planned:'', cardImage:''};
  }

  reset(): void {
    this.filters = this.emptyFilters();
    this.query = '';
    this.selectionFilter = '';
    this.sorting = 'title';
    this.ascending = true;
    this.goToPage(1);
  }

  filterValue(key: FilterKey): string { return this.filters[key]; }

  setFilter(key: FilterKey, value: string): void {
    this.filters[key] = value;
    this.goToPage(1);
  }

  filterOptions(key: FilterKey): {value: string; label: string}[] {
    if (key === 'cardImage') return [{value:'no',label:'ללא תמונת כרטיס'}, {value:'yes',label:'עם תמונת כרטיס'}];
    if (key === 'outcome') return Object.entries(this.outcomeLabels).map(([value,label]) => ({value,label}));
    if (key === 'draft') return Object.entries(this.draftLabels).map(([value,label]) => ({value,label}));
    if (key === 'planned') return [{value:'yes',label:'מסומן להצגה'}, {value:'no',label:'מוסתר'}];
    const values = new Set((this.catalog?.rows ?? []).map(row => this.field(row, key)).filter(Boolean));
    return Array.from(values, value => ({value,label: key === 'category' ? this.categories.get(value) ?? value : value}))
      .sort((a,b) => this.collator.compare(a.label,b.label));
  }

  field(row: HistoricalCampaign, key: EditKey): string {
    const value = this.value(row.metadata[key]);
    return Array.isArray(value) ? value.join(', ') : value ?? '';
  }

  get filtered(): HistoricalCampaign[] {
    const terms = this.query.trim().toLocaleLowerCase('he').split(/\s+/).filter(Boolean);
    return (this.catalog?.rows ?? []).filter(row => {
      const search = (['title','summary','tags','organizer','manager','location'] as const)
        .map(key => this.field(row,key)).concat(row.id).join(' ').toLocaleLowerCase('he');
      const filterValues = {outcome:row.outcome, category:this.field(row,'category'), organizer:this.field(row,'organizer'),
        location:this.field(row,'location'), draft:this.draftState(row), planned:row.planned ? 'yes' : 'no',
        cardImage:row.hasCardImage ? 'yes' : 'no'};
      return (!this.templateSample || !!row.templatePreviewId) &&
        (this.selectionFilter !== 'preparation' || row.preparation) &&
        (this.selectionFilter !== 'planned' || row.planned) &&
        (this.selectionFilter !== 'missing' || (['organizer','category','location'] as const).some(field => !this.field(row,field))) &&
        (this.selectionFilter !== 'no-image' || !row.hasCardImage) &&
        terms.every(term => search.includes(term)) &&
        this.filterFields.every(({key}) => !this.filters[key] || this.filters[key] === filterValues[key]);
    }).sort((a,b) => this.compare(a,b));
  }

  private compare(a: HistoricalCampaign, b: HistoricalCampaign): number {
    if (this.sorting === 'target' || this.sorting === 'raised') {
      const left = a[this.sorting], right = b[this.sorting];
      const comparableUnit = (metric: Metric | null): string | null => {
        if (!metric || !/^\d+(?:\.\d+)?$/.test(metric.value)) return null;
        if (metric.unit === 'money' && metric.currency && /^[A-Z]{3}$/.test(metric.currency)) return 'money:' + metric.currency;
        return ['subscriptions','buyers'].includes(metric.unit) && !metric.currency ? metric.unit : null;
      };
      const leftUnit = comparableUnit(left), rightUnit = comparableUnit(right);
      if (!leftUnit || !rightUnit || !left || !right) {
        return Number(!leftUnit) - Number(!rightUnit) || this.collator.compare(a.id,b.id);
      }
      const unitOrder = this.collator.compare(leftUnit,rightUnit);
      return unitOrder || (Number(left.value) - Number(right.value)) * (this.ascending ? 1 : -1)
        || this.collator.compare(a.id,b.id);
    }
    const value = (row: HistoricalCampaign): string | number | null => {
      switch (this.sorting) {
        case 'id': return row.id;
        case 'target': case 'raised': return null;
        case 'progress': return this.progress(row);
        case 'outcome': return this.outcomeLabels[row.outcome];
        case 'conversion': return this.conversionLabels[row.conversion];
        case 'planned': return Number(row.planned);
        case 'category': return this.category(row.metadata.category) ?? null;
        default: return this.field(row,this.sorting) || null;
      }
    };
    const left = value(a), right = value(b);
    if (left === null || right === null) return Number(left === null) - Number(right === null);
    const order = typeof left === 'number' && typeof right === 'number' ? left - right : this.collator.compare(String(left),String(right));
    return order * (this.ascending ? 1 : -1) || this.collator.compare(a.id,b.id);
  }

  sort(key: SortKey): void {
    this.ascending = this.sorting !== key || !this.ascending;
    this.sorting = key;
    this.goToPage(1);
  }

  goToPage(page: number): void {
    this.page = page;
  }

  private observeCovers(targets: readonly ElementRef<HTMLElement>[]): void {
    this.coverObserver?.disconnect();
    if (typeof IntersectionObserver !== 'function') return;
    this.coverObserver = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        this.coverObserver?.unobserve(entry.target);
        const id = (entry.target as HTMLElement).dataset['campaign'];
        const row = this.catalog?.rows.find(item => item.id === id);
        if (row?.archiveId && row.hasCardImage) this.loadCover(row);
      }
    }, {rootMargin:'180px'});
    for (const target of targets) this.coverObserver.observe(target.nativeElement);
  }

  paged(rows: HistoricalCampaign[]): HistoricalCampaign[] {
    const start = (this.currentPage(rows) - 1) * this.pageSize;
    return rows.slice(start,start + this.pageSize);
  }

  maxPage(rows: HistoricalCampaign[]): number { return Math.max(1,Math.ceil(rows.length / this.pageSize)); }
  currentPage(rows: HistoricalCampaign[]): number { return Math.min(this.page, this.maxPage(rows)); }
  allSelected(rows: HistoricalCampaign[]): boolean { return !!rows.length && rows.every(row => this.selected.has(row.id)); }
  select(id: string, yes: boolean): void { if (yes) this.selected.add(id); else this.selected.delete(id); }
  selectPage(rows: HistoricalCampaign[], yes: boolean): void { rows.forEach(row => this.select(row.id,yes)); }

  documentId(row: HistoricalCampaign): string | null {
    if (this.templateSample) return row.templatePreviewId ?? null;
    return row.preferredPreviewId ?? row.batchPreviewId ?? row.archiveId ?? null;
  }

  sourceUrl(row: HistoricalCampaign): string | null {
    if (!row.originalUrl) return null;
    try {
      const source = new URL(row.originalUrl);
      return source.protocol === 'https:' && !source.username && !source.password ? source.href : null;
    } catch {
      return null;
    }
  }

  draftQuery(id: string): {launch: number} | undefined {
    return id.startsWith('local-') ? undefined : {launch:1};
  }

  private readonly draftLabels = {local:'טיוטה מקומית',server:'טיוטה בשרת',missing:'נדרש אימות'};

  private draftState(row: HistoricalCampaign): keyof typeof this.draftLabels {
    const id = this.documentId(row);
    return id ? (id.startsWith('local-') ? 'local' : 'server') : 'missing';
  }

  draftLabel(row: HistoricalCampaign): string { return this.draftLabels[this.draftState(row)]; }

  gaps(row: HistoricalCampaign): string[] {
    const labels: Record<string,string> = {story:'סיפור חסר',summary:'תקציר חסר',location:'מיקום חסר',
      category:'קטגוריה חסרה',metrics:'נתוני גיוס חסרים',unverifiedHero:'מדיית HERO טעונה אימות',
      unmatchedMediaReferences:'הפניות למדיה ללא שיוך מאומת',verifiedLayout:'מבנה המקור טעון אימות'};
    return Object.keys(row.missing ?? {}).filter(key => labels[key]).map(key => labels[key]);
  }

  preparationCount(): number { return this.catalog?.rows.filter(row => row.preparation).length ?? 0; }

  prepare(row: HistoricalCampaign): void {
    this.persist([{id:row.id, revision:row.revision, preparation:!row.preparation}]);
  }

  plannedCount(): number { return this.catalog?.rows.filter(row => row.planned).length ?? 0; }
  conversionCount(state: Conversion): number { return this.catalog?.rows.filter(row => row.baseConversion === state).length ?? 0; }

  bulk(planned: boolean): void {
    const selected = this.catalog?.rows.filter(row => this.selected.has(row.id)) ?? [];
    if (!selected.length || !window.confirm(`${planned ? 'לסמן להצגה' : 'לסמן כמוסתרים'} ${selected.length} קמפיינים?`)) return;
    this.persist(selected.map(({id,revision}) => ({id,revision,planned})));
  }

  plan(row: HistoricalCampaign): void {
    this.persist([{id:row.id, revision:row.revision, planned:!row.planned}]);
  }

  readonly acceptedProposals = new Set<EditKey>();

  acceptProposal(key: EditKey): void {
    const fact = this.editing?.metadata[key];
    if (!this.draft || typeof fact?.proposal !== 'string' || fact.manualValue != null || fact.sourceValue != null) return;
    this.draft.fields[key] = fact.proposal;
    this.acceptedProposals.add(key);
  }

  openEdit(row: HistoricalCampaign): void {
    this.acceptedProposals.clear();
    const fields = Object.fromEntries(this.fields.map(({key}) => [key,this.field(row,key)])) as Record<EditKey,string>;
    fields.image = row.cardImageValue ?? fields.image;
    this.editing = row;
    this.http.get<{imageOptions: HistoricalCampaign['imageOptions']}>(this.endpoint + '/portal/' + row.id, {
      headers:{Authorization:'Bearer ' + this.auth.getToken()},
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ({imageOptions}) => { if (this.editing?.id === row.id) this.editing.imageOptions = imageOptions; },
      error: () => { if (this.editing?.id === row.id) this.saveError = 'אפשרויות תמונת הכרטיס זמינות לאחר ניסיון פתיחה חוזר.'; },
    });
    this.draft = {fields, outcome:row.outcome, planned:row.planned, reviewed:row.reviewed};
    this.originalDraft = JSON.stringify(this.draft);
    this.saveError = '';
  }

  get dirty(): boolean { return !!this.draft && (this.acceptedProposals.size > 0 || JSON.stringify(this.draft) !== this.originalDraft); }

  closeEdit(): void {
    if (this.dirty && !window.confirm('לסגור בלי לשמור את השינויים?')) return;
    this.editing = undefined;
    this.draft = undefined;
  }

  saveEdit(): void {
    if (!this.editing || !this.draft || !this.dirty) return;
    const {id,revision} = this.editing;
    const before = JSON.parse(this.originalDraft) as NonNullable<HistoricalCampaignsComponent['draft']>;
    const fields = Object.fromEntries(this.fields.flatMap(({key}) =>
      (this.acceptedProposals.has(key) || this.draft!.fields[key] !== before.fields[key]) ? [[key,this.draft!.fields[key]]] : []));
    this.persist([{id,revision,fields,
      ...(before.outcome !== this.draft.outcome ? {outcome:this.draft.outcome} : {}),
      ...(before.planned !== this.draft.planned ? {planned:this.draft.planned} : {}),
      ...(before.reviewed !== this.draft.reviewed ? {reviewed:this.draft.reviewed} : {}),
    }], true);
  }

  private persist(commands: Change[], drawer = false): void {
    if (this.saving || !this.catalog || !commands.length) return;
    this.saving = true;
    this.saveError = '';
    this.feedback = '';
    this.http.patch<{rows: HistoricalCampaign[]}>(this.endpoint, {commands}, {
      headers: {Authorization: 'Bearer ' + this.auth.getToken()},
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ({rows}) => {
        const updated = new Map(rows.map(row => [row.id,row]));
        for (const prior of this.catalog!.rows) {
          const next = updated.get(prior.id);
          if (!next || (next.cardHandle === prior.cardHandle && next.hasCardImage === prior.hasCardImage)) continue;
          this.requestedCovers.delete(prior.id);
          const url = this.covers.get(prior.id);
          if (url) URL.revokeObjectURL(url);
          this.covers.delete(prior.id);
        }
        this.catalog!.rows = this.catalog!.rows.map(row => updated.get(row.id) ?? row);
        this.observeCovers(this.coverTargets());
        this.catalog!.counts = this.catalog!.rows.reduce((counts,row) => {
          counts[row.outcome]++;
          return counts;
        }, {success:0,failed:0,unknown:0});
        this.saving = false;
        this.feedback = 'השינויים נשמרו מקומית.';
        if (drawer) { this.editing = undefined; this.draft = undefined; }
      },
      error: error => {
        this.saving = false;
        this.saveError = error.status === 409 ? 'הרשומה עודכנה בחלון אחר. השינויים שלך נשארו במגירה. יש לרענן לפני ניסיון נוסף.'
          : 'השמירה נכשלה. בדקו שהשם והשדות תקינים ונסו שוב.';
      },
    });
  }

  provenance(field: Field<string | string[]>): string {
    const origin = field.manualValue !== null ? 'ידני' : field.sourceValue !== null ? 'מקור' : field.proposal !== null ? 'הצעה' : 'חסר';
    const confidence = field.confidence === 'high' ? 'ודאות גבוהה' : field.confidence === 'medium' ? 'ודאות בינונית'
      : field.confidence === 'low' ? 'ודאות נמוכה' : '';
    return [origin,confidence,field.evidence].filter(Boolean).join(' · ');
  }

  value<T>(field: Field<T>): T | null {
    return field?.manualValue ?? field?.sourceValue ?? field?.proposal ?? null;
  }

  category(field: Field<string | string[]>): string | undefined {
    const id = this.value(field);
    return typeof id === 'string' ? this.categories.get(id) : undefined;
  }

  progress(row: HistoricalCampaign): number | null {
    if (!row.comparable || !row.verified || row.conflict || !row.target || !row.raised) return null;
    const percent = 100 * Number(row.raised.value) / Number(row.target.value);
    return Number.isFinite(percent) && percent >= 0 ? percent : null;
  }

  fill(progress: number): number {
    return Math.min(100, progress);
  }

  private loadCover(row: HistoricalCampaign): void {
    const token = this.auth.getToken();
    const key = row.cardHandle ?? row.archiveId;
    if (!token || !key || this.requestedCovers.get(row.id) === key) return;
    this.requestedCovers.set(row.id, key);
    this.http.get<{archiveId: string; asset: ArchiveMedia}>(this.endpoint + '/portal/' + row.id + '/cover', {
      headers: {Authorization:'Bearer ' + token},
    }).pipe(
      switchMap(({archiveId, asset}) => this.archive.previewMedia(archiveId, asset)),
      catchError(() => EMPTY),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(blob => {
      if (this.requestedCovers.get(row.id) === key && /^image\/(jpeg|png|webp|gif|avif)$/.test(blob.type)) {
        this.covers.set(row.id, URL.createObjectURL(blob));
      }
    });
  }

  ngOnDestroy(): void {
    this.coverObserver?.disconnect();
    for (const url of this.covers.values()) URL.revokeObjectURL(url);
  }
}

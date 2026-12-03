import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, catchError, from, mergeMap, switchMap } from 'rxjs';
import { ArchiveApiService } from './archive-api.service';
import { ActivatedRoute } from '@angular/router';
import { LAUNCH_ROWS } from './historical-launch-catalog';
import { SAMPLE_ROWS } from './historical-sample-catalog';

@Component({
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main dir="rtl">
      @if (launch) {<h1>מועמדים להשקת הארכיון</h1>} @else {<h1>מדגם הקמפיינים ההיסטוריים</h1>
      <p>HIST-13A-SAMPLE · שבע טיוטות מקומיות ושלושה פיילוטים לקריאה בלבד</p>}
      <div class="cards">
        @for (row of rows; track row.id) {
          <article>
            @if (covers().get(row.id); as cover) {
              <img [src]="cover" alt="" />
            } @else {
              <div class="no-cover">תמונה ממוזערת אינה זמינה</div>
            }
            <h2>{{ row.title }}</h2>
            @if (launch) {
              <label><input type="checkbox" [checked]="selected().has(row.id)" (change)="toggle(row.id)">
                מועמד להשקה</label>
              <p>גיוס / יעד / תומכים ? {{ row.elements || '?' }}</p>
              <p>{{ row.status === 'Verified' ? 'נתונים מאומתים' : 'נתוני קטלוג' }}</p>
            } @else {
            <p><strong>{{ row.status }}</strong></p>
            <p>{{ row.elements }}</p>
            <p><strong>קטגוריה ומיקום</strong> {{ row.facts }}</p>
            <p><strong>חוסרים</strong> {{ row.missing }}</p>
            <p><strong>ליקויים לבדיקה</strong> {{ row.issues }}</p>
            }
            <nav>
              <a [href]="row.source" target="_blank" rel="noopener noreferrer">מקור</a>
              <a [href]="'/archive-preview/' + row.preview + (launch ? '/v2?launch=1' : '/v2')">Preview פרטי</a>
              @if (launch) {<a [href]="'/historical-studio/' + row.preview">Simple Studio</a>}
            </nav>
          </article>
        }
      </div>
    </main>
  `,
  styles: [`
    main {max-width:1200px;margin:auto;padding:24px}
    .cards {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:16px}
    article {border:1px solid #d8e4df;border-radius:12px;padding:14px}
    img,.no-cover {width:100%;height:128px;object-fit:contain;border-radius:8px;background:#f3f7f5}
    .no-cover {display:grid;place-items:center}
    h2 {font-size:1.1rem;margin-block:12px 6px}
    nav {display:flex;gap:16px}
  `],
})
export class HistoricalSampleIndexComponent {
  readonly launch = inject(ActivatedRoute).snapshot.data['historicalLaunch'] === true;
  readonly rows = this.launch ? LAUNCH_ROWS : SAMPLE_ROWS;
  readonly selected = signal(new Set<string>(this.launch ?
    JSON.parse(localStorage.getItem('hamonym:historical-launch-selection') ?? '[]') : []));

  toggle(id: string): void {
    const next = new Set(this.selected());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    localStorage.setItem('hamonym:historical-launch-selection',JSON.stringify([...next]));
    this.selected.set(next);
  }
  readonly covers = signal(new Map<string, string>());
  private readonly archive = inject(ArchiveApiService);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    from(this.rows).pipe(
      mergeMap(row => this.archive.preview(row.preview, undefined, 'hist10a').pipe(
        switchMap(page => {
          const preview = page.convertedPreview;
          if (!preview || page.canonical !== null) return EMPTY;
          const hero = preview.document.content['hero'] ?? {};
          const preferred = [row.cardHandle, hero['videoPoster'], hero['image'], hero['orgLogo']];
          const binding = preferred.map(handle => typeof handle === 'string' ? preview.bindings[handle] : undefined)
            .find(item => item && (item.reviewStatus === 'approved' || item.reviewedForPrivatePreview));
          const asset = page.presentation.privateMedia?.find(item =>
            item.role !== 'video' && binding?.role === item.role && binding.ordinal === item.ordinal);
          return asset ? this.archive.previewMedia(row.preview, asset).pipe(
            switchMap(blob => /^image\/(jpeg|png|webp|gif|avif)$/.test(blob.type) ? [{id:row.id,blob}] : EMPTY),
          ) : EMPTY;
        }),
        catchError(() => EMPTY),
      ), 3),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(({id,blob}) => {
      const url = URL.createObjectURL(blob);
      this.covers.update(items => new Map(items).set(id,url));
    });
    this.destroyRef.onDestroy(() => this.covers().forEach(url => URL.revokeObjectURL(url)));
  }
}

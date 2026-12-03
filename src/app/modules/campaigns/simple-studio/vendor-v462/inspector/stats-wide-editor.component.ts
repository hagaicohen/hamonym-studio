import { AfterViewInit, Component, ElementRef, ViewChild, inject } from '@angular/core';
import { StatsInspectorComponent, STATS_CATEGORIES } from './stats-inspector.component';
import { InspectorService } from './inspector.service';
import { WideEditorService } from './wide-editor';

@Component({
  selector: 'ham-stats-wide-editor',
  standalone: true,
  imports: [StatsInspectorComponent],
  template: `
    <dialog #window dir="rtl" aria-labelledby="stats-editor-title"
      (close)="wide.close()" (click)="$event.target === window && window.close()">
      <header>
        <div>
          <small>עיצוב הקמפיין / נתוני הגיוס</small>
          <h2 id="stats-editor-title">נתוני הגיוס</h2>
          <p>עיצוב, פריסה והנפשה של תיבת הגיוס. הנתונים העסקיים לקריאה בלבד.</p>
        </div>
        <button type="button" autofocus aria-label="סגירת חלון העיצוב" (click)="window.close()">חזרה לפאנל</button>
      </header>
      <nav aria-label="קטגוריות עריכה">
        @for (category of categories; track category[0]) {
          <button type="button" [attr.aria-pressed]="inspector.statsCategory() === category[0]"
            (click)="inspector.statsCategory.set(category[0])">{{ category[1] }}</button>
        }
      </nav>
      <main>
        <ham-stats-inspector [category]="inspector.statsCategory()" [wide]="true" />
      </main>
      <footer>
        <small>השינויים נשמרים במסמך עיצוב הקמפיין</small>
        <button type="button" (click)="window.close()">חזרה לפאנל</button>
      </footer>
    </dialog>
  `,
  styles: [`
    dialog {
      box-sizing:border-box; inline-size:min(1320px,calc(100% - 48px)); max-block-size:calc(100dvh - 48px);
      padding:0; border:1px solid #dce6e0; border-radius:18px; background:#fff; overflow:hidden;
      color:#203b32; font:inherit; font-size:14px; line-height:1.5; box-shadow:0 16px 50px #183b3212;
    }
    dialog[open] { display:flex; flex-direction:column; }
    dialog::backdrop { background:rgb(18 38 33 / 38%); }
    header, footer { display:flex; align-items:center; justify-content:space-between; gap:12px; flex:none; }
    header { padding:20px 26px; border-block-end:1px solid #dce6e0; }
    footer { padding:15px 24px; border-block-start:1px solid #dce6e0; background:#fafcfb; }
    h2 { font-size:19px; margin:3px 0; }
    p { margin:0; }
    small { color:#687b73; font-size:12px; }
    nav { flex:none; display:flex; flex-wrap:wrap; gap:8px; padding:12px 24px; background:#f7faf8; border-block-end:1px solid #dce6e0; }
    nav button { font-size:13px; min-height:38px; }
    main { overflow:auto; min-height:0; }
    button { font:inherit; color:inherit; padding:9px 13px; background:#fff; border:1px solid #dce6e0; border-radius:8px; cursor:pointer; }
    button[aria-pressed="true"] { color:#17634f; background:#e8f4ee; border-color:#217e68; font-weight:700; }
    button:focus-visible { outline:2px solid #68a993; outline-offset:3px; }
    @media (max-width:760px) {
      dialog { inline-size:calc(100% - 20px); max-block-size:calc(100dvh - 20px); }
      header, footer { padding:14px; }
      nav { padding:10px; }
    }
  `],
})
export class StatsWideEditorComponent implements AfterViewInit {
  readonly categories = STATS_CATEGORIES;
  readonly inspector = inject(InspectorService);
  readonly wide = inject(WideEditorService);
  @ViewChild('window', { static: true }) private dialog!: ElementRef<HTMLDialogElement>;

  ngAfterViewInit(): void {
    this.dialog.nativeElement.showModal();
  }
}

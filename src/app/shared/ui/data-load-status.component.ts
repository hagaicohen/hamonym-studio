import { Component, input, output } from '@angular/core';
import { LoadPhase } from './data-load';

@Component({
  selector: 'app-data-load-status',
  standalone: true,
  template: `
    @switch (phase()) {
      @case ('loading') {
        <p class="status" role="status"><span class="campaign-spinner-ring" aria-hidden="true"></span>{{ loadingText() }}</p>
      }
      @case ('refreshing') {
        <p class="status" role="status"><span class="campaign-spinner-ring" aria-hidden="true"></span>מעדכן נתונים…</p>
      }
      @case ('empty') {
        @if (emptyText()) { <p class="status" role="status">{{ emptyText() }}</p> }
      }
      @case ('error') {
        <div class="status"><span role="alert">{{ errorText() }}</span><button type="button" (click)="retry.emit()">נסה שוב</button></div>
      }
      @case ('refresh-error') {
        <div class="status"><span role="alert">העדכון נכשל. מוצגים הנתונים האחרונים שהתקבלו.</span><button type="button" (click)="retry.emit()">נסה שוב</button></div>
      }
    }
  `,
  styles: `
    .status { display:flex; flex-wrap:wrap; align-items:center; gap:8px; margin:8px 0; color:#475569; font-size:13px; }
    .campaign-spinner-ring { flex:none; width:16px; height:16px; border-width:2px; }
    button { min-height:36px; padding:0 10px; border:1px solid #d9dce3; border-radius:8px; background:#fff; color:#51419a; font:inherit; cursor:pointer; }
    button:hover { background:#f4f1fb; }
    button:focus-visible { outline:2px solid #51419a; outline-offset:2px; }
  `,
  host: {dir: 'rtl'},
})
export class DataLoadStatusComponent {
  readonly phase = input.required<LoadPhase>();
  readonly loadingText = input('טוען נתונים…');
  readonly errorText = input('הטעינה נכשלה זמנית.');
  readonly emptyText = input('');
  readonly retry = output<void>();
}

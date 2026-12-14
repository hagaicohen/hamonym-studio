import { Component, input, signal } from '@angular/core';

@Component({
  selector: 'hm-admin-mobile-filters',
  standalone: true,
  host: { '[class.is-expanded]': 'expanded()' },
  template: `
    <button type="button" [attr.aria-expanded]="expanded()" (click)="toggle()">
      <span>סינון והגדרות תצוגה @if (active()) { <small>פעיל</small> }</span>
      <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true">
        <path d="m4 6 4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    </button>
  `,
  styles: [`
    :host { display: none; }
    @media (max-width: 768px) {
      :host-context(.admin-mobile-optin) { display: block; min-inline-size: 0; inline-size: 100%; }
    }
    button {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      box-sizing: border-box;
      inline-size: 100%;
      min-block-size: 44px;
      padding-inline: 12px;
      border: 1px solid var(--campaign-border, #e1e5ec);
      border-radius: 9px;
      background: white;
      color: var(--hm-admin-primary, #514098);
      text-align: start;
      font: inherit;
      font-weight: 600;
      cursor: pointer;
    }
    button[aria-expanded="true"] svg { transform: rotate(180deg); }
    button:focus-visible { outline: 2px solid var(--hm-admin-focus-ring, #7660bd); outline-offset: -2px; }
    small { margin-inline-start: 6px; font-weight: 500; }
  `],
})
export class AdminMobileFiltersComponent {
  readonly active = input(false);
  protected readonly expanded = signal(false);

  protected toggle(): void { this.expanded.update(value => !value); }
}

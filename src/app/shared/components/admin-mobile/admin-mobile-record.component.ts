import { Component, signal } from '@angular/core';

@Component({
  selector: 'td[hmAdminMobileDetails]',
  standalone: true,
  host: {
    '[class.is-expanded]': 'expanded()',
    '(click)': '$event.stopPropagation()',
  },
  template: `
    <details #details (toggle)="expanded.set(details.open)">
      <summary>פרטים נוספים</summary>
    </details>
  `,
  styles: [`
    details { inline-size: 100%; }
    summary {
      display: flex;
      align-items: center;
      justify-content: space-between;
      min-block-size: var(--admin-mobile-control, 44px);
      padding-inline: 4px;
      color: var(--hm-admin-primary, #514098);
      font-weight: 600;
      list-style: none;
      cursor: pointer;
    }
    summary::-webkit-details-marker { display: none; }
    summary::after {
      content: '';
      inline-size: 7px;
      block-size: 7px;
      border: solid currentColor;
      border-width: 0 1.5px 1.5px 0;
      transform: rotate(45deg);
    }
    details[open] summary::after { transform: rotate(225deg); }
    summary:focus-visible { outline: 2px solid var(--hm-admin-focus-ring, #7660bd); outline-offset: -2px; }
  `],
})
export class AdminMobileRecordComponent {
  protected readonly expanded = signal(false);
}

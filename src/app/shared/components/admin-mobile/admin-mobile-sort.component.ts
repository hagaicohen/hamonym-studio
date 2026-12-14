import { Component, computed, input, output } from '@angular/core';
import { DropdownComponent, DropdownOptionComponent } from '../../ui/dropdown/dropdown.component';

export type AdminSortDirection = 'asc' | 'desc';

@Component({
  selector: 'hm-admin-mobile-sort',
  standalone: true,
  imports: [DropdownComponent, DropdownOptionComponent],
  template: `
    <app-dropdown [actionMode]="true" preferMobileSheet [triggerText]="caption()" label="מיון"
      (selectionChange)="change($event)">
      @for (field of fields(); track field.key) {
        <app-dropdown-option [value]="{ field: field.key, direction: 'asc' }">{{ field.label }} · {{ field.asc || 'עולה' }}</app-dropdown-option>
        <app-dropdown-option [value]="{ field: field.key, direction: 'desc' }">{{ field.label }} · {{ field.desc || 'יורד' }}</app-dropdown-option>
      }
    </app-dropdown>
  `,
  styles: [`:host, app-dropdown { display: block; inline-size: 100%; min-inline-size: 0; } :host { margin-block: 8px; }`],
})
export class AdminMobileSortComponent {
  readonly fields = input.required<readonly { key: string; label: string; asc?: string; desc?: string }[]>();
  readonly field = input.required<string>();
  readonly direction = input.required<AdminSortDirection>();
  readonly sortChange = output<{ field: string; direction: AdminSortDirection }>();
  readonly caption = computed(() => {
    const field = this.fields().find(option => option.key === this.field());
    if (!field) return 'מיון';
    const direction = this.direction();
    return 'מיון: ' + (field[direction] || field.label + ' · ' + (direction === 'asc' ? 'עולה' : 'יורד'));
  });

  change(value: { field: string; direction: AdminSortDirection }): void {
    if (value.field !== this.field() || value.direction !== this.direction()) this.sortChange.emit(value);
  }
}

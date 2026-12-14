import { Component, computed, input, output, signal } from '@angular/core';
import { ChevronDown, LucideAngularModule } from 'lucide-angular';
import { HmIconComponent } from '../../ui/design-system/icon.component';

export type AdminSortDirection = 'asc' | 'desc';
type SortField = { key: string; label: string; asc?: string; desc?: string };
type SortSelection = { field: string; direction: AdminSortDirection };

@Component({
  selector: 'hm-admin-mobile-sort',
  standalone: true,
  imports: [HmIconComponent, LucideAngularModule],
  template: `
    <button class="trigger" type="button" aria-haspopup="dialog" (click)="open(sheet)">
      <span>מיון: <strong>{{ caption() }}</strong></span>
      <lucide-icon [img]="chevron" [size]="14" aria-hidden="true" />
    </button>
    <dialog #sheet aria-label="מיון לפי" dir="rtl" (click)="closeOnBackdrop($event, sheet)">
      <form (submit)="$event.preventDefault(); apply(sheet)">
        <header>
          <h2>מיון לפי</h2>
          <button class="close" type="button" aria-label="סגירה" (click)="sheet.close()"><app-icon name="x" /></button>
        </header>
        <fieldset>
          <legend class="sr-only">שדה מיון</legend>
          @for (option of fields(); track option.key) {
            <label class="field">
              <input type="radio" name="sort-field" [checked]="draftField() === option.key" (change)="draftField.set(option.key)" />
              {{ option.label }}
            </label>
          }
        </fieldset>
        <fieldset>
          <legend>סדר המיון</legend>
          <div class="segments">
            @for (order of directions; track order) {
              <label [class.active]="draftDirection() === order">
                <input type="radio" name="sort-direction" [checked]="draftDirection() === order" (change)="draftDirection.set(order)" />
                {{ directionLabel(draftOption(), order) }}
                <span aria-hidden="true">{{ order === 'asc' ? '↑' : '↓' }}</span>
              </label>
            }
          </div>
        </fieldset>
        <button type="submit" class="apply">החל מיון</button>
      </form>
    </dialog>
  `,
  styles: [`
    :host { display: block; min-inline-size: 0; margin-block: 8px; color: #283247; }
    button { font: inherit; cursor: pointer; }
    .trigger { box-sizing: border-box; inline-size: 100%; min-block-size: 44px; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 12px; text-align: start; border: 1px solid #dce0e7; border-radius: 10px; background: #fff; color: inherit; }
    .trigger lucide-icon { flex: none; color: #687487; }
    dialog { box-sizing: border-box; inset: auto 0 0; margin: 0 auto; inline-size: 100%; max-inline-size: 540px; max-block-size: 86dvh; padding: 12px 12px max(12px, env(safe-area-inset-bottom)); border: 0; border-radius: 16px 16px 0 0; color: inherit; overscroll-behavior: contain; }
    dialog::backdrop { background: #20243770; }
    form { display: grid; gap: 10px; }
    header { display: flex; justify-content: space-between; align-items: center; }
    h2 { margin: 0; font-size: 18px; }
    .close { min-inline-size: 44px; min-block-size: 44px; border: 0; background: transparent; color: #65468e; }
    fieldset { margin: 0; padding: 0; border: 0; min-inline-size: 0; }
    legend { padding: 0; color: #687487; font-size: 12px; }
    .field { display: flex; gap: 10px; align-items: center; min-block-size: 46px; border-block-end: 1px solid #eee; cursor: pointer; }
    .field input { accent-color: #65468e; }
    .segments { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; margin-block: 6px; }
    .segments label { position: relative; display: flex; gap: 5px; align-items: center; justify-content: center; padding: 4px; text-align: center; min-block-size: 44px; border: 1px solid #ddd; border-radius: 8px; cursor: pointer; }
    .segments input, .sr-only { position: absolute; inline-size: 1px; block-size: 1px; clip-path: inset(50%); overflow: hidden; white-space: nowrap; }
    .segments .active { background: #f0edf7; color: #65468e; border-color: #8d74b2; }
    .segments label:has(:focus-visible), button:focus-visible { outline: 2px solid #65468e; outline-offset: 2px; }
    .apply { min-block-size: 44px; border: 0; border-radius: 8px; background: #65468e; color: #fff; }
  `],
})
export class AdminMobileSortComponent {
  readonly fields = input.required<readonly SortField[]>();
  readonly field = input.required<string>();
  readonly direction = input.required<AdminSortDirection>();
  readonly sortChange = output<SortSelection>();
  protected readonly chevron = ChevronDown;
  protected readonly directions = ['asc', 'desc'] as const;
  protected readonly draftField = signal('');
  protected readonly draftDirection = signal<AdminSortDirection>('asc');
  protected readonly draftOption = computed(() => this.fields().find(option => option.key === this.draftField()));
  protected readonly caption = computed(() => {
    const option = this.fields().find(field => field.key === this.field());
    return option ? option.label + ' · ' + this.directionLabel(option, this.direction()) : 'בחירת מיון';
  });

  protected directionLabel(option: SortField | undefined, direction: AdminSortDirection): string {
    return option?.[direction] || (direction === 'asc' ? 'עולה' : 'יורד');
  }

  protected open(sheet: HTMLDialogElement): void {
    this.draftField.set(this.field());
    this.draftDirection.set(this.direction());
    sheet.showModal();
  }

  protected apply(sheet: HTMLDialogElement): void {
    const field = this.draftField();
    const direction = this.draftDirection();
    if (this.draftOption() && (field !== this.field() || direction !== this.direction())) {
      this.sortChange.emit({ field, direction });
    }
    sheet.close();
  }

  protected closeOnBackdrop(event: MouseEvent, sheet: HTMLDialogElement): void {
    if (event.target !== sheet) return;
    const { left, right, top, bottom } = sheet.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) sheet.close();
  }
}

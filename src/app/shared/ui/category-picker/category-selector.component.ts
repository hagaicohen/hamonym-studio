import { CategoryLabelComponent } from './category-label.component';
import { ChangeDetectionStrategy, Component, ElementRef, EventEmitter, HostListener, Input, Output, ViewChild, signal } from '@angular/core';
import { LucideAngularModule, Check, ChevronDown, Search, X } from 'lucide-angular';
import { NgTemplateOutlet } from '@angular/common';
import { categoryLabelOverride, categorySearchText } from '../../config/shared-category-catalog';
import { ENTITY_CATEGORIES } from '../../config/entity-categories';
import { normalizeCategoryText } from './category-selection';
import { CategoryOption, categoryLabel } from '../../config/category-presentation';

/**
 * Shared searchable category list: multiple organization activities or one
 * campaign purpose. Selected IDs retain their order and unknown legacy values.
 */
@Component({
  selector: 'app-category-selector',
  standalone: true,
  imports: [LucideAngularModule, NgTemplateOutlet, CategoryLabelComponent],
  templateUrl: './category-selector.component.html',
  styleUrl: './category-picker.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CategorySelectorComponent {
  @ViewChild('options') private options?: ElementRef<HTMLElement>;
  @Input() categories: CategoryOption[] = ENTITY_CATEGORIES;
  @Input() selected: string[] | null | undefined = [];
  @Input() inputId = 'category-search';
  @Input() multiple = true;
  @Input() label = 'חיפוש ובחירת קטגוריות';
  @Input() subcategory = '';
  @Input() limit?: number;
  @Input() compact = false;
  @Input() filterMode = false;
  @Input() useOptionLabels = false;
  @Input() emptyLabel = 'ללא קטגוריה';
  @ViewChild('compactPanel') compactPanel?: ElementRef<HTMLDetailsElement>;
  onCompactToggle(): void {
    const panel = this.compactPanel?.nativeElement;
    if (this.filterMode && panel?.open) panel.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
  }
  clearCompact(): void { this.emit([]); this.closeCompact(); }
  @HostListener('document:pointerdown', ['$event'])
  closeOnOutside(event: PointerEvent): void {
    const panel = this.compactPanel?.nativeElement;
    if (panel?.open && event.target instanceof Node && !panel.contains(event.target)) panel.open = false;
  }

  closeOnEscape(event: Event): void {
    if (!this.compactPanel?.nativeElement.open) return;
    event.stopPropagation();
    event.preventDefault();
    this.closeCompact();
  }

  closeCompact(): void {
    const panel = this.compactPanel?.nativeElement;
    if (!panel) return;
    if (this.filterMode) this.query.set('');
    panel.open = false;
    panel.querySelector('summary')?.focus();
  }
  @Output() subcategorySelected = new EventEmitter<{ id: string; value: string }>();
  categoryLabel(category: CategoryOption): string {
    return this.useOptionLabels ? categoryLabelOverride(category.id) ?? category.label : categoryLabel(category);
  }

  @Output() selectedChange = new EventEmitter<string[]>();

  readonly query = signal('');
  readonly Check = Check;
  readonly ChevronDown = ChevronDown;
  readonly Search = Search;
  readonly X = X;

  get selectedIds(): string[] {
    return [...new Set(this.selected ?? [])];
  }

  get visible(): CategoryOption[] {
    const q = normalizeCategoryText(this.query());
    const matches = q ? this.categories.filter(c => normalizeCategoryText([this.categoryLabel(c), c.label, categorySearchText(c.id), ...(c.sub || [])].join(' ')).includes(q)) : this.categories;
    return this.limit ? matches.slice(0, this.limit) : matches;
  }

  labelOf(id: string): string {
    const category = this.categories.find(c => c.id === id);
    return category ? this.categoryLabel(category) : id;
  }
  isSelected(id: string): boolean {
    return this.selectedIds.includes(id);
  }

  toggle(id: string): void {
    if (!this.multiple) { if (!this.isSelected(id)) this.emit([id]); this.closeCompact(); return; }
    this.emit(this.isSelected(id) ? this.selectedIds.filter((c) => c !== id) : [...this.selectedIds, id]);
  }

  matchingSubcategories(category: CategoryOption): string[] {
    const query = normalizeCategoryText(this.query());
    return !this.multiple && query ? (category.sub || []).filter(value => normalizeCategoryText(value).includes(query)) : [];
  }
  chooseSubcategory(id: string, value: string): void {
    this.subcategorySelected.emit({ id, value });
  }

  remove(id: string): void {
    this.emit(this.selectedIds.filter((c) => c !== id));
  }

  onSearch(event: Event): void {
    this.query.set((event.target as HTMLInputElement).value);
  }

  clearSearch(input: HTMLInputElement): void {
    input.value = '';
    this.query.set('');
  }
  searchKey(event: KeyboardEvent): void {
    if (event.key !== 'ArrowDown' && event.key !== 'Enter') return;
    event.preventDefault();
    const first = this.options?.nativeElement.querySelector<HTMLButtonElement>(this.filterMode ? '[data-category-option]' : 'button');
    if (event.key === 'Enter') first?.click(); else first?.focus();
  }
  optionKey(event: KeyboardEvent): void {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const options = Array.from(this.options?.nativeElement.querySelectorAll<HTMLButtonElement>('button') || []);
    const index = options.indexOf(event.target as HTMLButtonElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : index + (event.key === 'ArrowDown' ? 1 : -1);
    event.preventDefault();
    options[Math.max(0, Math.min(next, options.length - 1))]?.focus();
  }

  private emit(list: string[]): void {
    this.selected = list;
    this.selectedChange.emit(list);
  }
}

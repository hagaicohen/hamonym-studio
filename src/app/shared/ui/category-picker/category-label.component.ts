import { HmIconComponent } from '../design-system/icon.component';
import { categoryPresentation } from '../../config/shared-category-catalog';
import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';
import { canonicalCategoryLabel, categoryLineIcon } from '../../config/category-presentation';

@Component({
  selector: 'app-category-label',
  standalone: true,
  host: { '[class.truncate]': 'truncate' },
  imports: [LucideAngularModule, HmIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@if (presentation(id)?.customIcon; as custom) { <app-icon [name]="custom" [size]="size" /> } @else { <lucide-icon [img]="icon(id)" [size]="size" [strokeWidth]="1.75" aria-hidden="true" /> }<span>{{ label || name(id) || empty }}</span>`,
  styles: [`:host{display:inline-flex;align-items:center;gap:6px;min-inline-size:0}:host lucide-icon{display:inline-flex;flex:none}:host(.truncate) span{min-inline-size:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}`],
})
export class CategoryLabelComponent {
  @Input() id = '';
  @Input() label = '';
  @Input() empty = '';
  @Input() size = 16;
  @Input() truncate = false;
  readonly presentation = categoryPresentation;
  readonly icon = categoryLineIcon;
  readonly name = canonicalCategoryLabel;
}

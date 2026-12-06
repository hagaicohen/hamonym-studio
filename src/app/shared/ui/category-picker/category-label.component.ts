import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';
import { canonicalCategoryLabel, categoryLineIcon } from '../../config/category-presentation';

@Component({
  selector: 'app-category-label',
  standalone: true,
  imports: [LucideAngularModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<lucide-icon [img]="icon(id)" [size]="size" [strokeWidth]="1.75" aria-hidden="true" />{{ label || name(id) || empty }}`,
  styles: [`:host{display:inline-flex;align-items:center;gap:6px;min-inline-size:0}:host lucide-icon{display:inline-flex;flex:none}`],
})
export class CategoryLabelComponent {
  @Input() id = '';
  @Input() label = '';
  @Input() empty = '';
  @Input() size = 16;
  readonly icon = categoryLineIcon;
  readonly name = canonicalCategoryLabel;
}

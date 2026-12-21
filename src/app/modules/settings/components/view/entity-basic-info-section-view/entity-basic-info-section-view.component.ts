import { sharedCategoryName } from '../../../../../shared/config/shared-category-catalog';
import {
  Component,
  EventEmitter,
  Input,
  Output,
  inject,
  OnChanges,
} from '@angular/core';

import { CommonModule } from '@angular/common';

import { FormsModule } from '@angular/forms';

import { ENTITY_CATEGORIES } from '../../../../../shared/config/entity-categories';
import { joinCategories } from '../../../../../shared/ui/category-picker/category-selection';

import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';

import { EntitiesService } from '../../../../../core/services/entities.service';

import { LucideAngularModule, Building2, Pencil, TriangleAlert } from 'lucide-angular';

@Component({
  selector: 'app-entity-basic-info-section-view',

  standalone: true,

  imports: [CommonModule, FormsModule, LucideAngularModule],

  templateUrl: './entity-basic-info-section-view.component.html',

  styleUrls: ['./entity-basic-info-section-view.component.css', '../../entity-settings/entity-settings-section.css'],
})
export class EntityBasicInfoSectionViewComponent implements OnChanges {
  private entitiesService = inject(EntitiesService);

  private sanitizer = inject(DomSanitizer);

  readonly Building2 = Building2;
  readonly PencilIcon = Pencil;
  readonly AlertIcon = TriangleAlert;

  @Input()
  entity: any;

  @Input()
  hasUnsavedChanges = false;

  @Output()
  edit = new EventEmitter<void>();

  @Output()
  save = new EventEmitter<void>();

  @Output()
  cancel = new EventEmitter<void>();

  categories = ENTITY_CATEGORIES;

  associationDocumentUrl?: SafeResourceUrl;

  taxDocumentUrl?: SafeResourceUrl;

  ngOnChanges(): void {
    if (!this.entity?.id) {
      return;
    }

    this.associationDocumentUrl = this.sanitizer.bypassSecurityTrustResourceUrl(
      this.entitiesService.getAssociationDocumentUrl(this.entity.id),
    );

    this.taxDocumentUrl = this.sanitizer.bypassSecurityTrustResourceUrl(
      this.entitiesService.getTaxDocumentUrl(this.entity.id),
    );
  }

  get entityTypeLabel(): string {
    switch (this.entity?.entity_type) {
      case 'association':
        return 'עמותה';

      case 'chalatz':
        return 'חל״צ';

      case 'company':
        return 'חברה';

      default:
        return 'יישות';
    }
  }

  get categoryList(): string[] {
    return joinCategories(this.entity?.primary_category, this.entity?.secondary_categories);
  }

  getCategoryLabel(categoryId: string): string {
    return sharedCategoryName(categoryId) || '-';
  }
}

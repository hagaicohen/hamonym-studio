import { sharedCategoryName } from '../../../../../shared/config/shared-category-catalog';
import { DropdownComponent, DropdownOptionComponent } from '../../../../../shared/ui/dropdown/dropdown.component';
// entity-basic-info-section-edit.component.ts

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
import { CategorySelectorComponent } from '../../../../../shared/ui/category-picker/category-selector.component';
import { joinCategories, splitCategories } from '../../../../../shared/ui/category-picker/category-selection';
import { CategorySuggestComponent } from '../../../../../shared/ui/category-picker/category-suggest.component';
import { CATEGORY_SUGGESTIONS_ENABLED } from '../../../../../shared/config/category-suggestions';

import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';

import { EntitiesService } from '../../../../../core/services/entities.service';

import { LucideAngularModule, Building2 } from 'lucide-angular';

import { SectionSaveState } from '../../../models/section-save-state.model';
import { RegistrationIdentityCheckComponent, IdentityCheckState } from '../../../../../shared/components/registration-identity-check/registration-identity-check.component';

@Component({
  selector: 'app-entity-basic-info-section-edit',

  standalone: true,

  imports: [DropdownComponent, DropdownOptionComponent, CommonModule, FormsModule, LucideAngularModule, RegistrationIdentityCheckComponent, CategorySelectorComponent, CategorySuggestComponent],

  templateUrl: './entity-basic-info-section-edit.component.html',

  styleUrls: ['./entity-basic-info-section-edit.component.css', '../../entity-settings/entity-settings-section.css'],
})
export class EntityBasicInfoSectionEditComponent implements OnChanges {
  identityCheck:IdentityCheckState={status:'idle'};
  private identityKey='';
  private entitiesService = inject(EntitiesService);

  private sanitizer = inject(DomSanitizer);

  @Input()
  entity: any;

  @Input()
  editMode = false;

  @Output()
  entityChange = new EventEmitter<any>();

  @Output()
  save = new EventEmitter<void>();

  @Output()
  cancel = new EventEmitter<void>();

  @Input()
  saveState: SectionSaveState = {
    isSaving: false,

    saveCompleted: false,

    saveFailed: false,
  };
  @Input()
  saveError = '';

  @Input()
  showInlineError = false;

  categories = ENTITY_CATEGORIES;

  readonly categorySuggestionsEnabled = CATEGORY_SUGGESTIONS_ENABLED;

  readonly Building2 = Building2;

  associationDocumentUrl?: SafeResourceUrl;

  taxDocumentUrl?: SafeResourceUrl;

  ngOnChanges(): void {
    const key=`${this.entity?.id}:${this.entity?.entity_type}:${this.entity?.registration_number}`;
    if(key!==this.identityKey) {this.identityKey=key;this.identityCheck={status:'idle'};}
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

  updateField(field: string, value: any) {
    if (field==='registration_number') this.identityCheck={status:'idle'};
    this.entityChange.emit({
      [field]: value,
    });
  }

  get categoryList(): string[] {
    return joinCategories(this.entity?.primary_category, this.entity?.secondary_categories);
  }

  setCategories(list: string[]) {
    const { primary, secondary } = splitCategories(list);
    this.entityChange.emit({ primary_category: primary || null, secondary_categories: secondary });
  }

  onAssociationCertificateSelected(event: Event): void {
    const input = event.target as HTMLInputElement;

    const file = input.files?.[0];

    if (!file) {
      return;
    }

    this.updateField('association_certificate_file', file);

    this.updateField('association_certificate_name', file.name);

    this.entity = {
      ...this.entity,

      association_certificate_file: file,

      association_certificate_name: file.name,
    };
  }

  onTaxDocumentSelected(event: Event): void {
    const input = event.target as HTMLInputElement;

    const file = input.files?.[0];

    if (!file) {
      return;
    }

    this.updateField('tax_document_file', file);

    this.updateField('tax_document_name', file.name);

    this.entity = {
      ...this.entity,

      tax_document_file: file,

      tax_document_name: file.name,
    };
  }

  removeAssociationCertificate(): void {
    this.updateField('association_certificate_file', null);

    this.updateField('association_certificate_name', null);

    this.entity = {
      ...this.entity,

      association_certificate_file: null,

      association_certificate_name: null,
    };
  }

  removeTaxDocument(): void {
    this.updateField('tax_document_file', null);

    this.updateField('tax_document_name', null);

    this.entity = {
      ...this.entity,

      tax_document_file: null,

      tax_document_name: null,
    };
  }

  getCategoryLabel(categoryId: string): string {
    return sharedCategoryName(categoryId) || '-';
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
}

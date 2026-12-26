import { paymentLabels, supportedStatuses } from '../../../../campaigns/shared/payment-marks.component';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { LucideAngularModule, WalletCards, Pencil, TriangleAlert } from 'lucide-angular';

@Component({
  selector: 'app-entity-payment-section-view',
  standalone: true,
  imports: [CommonModule, LucideAngularModule],
  templateUrl: './entity-payment-section-view.component.html',
  styleUrls: ['./entity-payment-section-view.component.css', '../../entity-settings/entity-settings-section.css'],
})
export class EntityPaymentSectionViewComponent {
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

  @Output()
  testConnection = new EventEmitter<void>();

  readonly paymentLabels = paymentLabels;
  get paymentStatuses() { return supportedStatuses(this.entity?.payment_method_status); }

  readonly WalletCards = WalletCards;
  readonly PencilIcon = Pencil;
  readonly AlertIcon = TriangleAlert;

  get statusLabel(): string {
    switch (this.entity?.cardcom_connection_status) {
      case 'success':
        return 'פעיל';

      case 'failed':
        return 'שגיאת חיבור';

      case 'skipped':
        return 'לא הוגדר';

      default:
        return 'לא הוגדר';
    }
  }

  get statusClass(): string {
    switch (this.entity?.cardcom_connection_status) {
      case 'success':
        return 'success';

      case 'failed':
        return 'failed';

      case 'skipped':
        return 'skipped';

      default:
        return 'not-tested';
    }
  }
}

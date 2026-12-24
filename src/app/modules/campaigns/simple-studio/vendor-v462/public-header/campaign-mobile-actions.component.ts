import { PaymentMarkComponent, paymentMarkAssets } from '../../../shared/payment-marks.component';
import { donationLabelColor } from '../../../shared/mobile-donation';
import { AfterViewInit, Component, ElementRef, EventEmitter, Input, OnDestroy, Output, ViewChild, inject } from '@angular/core';

@Component({
  selector: 'div[ham-campaign-mobile-actions]',
  standalone: true,
  imports: [PaymentMarkComponent],
  host: { '[class.ham-actions-preview]': 'preview', '[class.ham-actions-live]': '!preview' },
  templateUrl: './campaign-mobile-actions.component.html',
  styleUrls: ['./campaign-mobile-actions.component.css']
})
export class CampaignMobileActionsComponent implements AfterViewInit, OnDestroy {
  @Input() preview = false;
  @Input() accent = '';
  readonly labelColor = donationLabelColor;
  // Presentation only. The provider name alone is not proof of terminal support.
  readonly marks = paymentMarkAssets;

  @Output() donate = new EventEmitter<void>();
  @ViewChild('bar', {static:true}) private bar!: ElementRef<HTMLElement>;
  private host: ElementRef<HTMLElement> = inject(ElementRef);
  private footer?: HTMLElement | null;
  private observer?: ResizeObserver;

  ngAfterViewInit(): void {
    if (this.preview || typeof ResizeObserver === 'undefined') return;
    this.footer = this.host.nativeElement.closest<HTMLElement>('.with-platform-footer');
    if (this.footer) this.host.nativeElement.style.blockSize = '0';
    const measure = () => (this.footer || this.host.nativeElement).style.setProperty('--ham-bar-space', this.bar.nativeElement.offsetHeight + 'px');
    this.observer = new ResizeObserver(measure);
    this.observer.observe(this.bar.nativeElement);
    measure();
  }
  ngOnDestroy(): void { this.observer?.disconnect(); this.footer?.style.removeProperty('--ham-bar-space'); }
}

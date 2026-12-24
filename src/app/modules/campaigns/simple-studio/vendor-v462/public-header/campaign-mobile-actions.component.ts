import { donationLabelColor } from '../../../shared/mobile-donation';
import { AfterViewInit, Component, ElementRef, EventEmitter, Input, OnDestroy, Output, ViewChild, inject } from '@angular/core';

const markOrder = ['paypal', 'apple_pay', 'google_pay', 'card', 'bit'] as const;
type PaymentMark = {
  method: typeof markOrder[number];
  label: string;
  src: string;
};

@Component({
  selector: 'div[ham-campaign-mobile-actions]',
  standalone: true,
  host: { '[class.ham-actions-preview]': 'preview', '[class.ham-actions-live]': '!preview' },
  templateUrl: './campaign-mobile-actions.component.html',
  styleUrls: ['./campaign-mobile-actions.component.css']
})
export class CampaignMobileActionsComponent implements AfterViewInit, OnDestroy {
  @Input() preview = false;
  @Input() accent = '';
  readonly labelColor = donationLabelColor;
  // Presentation only. The provider name alone is not proof of terminal support.
  marks: PaymentMark[] = [];
  @Input() set verifiedMarks(assets: readonly PaymentMark[]) {
    this.marks = markOrder.flatMap(method => {
      const mark = assets.find(asset => asset.method === method && asset.src && asset.label);
      return mark ? [mark] : [];
    });
  }

  hideUnavailable(mark: PaymentMark): void {
    this.marks = this.marks.filter(item => item !== mark);
  }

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

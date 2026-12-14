import { booleanAttribute, AfterViewInit, Component, ElementRef, EventEmitter, HostListener, Input, OnDestroy, Output, ViewChild } from '@angular/core';

@Component({
  selector: 'app-admin-details-drawer',
  standalone: true,
  template: `<div class="drawer-backdrop" (click)="requestClose()"></div>
    <section #panel class="drawer" [class.mobile-bottom-sheet]="mobileBottomSheet" role="dialog" aria-modal="true" [attr.aria-label]="heading" tabindex="-1" dir="rtl">
      <header><h2>{{ heading }}</h2><button #closeButton type="button" [disabled]="closeDisabled" aria-label="סגירת פרטים" (click)="requestClose()">✕</button></header>
      <div class="drawer-content"><ng-content /></div>
      <footer><ng-content select="[drawerActions]" /></footer>
    </section>`,
  styles: [`
    :host { position: fixed; inset: 0; z-index: 1200; }
    * { box-sizing: border-box; }
    .drawer-backdrop { position: absolute; inset: 0; background: #0f172a66; }
    .drawer { position: absolute; inset-block: 0; inset-inline-end: 0; width: min(var(--admin-drawer-width, 440px), 100%); background: #fff; color: #1e293b; box-shadow: 0 0 32px #0f172a22; display: flex; flex-direction: column; }
    header { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 18px 20px; border-bottom: 1px solid #e2e8f0; }
    h2 { font-size: 16px; margin: 0; overflow-wrap: anywhere; }
    button { border: 1px solid #e2e8f0; background: #fff; color: var(--hm-admin-primary); border-radius: 8px; width: 36px; height: 36px; flex-shrink: 0; cursor: pointer; }
    button:focus-visible { outline: 2px solid var(--hm-admin-focus-ring); outline-offset: 2px; }
    .drawer-content { padding: 20px; overflow: auto; flex: 1; min-height: 0; }
    footer:not(:empty) { flex: none; padding: 14px 20px max(14px, env(safe-area-inset-bottom)); border-top: 1px solid #e2e8f0; }
    @media (max-width: 768px) {
      :host-context(.admin-mobile-optin) .drawer { inline-size: 100%; max-block-size: 100dvh; }
      :host-context(.admin-mobile-optin) .drawer-content { padding: 12px; }
      :host-context(.admin-mobile-optin) header button { inline-size: 44px; block-size: 44px; }
    }
    @media (max-width: 768px) {
      .drawer.mobile-bottom-sheet { inset-block: auto 0; inline-size: 100%; max-block-size: 86dvh; border-radius: 16px 16px 0 0; }
      .mobile-bottom-sheet header { padding: 12px; }
      .mobile-bottom-sheet .drawer-content { padding: 12px; overscroll-behavior: contain; }
    }
    @media(max-width: 700px) { .drawer { width:100%; } header, .drawer-content { padding: 12px; } button { width:44px;height:44px; } }
  `],
})
export class AdminDetailsDrawerComponent implements AfterViewInit, OnDestroy {
  @Input({ required: true }) heading = '';
  @Input({ transform: booleanAttribute }) mobileBottomSheet = false;
  @Input() closeDisabled = false;
  @Output() closed = new EventEmitter<void>();
  @ViewChild('panel') panel!: ElementRef<HTMLElement>;
  @ViewChild('closeButton') closeButton!: ElementRef<HTMLButtonElement>;
  private returnFocus = document.activeElement as HTMLElement | null;

  ngAfterViewInit(): void { this.closeButton.nativeElement.focus(); }
  ngOnDestroy(): void { if (this.returnFocus?.isConnected) this.returnFocus.focus(); }
  requestClose(): void { if (!this.closeDisabled) this.closed.emit(); }

  @HostListener('document:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    const isMobileSheet = this.mobileBottomSheet && this.panel.nativeElement.ownerDocument.defaultView?.matchMedia('(max-width: 768px)').matches;
    if (isMobileSheet && (event.defaultPrevented || (event.target as HTMLElement | null)?.closest?.('dialog[open]'))) return;
    if (event.key === 'Escape') { event.preventDefault(); this.requestClose(); return; }
    if (event.key !== 'Tab') return;
    const elements = Array.from(this.panel.nativeElement.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]')).filter(el => el.getClientRects().length > 0);
    const first = elements[0], last = elements[elements.length - 1];
    if (!this.panel.nativeElement.contains(document.activeElement)) { event.preventDefault(); (first || this.panel.nativeElement).focus(); return; }
    if (event.shiftKey && (document.activeElement === first || document.activeElement === this.panel.nativeElement)) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }
}

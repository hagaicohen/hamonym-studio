import { DOCUMENT } from '@angular/common';
import { ViewChild, AfterViewInit, ElementRef, HostListener, OnDestroy, Component, DestroyRef, Directive, input, inject, signal } from '@angular/core';

export function injectAdminMobile(onDesktop?: () => void) {
  const media = inject(DOCUMENT).defaultView?.matchMedia('(max-width: 768px)');
  const mobile = signal(media?.matches ?? false);
  if (media) {
    const change = (event: MediaQueryListEvent) => {
      mobile.set(event.matches);
      if (!event.matches) onDesktop?.();
    };
    media.addEventListener('change', change);
    inject(DestroyRef).onDestroy(() => media.removeEventListener('change', change));
  }
  return mobile.asReadonly();
}

@Directive({
  selector: '[hmAdminMobileCard]',
  standalone: true,
  host: { class: 'hm-mobile-card' },
})
export class AdminMobileCardDirective {}

@Component({
  selector: 'hm-admin-mobile-details',
  standalone: true,
  template: `
    <button #trigger type="button" aria-haspopup="dialog" [class.outlined]="outlined()"
      [class.ham-summary-expand]="centered()" (click)="open($event,panel)">{{triggerLabel()}}</button>
    <dialog #panel [class.centered]="centered()" [attr.aria-label]="heading()"
      (close)="restoreFocus(trigger)" (wheel)="guardScroll($event)" (touchmove)="guardScroll($event)"
      (click)="closeOnBackdrop($event, panel)">
      <header><strong>{{ heading() }}</strong><button type="button" (click)="panel.close()" aria-label="סגירה">×</button></header>
      <div class="content"><ng-content /></div>
    </dialog>
  `,
  styles: [`
    :host { display: block; min-inline-size: 0; }
    button { min-block-size: 44px; color: #514096; background: transparent; border: 0; font: inherit; cursor: pointer; }
    .outlined { inline-size: 100%; block-size: 100%; border: 1px solid #dedee7; border-radius: 8px; padding: 6px 4px; }
    button:focus-visible { outline: 2px solid #514096; outline-offset: 2px; }
    dialog { box-sizing: border-box; inset: auto 0 0; margin: 0 auto; inline-size: 100%; max-inline-size: 100%; max-block-size: 86dvh; padding: 12px 12px max(12px, env(safe-area-inset-bottom)); border: 0; border-radius: 16px 16px 0 0; color: #252c3d; overscroll-behavior: contain; }
    dialog::backdrop { background: #20243770; }
    button.ham-summary-expand {min-block-size:0}
    dialog.centered[open] {
      position:fixed; inset:0; margin:auto; inline-size:min(540px,calc(100vw - 28px)); max-block-size:80dvh;
      padding:0; border-radius:16px; display:flex; flex-direction:column; text-align:start;
      background:white; color:#24342f; overflow:hidden; box-shadow:0 14px 44px #1623192b;
    }
    dialog.centered header {flex:none;margin:0;padding:8px 18px;border-bottom:1px solid #e0e6e3}
    dialog.centered .content {display:block;overflow:auto;overscroll-behavior:contain;padding:16px 20px;overflow-wrap:anywhere}
    dialog.centered header button {color:inherit}

    header { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-block-end: 8px; }
    header button { min-inline-size: 44px; font-size: 20px; }
    .content { display: grid; gap: 8px; }
  `],
})
export class AdminMobileDetailsComponent {
  readonly outlined = input(false);
  readonly heading = input('פרטים נוספים');
  readonly centered = input(false);
  readonly triggerLabel = input('פרטים נוספים');
  open(event:MouseEvent,panel:HTMLDialogElement) {
    if (this.centered()) event.stopPropagation();
    panel.showModal();
    if (this.centered()) panel.querySelector('.content')?.scrollTo(0,0);
  }
  @ViewChild('panel') private panel!:ElementRef<HTMLDialogElement>;
  close() { this.panel.nativeElement.close(); }
  restoreFocus(trigger:HTMLButtonElement) {
    if (this.centered() && trigger.isConnected) trigger.focus({preventScroll:true});
  }
  guardScroll(event:Event) {
    if (this.centered() && !(event.target as Element)?.closest('.content')) event.preventDefault();
  }

  closeOnBackdrop(event: MouseEvent, panel: HTMLDialogElement): void {
    if (this.centered()) event.stopPropagation();
    if (event.target !== panel) return;
    const bounds = panel.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom) panel.close();
  }
}

export function adminGoalProgress(raised: number, goal: number | null | undefined): number | null {
  if (goal == null || !Number.isFinite(goal) || goal <= 0 || !Number.isFinite(raised)) return null;
  return Math.max(0, Math.round(raised / goal * 100));
}

@Directive({ selector: '[hmAdminDrawerFocus]', standalone: true })
export class AdminDrawerFocusDirective implements AfterViewInit, OnDestroy {
  readonly hmAdminDrawerFocus = input(false);
  private readonly panel = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private returnFocus: HTMLElement | null = null;

  ngAfterViewInit(): void {
    if (!this.hmAdminDrawerFocus()) return;
    this.returnFocus = this.panel.ownerDocument.activeElement as HTMLElement | null;
    this.focusable()[0]?.focus();
  }

  ngOnDestroy(): void {
    if (this.returnFocus?.isConnected) this.returnFocus.focus();
  }

  @HostListener('keydown', ['$event'])
  trapTab(event: KeyboardEvent): void {
    if (!this.hmAdminDrawerFocus() || event.key !== 'Tab') return;
    const focusable = this.focusable();
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey ? event.target === first : event.target === last) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
  }

  private focusable(): HTMLElement[] {
    return Array.from(this.panel.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]'))
      .filter(element => element.getClientRects().length > 0);
  }
}

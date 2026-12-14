import { DOCUMENT } from '@angular/common';
import { Component, DestroyRef, Directive, input, inject, signal } from '@angular/core';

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
    <button type="button" aria-haspopup="dialog" (click)="panel.showModal()">פרטים נוספים</button>
    <dialog #panel [attr.aria-label]="heading()" (click)="closeOnBackdrop($event, panel)">
      <header><strong>{{ heading() }}</strong><button type="button" (click)="panel.close()" aria-label="סגירה">×</button></header>
      <div class="content"><ng-content /></div>
    </dialog>
  `,
  styles: [`
    :host { display: block; min-inline-size: 0; }
    button { min-block-size: 44px; color: #514096; background: transparent; border: 0; font: inherit; cursor: pointer; }
    button:focus-visible { outline: 2px solid #514096; outline-offset: 2px; }
    dialog { box-sizing: border-box; inset: auto 0 0; margin: 0 auto; inline-size: 100%; max-inline-size: 100%; max-block-size: 86dvh; padding: 12px 12px max(12px, env(safe-area-inset-bottom)); border: 0; border-radius: 16px 16px 0 0; color: #252c3d; overscroll-behavior: contain; }
    dialog::backdrop { background: #20243770; }
    header { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-block-end: 8px; }
    header button { min-inline-size: 44px; font-size: 20px; }
    .content { display: grid; gap: 8px; }
  `],
})
export class AdminMobileDetailsComponent {
  readonly heading = input('פרטים נוספים');

  closeOnBackdrop(event: MouseEvent, panel: HTMLDialogElement): void {
    if (event.target !== panel) return;
    const bounds = panel.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom) panel.close();
  }
}

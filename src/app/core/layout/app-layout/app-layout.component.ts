// src/app/core/layout/app-layout/app-layout.component.ts

import { Component, ElementRef, HostListener, OnDestroy, OnInit, ViewChild, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { NavigationStart, Router, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { TranslocoPipe } from '@jsverse/transloco';
import { HmIconComponent } from '../../../shared/ui/design-system/icon.component';

import { SidebarComponent }  from '../sidebar/sidebar.component';
import { IdleWarningModalComponent } from '../idle-warning-modal/idle-warning-modal.component';
import { PaidDonationToastComponent } from '../paid-donation-toast/paid-donation-toast.component';
import { IdleTimeoutService } from '../../services/idle-timeout.service';

@Component({
  selector: 'app-layout',
  standalone: true,
  imports: [
    CommonModule,
    RouterOutlet,
    TranslocoPipe,
    HmIconComponent,
    SidebarComponent,
    IdleWarningModalComponent,
    PaidDonationToastComponent,
  ],
  templateUrl: './app-layout.component.html',
  styleUrls: ['./app-layout.component.css'],
})
export class AppLayoutComponent implements OnInit, OnDestroy {
  @ViewChild('navigationDialog', { static: true }) private dialog!: ElementRef<HTMLDialogElement>;
  protected readonly navigation = new MobileNavigationDialog();

  get navigationOpen(): boolean { return this.navigation.open; }

  private idle = inject(IdleTimeoutService);

  constructor() {
    inject(Router).events.pipe(
      filter(event => event instanceof NavigationStart),
      takeUntilDestroyed(),
    ).subscribe(() => this.closeSidebar());
  }

  ngOnInit(): void {
    this.idle.start();
  }

  ngOnDestroy(): void {
    this.navigation.close(false);
    this.idle.stop();
  }

  toggleSidebar(opener: HTMLElement): void {
    this.navigation.toggle(this.dialog.nativeElement, opener);
  }

  closeSidebar(): void { this.navigation.close(); }

  @HostListener('window:resize')
  closeDesktopDrawer(): void { this.navigation.closeOnDesktop(); }
}

/** Common lifecycle for the two mobile navigation dialogs. */
export class MobileNavigationDialog {
  private dialog?: HTMLDialogElement;
  private opener?: HTMLElement;
  private previousOverflow = '';
  private previousPriority = '';

  get open(): boolean { return this.dialog?.open === true; }

  toggle(dialog: HTMLDialogElement, opener: HTMLElement): void {
    const browser = dialog.ownerDocument.defaultView;
    if (!browser?.matchMedia('(max-width: 768px)').matches) return;
    if (this.open) {
      this.close();
      return;
    }
    // Native modality makes the rest of the document inert and focuses autofocus.
    dialog.showModal();
    const style = dialog.ownerDocument.documentElement.style;
    this.previousOverflow = style.getPropertyValue('overflow');
    this.previousPriority = style.getPropertyPriority('overflow');
    style.setProperty('overflow', 'hidden', 'important');
    this.dialog = dialog;
    this.opener = opener;
  }

  close(restoreFocus = true): void {
    const dialog = this.dialog;
    if (!dialog) return;
    this.dialog = undefined;
    dialog.close();
    dialog.ownerDocument.documentElement.style.setProperty('overflow', this.previousOverflow, this.previousPriority);
    if (restoreFocus && this.opener?.isConnected) this.opener.focus({ preventScroll: true });
    this.opener = undefined;
  }

  closeOnDesktop(): void {
    const browser = this.dialog?.ownerDocument.defaultView;
    if (browser && !browser.matchMedia('(max-width: 768px)').matches) this.close(false);
  }

  closeOnBackdrop(event: MouseEvent): void {
    const dialog = this.dialog;
    if (!dialog || event.target !== dialog) return;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) this.close();
  }
}

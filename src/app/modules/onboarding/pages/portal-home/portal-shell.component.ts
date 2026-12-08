import { PlatformFooterComponent } from '../../../../shared/ui/platform-footer.component';
import { environment } from '../../../../../environments/environment';
import { HmIconComponent } from '../../../../shared/ui/design-system/icon.component';
﻿import { Component, inject } from '@angular/core';
import { DonationCurrencyService } from '../../../campaigns/services/donation-currency.service';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

@Component({
  standalone:true,
  imports:[HmIconComponent,PlatformFooterComponent,RouterLink,RouterLinkActive,RouterOutlet],
  host: { '[class.netlify-badge-clearance]': 'showLegalLinks && isNetlifyHost && !privatePreview' },
  templateUrl:'./portal-shell.component.html',
  styleUrl:'./portal-shell.component.css',
})
export class PortalShellComponent {
  readonly showLegalLinks = environment.legalReview || Reflect.get(environment, 'publicLegal') === true;
  protected readonly isNetlifyHost = globalThis.location?.hostname.endsWith('.netlify.app') === true;
  private readonly donations = inject(DonationCurrencyService);
  mobileMenuOpen = false;

  closeMobileMenu(toggle: HTMLButtonElement): void {
    if (!this.mobileMenuOpen) return;
    this.mobileMenuOpen = false;
    toggle.focus();
  }
  constructor(private readonly router: Router) {
    if (this.showLegalLinks) this.donations.load();
  }

  get showCardcom(): boolean {
    const matches = { paths:'exact', queryParams:'ignored', fragment:'ignored', matrixParams:'ignored' } as const;
    return this.donations.donationProvider() === 'cardcom' &&
      (this.router.isActive('/', matches) || this.router.isActive('/campaigns/discover', matches));
  }

  get privatePreview() {
    return this.router.isActive('/platform/portal/preview', {
      paths:'subset', queryParams:'ignored', fragment:'ignored', matrixParams:'ignored',
    });
  }
  get draftQuery() {
    const params = this.router.parseUrl(this.router.url).queryParams;
    return this.privatePreview && params['draft'] === '1' ? {draft:1,live:params['live'] ?? null} : {};
  }
}

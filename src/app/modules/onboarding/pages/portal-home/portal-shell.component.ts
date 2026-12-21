import { RESUME_CREATION } from '../../../campaigns/pages/campaign-creation-entry/creation-flow';
import { PlatformFooterComponent } from '../../../../shared/ui/platform-footer.component';
import { AccountMenuComponent } from '../../../../shared/components/account-menu/account-menu.component';
import { AuthService } from '../../../../core/services/auth.service';
import { HmIconComponent } from '../../../../shared/ui/design-system/icon.component';
﻿import { Component, ViewChild } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

@Component({
  standalone:true,
  imports:[AccountMenuComponent,HmIconComponent,PlatformFooterComponent,RouterLink,RouterLinkActive,RouterOutlet],
  templateUrl:'./portal-shell.component.html',
  styleUrl:'./portal-shell.component.css',
})
export class PortalShellComponent {
  mobileMenuOpen = false;
  @ViewChild(AccountMenuComponent) private accountMenu?: AccountMenuComponent;

  startCampaign(event: MouseEvent): void {
    this.accountMenu?.startCampaign(event);
  }

  closeMobileMenu(toggle: HTMLButtonElement): void {
    if (!this.mobileMenuOpen) return;
    this.mobileMenuOpen = false;
    toggle.focus();
  }
  constructor(private readonly router: Router, protected readonly auth: AuthService) {}

  readonly resumeCreation = RESUME_CREATION;
  get registrationPage() {
    return this.router.isActive('/organization-registration', {
      paths:'exact', queryParams:'ignored', fragment:'ignored', matrixParams:'ignored',
    });
  }

  get creationPage() {
    return this.router.isActive('/campaigns', {
      paths:'exact', queryParams:'ignored', fragment:'ignored', matrixParams:'ignored',
    });
  }

  get donorPage() {
    return this.router.isActive('/my-donations', {
      paths:'exact', queryParams:'ignored', fragment:'ignored', matrixParams:'ignored',
    });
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

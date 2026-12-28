import { DOCUMENT } from '@angular/common';
import { Component, ElementRef, inject, OnDestroy, OnInit, ViewChild, signal } from '@angular/core';
import {
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  Router,
  RouterOutlet,
  RoutesRecognized,
} from '@angular/router';
import { PlatformFooterComponent } from './shared/ui/platform-footer.component';
import { Subscription } from 'rxjs';
import { PortalSettingsService } from './modules/onboarding/pages/portal-home/portal-settings.service';
import { AppLoaderComponent } from './core/ui/app-loader/app-loader.component';
import { AppLoaderService } from './core/services/app-loader.service';
import { TopbarComponent } from './core/layout/topbar/topbar.component';
import { ImpersonationBannerComponent } from './core/layout/impersonation-banner/impersonation-banner.component';
import { CampaignLoadingComponent, CampaignPendingComponent } from './core/ui/campaign-loading.component';
import { ToastContainerComponent } from './core/ui/toast-container.component';

// Routes that hide the loader themselves after async data loading
const SELF_HIDING_PREFIXES = ['/campaigns', '/dashboard'];

// Campaign Workspace persistent-shell fix (2026-09-23) -- these are exactly
// the child segments nested under the shared campaigns/:id shell route in
// app.routes.ts (CampaignWorkspaceShellComponent). Moving between two of
// them for the SAME campaign id never leaves that shell -- the sidebar
// stays mounted -- so the full-screen loader would only be a false
// "reloading the whole app" signal. Keep this list in sync with the
// shell's children.
const WORKSPACE_SHELL_SEGMENTS = [
  'dashboard', 'rewards', 'ambassadors', 'sponsors', 'registration',
  'registrations', 'donation', 'settings', 'visibility', 'donations',
  'donors', 'reports', 'updates',
];

function workspaceKey(url: string): string | null {
  const match = url.split(/[?#]/, 1)[0].match(/^\/campaigns\/([^/]+)\/([^/]+)/);
  if (!match) return null;
  const [, id, segment] = match;
  return WORKSPACE_SHELL_SEGMENTS.includes(segment) ? id : null;
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, PlatformFooterComponent, AppLoaderComponent, TopbarComponent, ImpersonationBannerComponent, ToastContainerComponent, CampaignLoadingComponent, CampaignPendingComponent],
  host: { '[style.--route-footer-height]': 'rootOwnsFooter() && !loadingCampaignRoute() ? footerHeight() + "px" : null' },
  templateUrl: './app.component.html',
  styleUrl: './app.component.css',
})
export class AppComponent implements OnInit, OnDestroy {
  private readonly loader = inject(AppLoaderService);
  private readonly router = inject(Router);
  private readonly portalSettings = inject(PortalSettingsService);
  private sub?: Subscription;
  readonly rootOwnsFooter = signal(false);
  readonly portalRoute = signal(false);
  readonly campaignFooter = signal(false);
  protected readonly footerHeight = signal(0);
  readonly loadingCampaignRoute = signal(inject(DOCUMENT).querySelector('app-root')?.hasAttribute('data-campaign-opening') === true);
  readonly campaignNavigationFailed = signal(false);
  readonly sharedHeader = signal(false);
  readonly studioWorkspace = signal(false);
  readonly campaignWorkspace = signal(false);
  @ViewChild(RouterOutlet) private outlet?: RouterOutlet;
  private headerElement?: HTMLElement;
  private headerObserver?: ResizeObserver;
  private footerObserver?: ResizeObserver;

  @ViewChild('routeFooter', { read: ElementRef })
  set routeFooter(ref: ElementRef<HTMLElement> | undefined) {
    this.footerObserver?.disconnect();
    if (ref) {
      this.footerObserver = new ResizeObserver(([entry]) => this.footerHeight.set(entry.contentRect.height));
      this.footerObserver.observe(ref.nativeElement);
    }
  }

  @ViewChild('fixedHeader') set fixedHeader(ref: ElementRef<HTMLElement> | undefined) {
    this.headerObserver?.disconnect();
    this.headerElement = ref?.nativeElement;
    if (this.headerElement) {
      this.measureHeader();
      this.headerObserver = new ResizeObserver(this.measureHeader);
      this.headerObserver.observe(this.headerElement);
    }
  }
  private readonly measureHeader = (): void => {
    if (this.headerElement) document.documentElement.style.setProperty('--header-height', `${this.headerElement.offsetHeight}px`);
  };

  get navigationOpen(): boolean {
    return !!this.outlet?.isActivated
      && (this.outlet.component as { navigationOpen?: boolean }).navigationOpen === true;
  }

  toggleSidebar(opener: HTMLElement): void {
    if (this.outlet?.isActivated) {
      (this.outlet.component as { toggleSidebar?: (opener: HTMLElement) => void }).toggleSidebar?.(opener);
    }
  }

  private syncHeader(): void {
    const pending = [this.router.routerState.snapshot.root];
    let shared = false, studio = false, portal = false, campaign = false;
    while (pending.length) {
      const route = pending.pop()!;
      portal ||= route.data['portalFooter'] === true;
      campaign ||= route.data['publicCampaign'] === true || route.data['campaignFooter'] === true;
      shared ||= route.data['sharedHeader'] === true;
      studio ||= route.data['studioWorkspace'] === true;
      pending.push(...route.children);
    }
    this.portalRoute.set(portal);
    this.rootOwnsFooter.set(!campaign && !portal);
    this.campaignFooter.set(campaign);
    this.sharedHeader.set(shared);
    this.campaignWorkspace.set(workspaceKey(this.router.url) !== null);
    this.studioWorkspace.set(studio);
    this.measureHeader();
  }

  ngOnInit(): void {
    this.portalSettings.publicSettings().subscribe({error: () => undefined});
    this.sub = this.router.events.subscribe(event => {
      if (event instanceof RoutesRecognized) {
        this.campaignNavigationFailed.set(false);
        let route = event.state.root;
        while (route.firstChild) route = route.firstChild;
        if (route.data['publicCampaign'] === true) {
          this.loader.forceHide();
          if (!this.outlet?.isActivated || this.outlet.activatedRoute.routeConfig !== route.routeConfig) {
            this.loadingCampaignRoute.set(true);
          }
          return;
        }
        const active = this.outlet?.isActivated
          ? this.outlet.component as { keepsPublicCampaignMounted?: (url: string) => boolean }
          : undefined;
        if (active?.keepsPublicCampaignMounted?.(event.url)) return;
        const fromKey = workspaceKey(this.router.url);
        const toKey = workspaceKey(event.url);
        if (fromKey && toKey && fromKey === toKey) {
          // Internal Workspace navigation -- shell stays mounted, no
          // full-screen "טוען..." for what's really just a content swap.
          return;
        }
        this.loader.show('טוען...');
      } else if (event instanceof NavigationEnd) {
        this.loadingCampaignRoute.set(false);
        this.syncHeader();
        const url = event.url;
        const selfHiding = SELF_HIDING_PREFIXES.some(p => url.startsWith(p));
        const creationEntry = this.portalRoute() && /^\/campaigns(?:[?#;]|$)/.test(event.urlAfterRedirects);
        // The MVP editor displays its own loading/error state once navigation completes.
        const mvpCreate = /^\/campaigns\/create\/?(?:[?#;]|$)/.test(event.urlAfterRedirects);
        if (!selfHiding || creationEntry || mvpCreate) {
          this.loader.hide();
        }
      } else if (event instanceof NavigationCancel) {
        this.loadingCampaignRoute.set(false);
        // hide() (not forceHide) so a follow-up redirect's show() can cancel it
        this.loader.hide();
      } else if (event instanceof NavigationError) {
        if (this.loadingCampaignRoute()) {
          this.campaignNavigationFailed.set(true);
          this.rootOwnsFooter.set(true);
        }
        this.loadingCampaignRoute.set(false);
        this.loader.forceHide();
      }
    });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
    this.headerObserver?.disconnect();
    this.footerObserver?.disconnect();
  }
}

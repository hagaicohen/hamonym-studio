import { HistoricalCatalogCache } from '../../../platform/pages/platform-campaigns-page/historical-catalog-cache.service';
import { Component, inject } from '@angular/core';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map, startWith } from 'rxjs';
import { PortalContentService } from './portal-content.service';
import { PortalHomeSettingsComponent } from './portal-home-settings.component';

@Component({
  host: { 'class': 'admin-mobile-optin' },
  styleUrls: ['../../../platform/styles/admin-mobile.css'],
  standalone: true,
  imports: [PortalHomeSettingsComponent, RouterOutlet],
  styles: [`:host{display:block;min-inline-size:0}main{box-sizing:border-box;min-inline-size:0;padding:16px}@media(max-width:720px){main{padding:12px}}`],
  template: `
    <main dir="rtl">
      <app-portal-home-settings [catalogue]="catalogue()" />
      <router-outlet />
    </main>
  `,
})
export class PortalAdminPageComponent {
  constructor() { inject(HistoricalCatalogCache).warmSelected(); }

  private readonly content = inject(PortalContentService);

  allowContentNavigation(url:string) {
    const target = this.router.parseUrl(url);
    const path = target.root.children['primary']?.segments.map(segment=>segment.path).join('/');
    if (path === 'platform/portal' && target.queryParams['tab'] === 'content') return true;
    if (this.content.preventEditorExit()) return false;
    return !this.content.editorDirty() || window.confirm('יש שינויים שלא נשמרו בפרסום. לצאת בלי לשמור?');
  }

  private readonly router = inject(Router);
  readonly catalogue = toSignal(this.router.events.pipe(
    filter(event => event instanceof NavigationEnd),
    startWith(null),
    map(() => /^\/platform\/portal\/(historical-campaigns|template-sample|metadata-review|attributes)(?:[?#]|$)/.test(this.router.url)),
  ), { initialValue: false });
}

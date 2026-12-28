import { inject } from '@angular/core';
import { ActivatedRouteSnapshot, CanActivateFn, Router } from '@angular/router';
import { map, catchError, of } from 'rxjs';
import { CurrentContextService } from '../services/current-context.service';
import { CampaignApiService } from '../../modules/campaigns/services/campaign-api.service';
import { creationIntent } from '../../modules/campaigns/pages/campaign-creation-entry/creation-flow';
import { canEditGadi } from '../../modules/campaigns/mvp-studio/gadi-identity';
import { PUBLISH_STEP } from '../../modules/campaigns/campaign-editor-route';

export const campaignEditorGuard: CanActivateFn = (route: ActivatedRouteSnapshot, state) => {
  const context     = inject(CurrentContextService);
  const router      = inject(Router);
  const campaignApi = inject(CampaignApiService);

  const token = localStorage.getItem('token');
  if (!token) return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });

  const campaignId = route.paramMap.get('id');

  // Editing an EXISTING campaign — verify ownership LIVE, against this
  // specific campaign, the same way canEdit itself is decided on the
  // owner-preview banner (getCampaignById's own user_entities join,
  // 2026-09-29). NOT based on CurrentContextService.roles()'s
  // entity-manager list (what the previous fix, c3cb132, still checked) —
  // that list is deliberately filtered by getMyEntities' own `NOT EXISTS
  // (... er.role = 'partner')` clause, for topbar-switcher purposes only.
  // A campaign belonging to an entity that ALSO holds a Partner role is
  // still fully editable by its manager, but that entity never appears as
  // 'entity-manager' there — so c3cb132's reordering alone still silently
  // failed for exactly that case (found via manual retest after c3cb132).
  // A live, per-campaign check can't be fooled by which entity/role
  // happens to be active in the topbar, and needs no exclusion list at all.
  if (campaignId) {
    return campaignApi.getById(campaignId).pipe(
      map(data => {
        if (data?.id === campaignId) {
          // Preserve explicit Studio and publication deep links after the existing ownership check.
          const path = route.routeConfig?.path;
          const ordinary = !route.queryParamMap.keys.some(key =>
            ['returnStep', 'returnRewardId', 'returnCampaignId', 'publish', 'action'].includes(key));
          if (path === 'campaigns/:id/edit' && ordinary && canEditGadi(data)) {
            return router.createUrlTree(['/mvp-studio', campaignId], {queryParams:route.queryParams, fragment:route.fragment ?? undefined});
          }
          const publishing = route.queryParamMap.get('returnStep') === String(PUBLISH_STEP) || route.queryParamMap.has('publish');
          if (path === 'campaigns/:id/edit' && publishing && data.status === 'draft' && canEditGadi(data)) {
            return router.createUrlTree(['/mvp-studio', campaignId], {queryParams:{publish:1}});
          }
          if (path === 'mvp-studio/:id' && !canEditGadi(data)) {
            return router.createUrlTree(['/campaigns', campaignId, 'edit'], {queryParams:route.queryParams});
          }
          return true;
        }
        // Not the owning entity's manager — an ambassador reaching their
        // own campaign's edit link lands on ambassador-studio instead;
        // anyone else is bounced to the campaign list. Unchanged from
        // before, just now gated on the live check failing.
        const active = context.active();
        if (active?.role === 'ambassador') {
          const ambassadorCampaignIds = new Set(
            context.roles().find(g => g.role === 'ambassador')?.contexts.map(c => c.id) ?? []
          );
          if (ambassadorCampaignIds.has(campaignId)) {
            return router.createUrlTree(['/campaigns', campaignId, 'ambassador-studio']);
          }
        }
        return router.createUrlTree(['/campaigns']);
      }),
      catchError(() => of(router.createUrlTree(['/campaigns']))),
    );
  }

  // Creating a brand-new campaign — no campaign row to verify ownership of
  // yet, so this stays the existing, unrelated check: some real
  // entity-manager role to attach it to. Unchanged from before.
  const hasEntityManager = context.roles().some(g => g.role === 'entity-manager');
  if (!hasEntityManager) return router.createUrlTree(['/campaigns']);
  if (route.routeConfig?.path === 'campaigns/create') {
    const active = context.active();
    const params = route.queryParamMap;
    const special = ['kind', 'campaignKind', 'type'].some(key =>
      params.getAll(key).some(value => value !== 'donation'));
    if (active?.role !== 'entity-manager' || !active.context?.id) {
      return router.parseUrl(creationIntent(special));
    }
    if (special) {
      return router.createUrlTree(['/campaigns/create/simple-studio'], {queryParams:route.queryParams});
    }
  }
  return true;
};

import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { adminReturnUrl } from './super-admin.guard';

export function hasSavedContext(): boolean {
  return !!(localStorage.getItem('currentContext_v1') ||
    localStorage.getItem('currentEntity') ||
    localStorage.getItem('adminMode') === 'true');
}

export const contextGuard: CanActivateFn = (_route, state) => {
  const router = inject(Router);

  const token = localStorage.getItem('token');
  const adminTarget = adminReturnUrl(state.url);
  if (adminTarget && (!token || localStorage.getItem('adminMode') !== 'true')) {
    return router.createUrlTree(['/admin'], { queryParams: { returnUrl: adminTarget } });
  }
  if (!token) {
    return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
  }

  // User is authenticated but has no active context yet.
  // A pure super admin with no entities, entering via /admin (adminMode), still belongs in the shell.
  if (!hasSavedContext()) {
    return router.createUrlTree(['/welcome']);
  }

  return true;
};

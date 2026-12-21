import type { Router } from '@angular/router';
import { firstValueFrom, from, timeout } from 'rxjs';

// This marker lives only on the current navigation. It never grants access to a protected route.
export const WELCOME_AFTER_ACCOUNT_CHECK = Symbol('welcome after account check');

export function authReturnUrl(value: string | null): string | null {
  if (!value?.startsWith('/') || value.startsWith('//') || value.includes('\\')) return null;
  const path = value.split(/[?#;]/, 1)[0].replace(/\/+$/, '');
  return !path || path === '/login' || path === '/register' ? null : value;
}

export function loginDestination(returnUrl: string | null, hasOrganization: boolean,
                                 isAmbassador: boolean, hasDraft: boolean): string {
  return authReturnUrl(returnUrl) ?? (hasOrganization ? '/dashboard'
    : isAmbassador ? '/campaigns'
    : hasDraft ? '/organization-registration'
    : '/welcome');
}

export async function navigateAfterAuth(router: Router, target: string, fromAccountCheck = false): Promise<boolean> {
  try {
    const navigation = !fromAccountCheck ? router.navigateByUrl(target)
      : target === '/welcome' ? router.navigate([target], { info: WELCOME_AFTER_ACCOUNT_CHECK })
      : router.navigate([target]);
    // Bound the wait for guards and lazy chunks. A retry uses the same Router and target.
    const moved = await firstValueFrom(from(navigation).pipe(timeout(30000)));
    return moved && !/^\/(login|register)(?:[/?#;]|$)/.test(router.url);
  } catch {
    return false;
  }
}

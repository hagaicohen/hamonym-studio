import type { Router } from '@angular/router';
import { authReturnUrl, loginDestination, navigateAfterAuth, WELCOME_AFTER_ACCOUNT_CHECK } from './auth-navigation';

describe('BUG-004 authentication destinations', () => {
  it('keeps the original account priorities for general login', () => {
    expect(loginDestination(null, false, false, false)).toBe('/welcome');
    expect(loginDestination(null, true, true, true)).toBe('/dashboard');
    expect(loginDestination(null, false, true, true)).toBe('/campaigns');
    expect(loginDestination(null, false, false, true)).toBe('/organization-registration');
  });

  for (const path of ['/campaigns/mida-right?join=ambassador', '/campaigns/JERUSALEM?amount=50#donate',
    '/my-donations?verifyEmail=1', '/accept-invite?token=example', '/campaigns/discover?mode=ambassador']) {
    it(`preserves ${path} for registration, new accounts and existing members`, () => {
      expect(authReturnUrl(path)).toBe(path);
      expect(loginDestination(path, false, false, false)).toBe(path);
      expect(loginDestination(path, true, true, false)).toBe(path);
    });
  }

  it('does not return to a login loop or an external destination', () => {
    for (const path of ['/', '/login', '/login?returnUrl=/login', '/register/', '//example.org', 'https://example.org']) {
      expect(loginDestination(path, false, false, false)).toBe('/welcome');
    }
  });

  it('marks only the already checked default welcome navigation', async () => {
    const navigate = jasmine.createSpy().and.resolveTo(true);
    const navigateByUrl = jasmine.createSpy().and.resolveTo(true);
    const router = { navigate, navigateByUrl, url: '/welcome' } as unknown as Router;
    expect(await navigateAfterAuth(router, '/welcome', true)).toBeTrue();
    expect(navigate).toHaveBeenCalledOnceWith(['/welcome'], { info: WELCOME_AFTER_ACCOUNT_CHECK });
    expect(await navigateAfterAuth(router, '/welcome')).toBeTrue();
    expect(navigateByUrl).toHaveBeenCalledOnceWith('/welcome');
  });

  it('reports cancellation, rejection and redirect back to login', async () => {
    const navigateByUrl = jasmine.createSpy();
    const router = { navigateByUrl, url: '/login' } as unknown as Router;
    navigateByUrl.and.resolveTo(false);
    expect(await navigateAfterAuth(router, '/welcome')).toBeFalse();
    navigateByUrl.and.rejectWith(new Error('route unavailable'));
    expect(await navigateAfterAuth(router, '/welcome')).toBeFalse();
    navigateByUrl.and.resolveTo(true);
    expect(await navigateAfterAuth(router, '/welcome')).toBeFalse();
  });

  it('stops waiting for a stalled route without starting another navigation', async () => {
    jasmine.clock().install();
    try {
      const navigateByUrl = jasmine.createSpy().and.returnValue(new Promise<boolean>(() => {}));
      const pending = navigateAfterAuth({ navigateByUrl } as unknown as Router, '/welcome');
      jasmine.clock().tick(30001);
      expect(await pending).toBeFalse();
      expect(navigateByUrl).toHaveBeenCalledTimes(1);
    } finally {
      jasmine.clock().uninstall();
    }
  });
});

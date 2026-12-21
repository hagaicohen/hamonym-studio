import { DOCUMENT } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injector, runInInjectionContext } from '@angular/core';
import { Router } from '@angular/router';
import { Subject } from 'rxjs';
import { AuthService } from './auth.service';

describe('BUG-005 shared account session', () => {
  const user = { id: 1, full_name: 'Test', email: 'test@example.invalid', picture: 'https://example.invalid/profile' };
  let storage: Record<string, string>;
  let requests: Subject<{ picture: string | null }>[];

  beforeEach(() => {
    requests = [];
    storage = { token: 'first', user: JSON.stringify(user) };
    spyOn(localStorage, 'getItem').and.callFake(key => storage[key] ?? null);
    spyOn(localStorage, 'setItem').and.callFake((key, value) => { storage[key] = value; });
    spyOn(localStorage, 'removeItem').and.callFake(key => { delete storage[key]; });
  });

  function restore(): AuthService {
    const injector = Injector.create({ providers: [{ provide: DOCUMENT, useValue: {} }] });
    const http = {
      get(url: string, options: {headers: HttpHeaders}) {
        expect(url.endsWith('/auth/me/picture')).toBeTrue();
        expect(options.headers.get('Authorization')).toBe('Bearer ' + storage['token']);
        const response = new Subject<{ picture: string | null }>();
        requests.push(response);
        return response;
      },
    };
    return runInInjectionContext(injector, () => new AuthService(http as unknown as HttpClient, {} as Router));
  }

  it('ignores a stale profile when a guest has no token', () => {
    delete storage['token'];
    expect(restore().currentUser()).toBeNull();
    expect(requests.length).toBe(0);
  });

  it('validates even with a cached picture and coalesces concurrent checks', () => {
    const auth = restore();
    auth.validateSession();
    expect(requests.length).toBe(1);
    requests[0].next({ picture: user.picture });
    requests[0].complete();
    expect(auth.currentUser()).toEqual(user);
    expect(auth.getToken()).toBe('first');
    auth.validateSession();
    expect(requests.length).toBe(2);
    requests[1].complete();
  });

  for (const status of [0, 403, 503]) {
    it(`keeps the session on HTTP ${status}`, () => {
      const auth = restore();
      requests[0].error({ status });
      expect(auth.currentUser()).toEqual(user);
      expect(auth.getToken()).toBe('first');
    });
  }

  it('clears the rejected session and its displayed identity together', () => {
    const auth = restore();
    requests[0].error({ status: 401 });
    expect(auth.getToken()).toBeNull();
    expect(auth.currentUser()).toBeNull();
    expect(storage['user']).toBeUndefined();
  });

  it('ignores a delayed 401 after sign-in to another account', () => {
    const auth = restore();
    auth.setSession('second', { ...user, id: 2 });
    requests[0].error({ status: 401 });
    expect(auth.getToken()).toBe('second');
    expect(auth.currentUser()?.id).toBe(2);
  });

  it('ignores a delayed profile update when a verification renewed the token', () => {
    const auth = restore();
    auth.saveToken('renewed');
    requests[0].next({ picture: 'https://example.invalid/outdated' });
    requests[0].complete();
    expect(auth.currentUser()?.picture).toBe(user.picture);
    expect(auth.getToken()).toBe('renewed');
  });
});

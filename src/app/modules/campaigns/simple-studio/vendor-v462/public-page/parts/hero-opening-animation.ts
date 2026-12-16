import { signal } from '@angular/core';
import { FUNDRAISING_DURATION, FundraisingFrameLoop } from '../../../../shared/components/fundraising-animation';

const OPENING_DURATION = 1500;

export function publicHeroSessionKey(location: Location): string | null {
  const path = /^\/campaigns\/([^/]+)(?:\/view)?\/?$/i.exec(location.pathname);
  if (!path || new URLSearchParams(location.search).has('a')) return null;
  try {
    return 'hamonym:hero-opening:' + decodeURIComponent(path[1]).toLowerCase();
  } catch {
    return null;
  }
}

/** One entrance per public campaign. Reuses the shared fundraising frame loop and easing. */
export class HeroOpeningAnimation {
  readonly amount = signal<number | null>(null);
  private loop?: FundraisingFrameLoop;
  private readonly seen = new Set<string>();
  private active?: { key: string; target: number };

  start(win: Window, key: string, raised: number, atTop: boolean): void {
    if (this.seen.has(key)) {
      if (this.active?.key !== key || this.active.target !== raised) this.finish();
      return;
    }
    this.finish();
    this.seen.add(key);
    try {
      if (win.sessionStorage.getItem(key)) return;
      win.sessionStorage.setItem(key, '1');
    } catch {
      // Session storage may be unavailable. The instance guard still prevents replays.
    }
    if (!atTop || raised <= 0 || win.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    this.active = { key, target: raised };
    const startedAt = win.performance.now();
    const rate = FUNDRAISING_DURATION / OPENING_DURATION;
    this.loop = new FundraisingFrameLoop(
      draw => win.requestAnimationFrame(at => draw(startedAt + (at - startedAt) * rate)),
      id => win.cancelAnimationFrame(id),
    );
    this.amount.set(0);
    this.loop.play({ from: 0, to: raised, startedAt }, startedAt, value => {
      if (value === raised) this.finish();
      else this.amount.set(value);
    });
  }

  finish(): void {
    this.loop?.stop();
    this.loop = undefined;
    this.active = undefined;
    this.amount.set(null);
  }
}

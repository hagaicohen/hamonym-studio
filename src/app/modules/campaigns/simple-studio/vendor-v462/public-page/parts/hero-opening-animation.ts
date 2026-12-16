import { signal } from '@angular/core';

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

/** One entrance per public campaign. The frame and watchdog share one deadline. */
export class HeroOpeningAnimation {
  readonly amount = signal<number | null>(null);
  private settle?: (showFinal: boolean) => void;
  private activeKey?: string;
  private target?: number;
  private readonly seen = new Set<string>();

  constructor(private readonly render: () => void) {}

  start(win: Window, key: string, raised: number, atTop: boolean): void {
    if (this.activeKey === key) {
      if (raised !== this.target) this.finish();
      return;
    }
    this.finish();
    if (this.seen.has(key)) return;
    try {
      if (win.sessionStorage.getItem(key)) return;
    } catch { /* Instance guard remains available. */ }
    this.seen.add(key);
    const record = () => {
      try { win.sessionStorage.setItem(key, '1'); } catch { /* Storage is optional. */ }
    };
    if (!atTop || raised <= 0 || win.document.hidden || win.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      record();
      return;
    }
    const started = win.performance.now();
    let frame = 0;
    let watchdog = 0;
    const hidden = () => { if (win.document.hidden) this.finish(); };
    this.activeKey = key;
    this.target = raised;
    this.amount.set(0);
    const settle = (showFinal: boolean) => {
      win.cancelAnimationFrame(frame);
      win.clearTimeout(watchdog);
      win.document.removeEventListener('visibilitychange', hidden);
      this.activeKey = undefined;
      this.target = undefined;
      this.amount.set(null);
      if (showFinal) {
        this.render();
        record();
      }
    };
    this.settle = settle;
    const draw = (now: number) => {
      if (this.settle !== settle) return;
      const fraction = Math.min(1, Math.max(0, (now - started) / OPENING_DURATION));
      if (fraction >= 1) {
        this.finish();
        return;
      }
      this.amount.set(raised * (1 - (1 - fraction) ** 2));
      this.render();
      if (this.settle === settle) frame = win.requestAnimationFrame(draw);
    };
    win.document.addEventListener('visibilitychange', hidden);
    watchdog = win.setTimeout(() => this.finish(), OPENING_DURATION + 80);
    frame = win.requestAnimationFrame(draw);
  }

  finish(): void {
    const settle = this.settle;
    this.settle = undefined;
    settle?.(true);
  }

  destroy(): void {
    const settle = this.settle;
    this.settle = undefined;
    settle?.(false);
  }
}

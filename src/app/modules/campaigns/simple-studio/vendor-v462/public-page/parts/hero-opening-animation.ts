import { signal } from '@angular/core';

const seenByDocument = new WeakMap<Document, Set<string>>();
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

  constructor(private readonly render: () => void) {}

  start(win: Window, key: string, raised: number, atTop: boolean): void {
    if (this.activeKey === key) {
      if (raised !== this.target) this.finish();
      return;
    }
    this.finish();
    if (!Number.isFinite(raised) || raised <= 0) return;
    const seen = seenByDocument.get(win.document) ?? new Set<string>();
    if (seen.has(key)) return;
    seen.add(key);
    seenByDocument.set(win.document, seen);
    if (!atTop || win.document.hidden || win.matchMedia('(prefers-reduced-motion: reduce)').matches) {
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

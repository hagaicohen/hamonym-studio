import { Injectable, signal } from '@angular/core';

export interface FundraisingTransition {
  from: number;
  to: number;
  startedAt: number;
  duration?: number;
}

export const FUNDRAISING_DURATION = 1700;

export function fundraisingFrame(transition: FundraisingTransition, now: number): number {
  const elapsed = now - transition.startedAt;
  if (elapsed >= (transition.duration ?? FUNDRAISING_DURATION) || transition.from === transition.to) return transition.to;
  if (elapsed <= 0) return transition.from;
  const t = elapsed / (transition.duration ?? FUNDRAISING_DURATION);
  return transition.from + (transition.to - transition.from) * (1 - (1 - t) ** 3);
}

/** Owns one RAF chain; a cancelled callback can never publish or reschedule. */
export class FundraisingFrameLoop {
  private frame?: number;
  private transition?: FundraisingTransition;
  private revision = 0;

  constructor(
    private readonly request: (draw: (at: number) => void) => number,
    private readonly cancel: (id: number) => void,
  ) {}

  play(transition: FundraisingTransition, now: number, render: (amount: number) => void): void {
    if (transition === this.transition && this.frame !== undefined) return;
    this.stop();
    this.transition = transition;
    if (transition.from === transition.to || now - transition.startedAt >= (transition.duration ?? FUNDRAISING_DURATION)) {
      render(transition.to);
      return;
    }

    const revision = this.revision;
    const draw = (at: number) => {
      if (revision !== this.revision) return;
      this.frame = undefined;
      const finished = at - transition.startedAt >= (transition.duration ?? FUNDRAISING_DURATION);
      render(finished ? transition.to : fundraisingFrame(transition, at));
      if (!finished && revision === this.revision) this.frame = this.request(draw);
    };
    this.frame = this.request(draw);
  }

  stop(): void {
    this.revision++;
    if (this.frame !== undefined) this.cancel(this.frame);
    this.frame = undefined;
    this.transition = undefined;
  }
}

/** One session per campaign renderer, shared by replacement views of the same meter. */
@Injectable()
export class FundraisingAnimationSession {
  readonly previewReplay = signal(0);
  private readonly transitions = new Map<string, FundraisingTransition>();

  get(key: string): FundraisingTransition | undefined { return this.transitions.get(key); }

  retarget(key: string, to: number, now: number, displayed?: number, duration?:number): FundraisingTransition {
    const previous = this.get(key);
    if (previous?.to === to) return previous;
    const from = displayed ?? (previous ? fundraisingFrame(previous, now) : 0);
    const next = { from, to, startedAt: now, ...(duration ? {duration} : {}) };
    this.transitions.set(key, next);
    return next;
  }

  settle(key: string, value: number, now: number): FundraisingTransition {
    const transition = { from: value, to: value, startedAt: now };
    this.transitions.set(key, transition);
    return transition;
  }

  reset(key: string): void { this.transitions.delete(key); }
}

export function fundraisingStyle(stats: Record<string, unknown>, device: string): 'animated' | 'classic' {
  const appearance = stats[device + 'Appearance'];
  return appearance === 'animated' || (appearance === 'meter' && stats[device + 'Animate'] !== false)
    ? 'animated' : 'classic';
}

export function fundraisingProgress(raised: number, goal: number): { percent: number; fill: number } {
  const percent = Number.isFinite(raised) && Number.isFinite(goal) && goal > 0 ? raised / goal * 100 : 0;
  return { percent, fill: Math.max(0, Math.min(100, percent)) };
}

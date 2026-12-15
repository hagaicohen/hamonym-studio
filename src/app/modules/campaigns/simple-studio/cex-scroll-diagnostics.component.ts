import { AfterViewInit, ChangeDetectionStrategy, Component, InjectionToken, Input, OnDestroy, signal } from '@angular/core';

export interface CexRendererSample {
  received: string;
  eligible: boolean;
  root: string;
  scrollTop: number;
  relativeOffset: number;
  progress: number | null;
  frames: number;
}

export const CEX_SCROLL_DIAGNOSTICS = new InjectionToken<(sample: Partial<CexRendererSample>) => void>('CEX_SCROLL_DIAGNOSTICS');

export function cexScrollLabel(target: EventTarget | null): string {
  if (target instanceof Window || target instanceof Document) return 'document';
  if (!(target instanceof HTMLElement)) return '—';
  if (target === target.ownerDocument.scrollingElement) return 'document';
  if (target.id === 'preview') return '#preview';
  if (target.classList.contains('canvas')) return '.canvas';
  return target.tagName.toLowerCase();
}

@Component({
  selector: 'app-cex-scroll-diagnostics',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<aside class="cex-trace" aria-label="CEX scroll diagnostics" dir="ltr">
    <strong>CEX R5 · JERUSALEM</strong>
    <pre>{{ snapshot() }}</pre>
    @if (checkpoints()) { <pre>{{ checkpoints() }}</pre> }
  </aside>`,
  styles: [`
    .cex-trace {
      position: fixed;
      inset-inline-start: 8px;
      inset-block-end: max(8px, env(safe-area-inset-bottom));
      z-index: 1201;
      max-inline-size: calc(100vw - 16px);
      padding: 6px 8px;
      border-radius: 6px;
      background: #172221;
      color: #fff;
      font: 11px/1.25 system-ui;
      pointer-events: none;
    }
    pre { margin: 4px 0 0; white-space: pre-wrap; font: inherit; font-variant-numeric: tabular-nums; }
  `],
})
export class CexScrollDiagnosticsComponent implements AfterViewInit, OnDestroy {
  @Input({ required: true }) preview!: HTMLElement;
  @Input({ required: true }) stored!: string;
  @Input({ required: true }) renderer!: () => Partial<CexRendererSample>;
  readonly snapshot = signal('');
  readonly checkpoints = signal('');
  private firstPinnedOffset: number | null = null;
  private topSample = '';
  private pinnedSample = '';
  private frame: number | null = null;
  private active: EventTarget | null = null;
  private readonly onScroll = (event: Event) => { this.active = event.target; this.schedule(); };
  private readonly schedule = () => {
    if (this.frame !== null) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = requestAnimationFrame(() => {
        this.frame = null;
        this.measure();
      });
    });
  };

  ngAfterViewInit(): void {
    window.addEventListener('scroll', this.onScroll, { capture: true, passive: true });
    window.addEventListener('resize', this.schedule, { passive: true });
    this.schedule();
  }

  ngOnDestroy(): void {
    window.removeEventListener('scroll', this.onScroll, true);
    window.removeEventListener('resize', this.schedule);
    if (this.frame !== null) cancelAnimationFrame(this.frame);
  }

  private measure(): void {
    const page = this.preview;
    const doc = page.ownerDocument;
    const header = page.querySelector<HTMLElement>(':scope > [data-part="header"]');
    const anchor = page.querySelector<HTMLElement>(':scope > .cex-anchor');
    const panel = anchor?.querySelector<HTMLElement>('.cex-panel') ?? page.querySelector<HTMLElement>('.cex-opening, [data-part="hero"]');
    const image = anchor?.querySelector<HTMLElement>('.cex-panel-media .hero, .cex-panel-poster') ?? page.querySelector<HTMLElement>('[data-part="hero"] > .hero');
    const active = this.active instanceof HTMLElement ? this.active : doc.scrollingElement;
    const viewportTop = active && active !== doc.scrollingElement ? active.getBoundingClientRect().top + active.clientTop : 0;
    const headerCss = header && getComputedStyle(header);
    const headerTop = header?.getBoundingClientRect().top;
    const stickyRoot = this.stickyAncestor(header);
    const stickyTop = stickyRoot && stickyRoot !== doc.scrollingElement ? stickyRoot.getBoundingClientRect().top + stickyRoot.clientTop : 0;
    const stickyInset = headerCss ? Number.parseFloat(headerCss.top) : NaN;
    const pinned = headerCss?.position === 'sticky' && headerTop !== undefined && Number.isFinite(stickyInset)
      && Math.abs(headerTop - stickyTop - stickyInset) <= 1;
    const renderer = this.renderer();
    const imageRect = image?.getBoundingClientRect();
    const cssProgress = anchor ? getComputedStyle(anchor).getPropertyValue('--cex-progress').trim() || '—' : '—';
    const px = (value?: number | null) => value == null ? '—' : Math.round(value);
    const pageTop = page.getBoundingClientRect().top;
    const blockers = [];
    for (let node = page.parentElement; node && node !== doc.documentElement; node = node.parentElement) {
      const css = getComputedStyle(node);
      if (css.overflowY !== 'visible' || css.transform !== 'none' || css.contain !== 'none') {
        blockers.push(cexScrollLabel(node) + ':' + css.overflowY + (css.transform !== 'none' ? '/transform' : '') + (css.contain !== 'none' ? '/contain' : ''));
      }
    }
    const offset = active?.scrollTop ?? 0;
    const sample = 'scroll ' + px(offset) + ' | top ' + px(pageTop) + ' | header ' + px(headerTop)
      + ' | p ' + (renderer.progress?.toFixed(3) ?? cssProgress)
      + ' | HERO ' + px(panel?.getBoundingClientRect().height)
      + ' | image ' + px(imageRect?.width) + 'x' + px(imageRect?.height);
    if (offset <= 1) {
      this.topSample = 'Top · ' + sample;
      this.firstPinnedOffset = null;
      this.pinnedSample = '';
    } else if (pinned && this.firstPinnedOffset === null) {
      this.firstPinnedOffset = offset;
      this.pinnedSample = 'Pinned · ' + sample;
    }
    const further = this.firstPinnedOffset !== null && offset >= this.firstPinnedOffset + 80;
    this.checkpoints.set([this.topSample, this.pinnedSample, further ? 'After · ' + sample : ''].filter(Boolean).join('\n'));
    this.snapshot.set([
      'compactOnScroll ' + this.stored + ' → ' + (renderer.received ?? '—') + ' | eligible ' + (renderer.eligible ?? '—') + ' | anchor ' + !!anchor,
      'scroll ' + cexScrollLabel(this.active) + ':' + px(active?.scrollTop) + ' | document ' + px(doc.scrollingElement?.scrollTop),
      'listener ' + (renderer.root ?? '—') + ':' + px(renderer.scrollTop) + ' | offset ' + px(renderer.relativeOffset) + ' | frames ' + (renderer.frames ?? 0),
      'preview top ' + px(pageTop) + ' | relative ' + px(pageTop - viewportTop),
      'header ' + px(headerTop) + ' | ' + (headerCss?.position ?? '—') + (pinned ? ' pinned' : '') + ' | CSS ancestor ' + (header ? cexScrollLabel(stickyRoot ?? doc) : '—'),
      'progress ' + (renderer.progress?.toFixed(3) ?? '—') + ' / CSS ' + cssProgress + ' | HERO ' + px(panel?.getBoundingClientRect().height),
      'image ' + px(imageRect?.width) + ' × ' + px(imageRect?.height) + ' | parents ' + (blockers.join(', ') || '—'),
    ].join('\n'));
  }

  private stickyAncestor(header: HTMLElement | null): HTMLElement | null {
    for (let node = header?.parentElement; node; node = node.parentElement) {
      if (/^(auto|scroll|hidden|overlay)$/.test(getComputedStyle(node).overflowY)) return node;
    }
    return null;
  }
}

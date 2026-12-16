import { AfterViewInit, Directive, ElementRef, Input, NgZone, OnDestroy, inject } from '@angular/core';

interface Bounds { left: number; top: number; right: number; bottom: number }
interface Dimensions { width: number; height: number }

function overlap(a: Bounds, b: Bounds): number {
  return Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left))
    * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
}

export function contextualPalettePosition(anchor: Bounds, area: Bounds, size: Dimensions, avoid: Bounds[]): { left: number; top: number; maxHeight: number } {
  const gap = 8;
  const width = Math.min(size.width, area.right - area.left);
  const height = Math.min(size.height, area.bottom - area.top);
  const left = Math.min(Math.max(anchor.right - width, area.left), area.right - width);
  const safe = (x: number, y: number) => {
    const left = Math.min(Math.max(x, area.left), area.right - width);
    const top = Math.min(Math.max(y, area.top), area.bottom - height);
    return { left, top, right: left + width, bottom: top + height };
  };
  const protectedTop = Math.min(...avoid.map(rect => rect.top));
  const protectedBottom = Math.max(...avoid.map(rect => rect.bottom));
  const above = Math.max(0, protectedTop - gap - area.top);
  const below = Math.max(0, area.bottom - protectedBottom - gap);
  const options = [
    safe(left, anchor.bottom + gap), safe(left, anchor.top - height - gap),
    safe(left, protectedBottom + gap), safe(left, protectedTop - height - gap),
    safe(anchor.left - width - gap, anchor.top), safe(anchor.right + gap, anchor.top),
    safe(area.left, area.top), safe(area.right - width, area.top),
    safe(area.left, area.bottom - height), safe(area.right - width, area.bottom - height),
  ];
  const score = (rect: Bounds) => avoid.reduce((sum, obstacle) => sum + overlap(rect, obstacle), 0);
  const distance = (rect: Bounds) => Math.max(0, anchor.left - rect.right, rect.left - anchor.right)
    + Math.max(0, anchor.top - rect.bottom, rect.top - anchor.bottom);
  const best = options.reduce((best, next) => {
    const difference = score(next) - score(best);
    return difference < 0 || (difference === 0 && distance(next) < distance(best)) ? next : best;
  });
  if ((score(best) > 0 || distance(best) > 48) && height > Math.max(above, below) && Math.max(above, below) >= 144) {
    const maxHeight = Math.max(above, below);
    return { left, top: above >= below ? protectedTop - gap - maxHeight : protectedBottom + gap, maxHeight };
  }
  return { left: best.left, top: best.top, maxHeight: height };
}

export function canvasToolbarPosition(anchor: Bounds, area: Bounds, size: Dimensions, protectedText: Bounds = anchor): { left: number; top: number; maxHeight?: number } | null {
  const gap = 8;
  if (area.right <= area.left || area.bottom <= area.top ||
      anchor.right <= area.left || anchor.left >= area.right ||
      anchor.bottom <= area.top || anchor.top >= area.bottom) return null;

  const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max));
  const left = clamp((anchor.left + anchor.right - size.width) / 2, area.left, area.right - size.width);
  const above = protectedText.top - gap - area.top;
  const below = area.bottom - protectedText.bottom - gap;
  if (above >= size.height) return { left, top: protectedText.top - gap - size.height };
  if (below >= size.height) return { left, top: protectedText.bottom + gap };

  const top = clamp((anchor.top + anchor.bottom - size.height) / 2, area.top, area.bottom - size.height);
  if (size.height <= area.bottom - area.top) {
    if (protectedText.right + gap + size.width <= area.right) return { left: protectedText.right + gap, top };
    if (protectedText.left - gap - size.width >= area.left) return { left: protectedText.left - gap - size.width, top };
  }

  const maxHeight = Math.max(above, below);
  if (maxHeight < 40) return null;
  return { left, top: above >= below ? area.top : protectedText.bottom + gap, maxHeight };
}

/** Keeps a Studio toolbar in the top layer while its Angular view stays with the editable element. */
@Directive({ selector: '[hamCanvasToolbar]', standalone: true, host: { popover: 'manual' } })
export class CanvasToolbarDirective implements AfterViewInit, OnDestroy {
  @Input({ required: true }) hamCanvasToolbar!: HTMLElement;
  @Input() toolbarProtectText = false;
  private readonly toolbar = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly parent: CanvasToolbarDirective | null = inject(CanvasToolbarDirective, { optional: true, skipSelf: true });
  private readonly zone = inject(NgZone);
  private palette?: { panel: HTMLElement; trigger: HTMLElement };
  private layoutPalette?: () => void;
  private textSelection?: Range;
  private cleanup?: () => void;

  private mountPalette(panel: HTMLElement, trigger: HTMLElement): () => void {
    const palette = { panel, trigger };
    this.palette = palette;
    panel.showPopover();
    this.layoutPalette?.();
    return () => {
      if (this.palette !== palette) return;
      this.palette = undefined;
      const origin = this.hamCanvasToolbar;
      const doc = origin.ownerDocument;
      const range = this.textSelection;
      const active = doc.activeElement;
      if (range && origin.isConnected && origin.contains(range.commonAncestorContainer)
        && active && this.toolbar.contains(active) && !panel.contains(active)) {
        origin.focus({ preventScroll: true });
        const selection = doc.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
    };
  }

  ngAfterViewInit(): void {
    if (this.parent) {
      this.cleanup = this.parent.mountPalette(this.toolbar, this.hamCanvasToolbar);
      return;
    }
    const origin = this.hamCanvasToolbar;
    const doc = origin.ownerDocument;
    const win = doc.defaultView;
    const canvas = origin.closest<HTMLElement>('#preview');
    if (!win) return;
    const viewport = win.visualViewport;
    const headingGroup = origin.closest('.cex-headline');
    const editedText = this.toolbarProtectText ? origin.closest('ham-canvas-text')?.querySelector('.canvas-text-entry') : null;
    const campaignHeader = canvas?.querySelector<HTMLElement>('.campaign-header');
    const studioHeader = canvas?.closest('.workspace')?.parentElement?.querySelector<HTMLElement>(':scope > header.top');
    const clipping = (value: string) => /^(auto|scroll|hidden|clip|overlay)$/.test(value);
    let frame = 0;
    let paletteArea: Bounds | undefined;
    let paletteText: Bounds | undefined;
    const positionPalette = () => {
      if (!this.palette || !paletteArea || !paletteText) return;
      const { panel, trigger } = this.palette;
      panel.style.maxWidth = Math.max(1, paletteArea.right - paletteArea.left - 8) + 'px';
      const dimensions = { width: panel.offsetWidth, height: 400 };
      const placed = contextualPalettePosition(trigger.getBoundingClientRect(), paletteArea, dimensions,
        [paletteText, this.toolbar.getBoundingClientRect()]);
      panel.style.left = placed.left + 'px';
      panel.style.top = placed.top + 'px';
      panel.style.height = placed.maxHeight + 'px';
      panel.style.visibility = 'visible';
    };
    this.layoutPalette = positionPalette;
    const repaint = () => {
      frame = 0;
      const viewportArea: Bounds = {
        left: viewport?.offsetLeft ?? 0,
        top: viewport?.offsetTop ?? 0,
        right: (viewport?.offsetLeft ?? 0) + (viewport?.width ?? doc.documentElement.clientWidth),
        bottom: (viewport?.offsetTop ?? 0) + (viewport?.height ?? doc.documentElement.clientHeight),
      };
      const area = { ...viewportArea };
      for (let element: HTMLElement | null = canvas ?? null; element && element !== doc.documentElement; element = element.parentElement) {
        const rect = element.getBoundingClientRect();
        const style = win.getComputedStyle(element);
        if (element === canvas || clipping(style.overflowX)) {
          area.left = Math.max(area.left, rect.left);
          area.right = Math.min(area.right, rect.right);
        }
        if (element === canvas || clipping(style.overflowY)) {
          area.top = Math.max(area.top, rect.top);
          area.bottom = Math.min(area.bottom, rect.bottom);
        }
      }
      for (const header of [studioHeader, campaignHeader]) {
        const rect = header?.getBoundingClientRect();
        if (rect && rect.right > area.left && rect.left < area.right && rect.bottom > area.top && rect.top < area.bottom) {
          area.top = Math.max(area.top, rect.bottom);
          viewportArea.top = Math.min(viewportArea.bottom - 1, Math.max(viewportArea.top, rect.bottom));
        }
      }
      area.left += 4;
      area.right -= 4;
      const width = Math.max(0, area.right - area.left);
      this.toolbar.toggleAttribute('data-compact-toolbar', width < 560);
      if (this.toolbarProtectText) this.toolbar.style.height = '400px';
      this.toolbar.style.maxWidth = width + 'px';
      this.toolbar.style.maxHeight = '';
      const size = this.toolbar.getBoundingClientRect();
      const anchor = origin.getBoundingClientRect();
      const protectedText: Bounds = { left: anchor.left, top: anchor.top, right: anchor.right, bottom: anchor.bottom };
      const headings = Array.from(headingGroup?.querySelectorAll('h1,p') ?? []);
      if (editedText && !headingGroup) headings.push(editedText);
      for (const heading of headings) {
        if (heading.contains(origin) || !heading.textContent?.trim()) continue;
        const range = doc.createRange();
        range.selectNodeContents(heading);
        const rect = range.getBoundingClientRect();
        if (!rect.width || !rect.height) continue;
        protectedText.left = Math.min(protectedText.left, rect.left);
        protectedText.top = Math.min(protectedText.top, rect.top);
        protectedText.right = Math.max(protectedText.right, rect.right);
        protectedText.bottom = Math.max(protectedText.bottom, rect.bottom);
      }
      const surface = area.right > area.left && area.bottom > area.top ? area : viewportArea;
      const position = canvasToolbarPosition(anchor, surface, size, protectedText)
        ?? contextualPalettePosition(anchor, surface, size, [protectedText]);
      this.toolbar.style.visibility = 'visible';
      this.toolbar.style.left = position.left + 'px';
      this.toolbar.style.top = position.top + 'px';
      if (position.maxHeight !== undefined) this.toolbar.style.maxHeight = position.maxHeight + 'px';

      // The palette is in the top layer. On narrow screens the work surface may end
      // above the bottom of the viewport, leaving too little space for a scrollable palette.
      paletteArea = width < 350 ? { ...viewportArea, left: surface.left, right: surface.right } : surface;
      paletteText = protectedText;
      positionPalette();
    };
    const rememberSelection = () => {
      const selection = doc.getSelection();
      const range = selection?.rangeCount ? selection.getRangeAt(0) : undefined;
      if (range && origin.contains(range.commonAncestorContainer)) this.textSelection = range.cloneRange();
    };
    this.toolbar.addEventListener('pointerdown', rememberSelection, true);
    const schedule = () => { if (!frame) frame = win.requestAnimationFrame(repaint); };
    this.toolbar.showPopover();
    repaint();
    const observer = this.zone.runOutsideAngular(() => {
      const observer = new ResizeObserver(schedule);
      for (const element of [origin, canvas, headingGroup, editedText, studioHeader, campaignHeader]) {
        if (element) observer.observe(element);
      }
      win.addEventListener('scroll', schedule, true);
      win.addEventListener('resize', schedule);
      viewport?.addEventListener('resize', schedule);
      viewport?.addEventListener('scroll', schedule);
      return observer;
    });
    this.cleanup = () => {
      win.cancelAnimationFrame(frame);
      observer.disconnect();
      this.toolbar.removeEventListener('pointerdown', rememberSelection, true);
      win.removeEventListener('scroll', schedule, true);
      win.removeEventListener('resize', schedule);
      viewport?.removeEventListener('resize', schedule);
      viewport?.removeEventListener('scroll', schedule);
    };
  }

  ngOnDestroy(): void { this.cleanup?.(); }
}

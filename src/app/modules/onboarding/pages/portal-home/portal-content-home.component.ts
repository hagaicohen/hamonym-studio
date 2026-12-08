import { PortalViewPickerComponent } from './portal-view-picker.component';
import { parseFragment } from 'parse5';
import { Component, DestroyRef, Directive, ElementRef, Injector, afterNextRender, computed, effect, inject, input, signal, viewChild, viewChildren } from '@angular/core';
import { RouterLink } from '@angular/router';
import { HmIconComponent } from '../../../../shared/ui/design-system/icon.component';
import { CONTENT_TYPES, ContentCard, ContentDocument, contentIconColor, portalContentKey } from './portal-content.service';
import { ContentCardCopy, projectContentCard } from './portal-content-card.cjs';
import type { PortalCopy } from './portal-settings.service';
import { PortalContentImageComponent, PortalContentRenderComponent } from './portal-content-render.component';

@Directive({selector:'[portalContentCutoff]',standalone:true,exportAs:'portalContentCutoff'})
export class PortalContentCutoffDirective {
  readonly clipped = signal(false);

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      const measure = () => this.clipped.set(host.scrollHeight > host.clientHeight + 1);
      const observer = new ResizeObserver(measure);
      observer.observe(host);
      if (host.firstElementChild) observer.observe(host.firstElementChild);
      const fonts = host.ownerDocument.fonts;
      fonts?.addEventListener('loadingdone',measure);
      destroy.onDestroy(() => {
        observer.disconnect();
        fonts?.removeEventListener('loadingdone',measure);
      });
      measure();
    });
  }
}

@Component({
  selector:'app-portal-content-home',standalone:true,
  imports:[PortalViewPickerComponent,RouterLink,HmIconComponent,PortalContentCutoffDirective,PortalContentImageComponent,PortalContentRenderComponent],
  templateUrl:'./portal-content-home.component.html',styleUrl:'./portal-content.css',styles:[':host{display:contents}'],
})
export class PortalContentHomeComponent {
  readonly section = input.required<PortalCopy>();
  readonly accent = input.required<string>();
  readonly rows = input.required<readonly (ContentDocument | (ContentCard & ContentCardCopy))[]>();
  readonly revealTarget = input<{key:string}>();
  readonly privateMode = input(false);
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('fullPublication');
  private readonly selectedSlug = signal<string|undefined>(undefined);
  readonly selected = computed(() => this.rows().find((row):row is ContentDocument => 'blocks' in row && row.slug === this.selectedSlug()));
  private readonly injector = inject(Injector);
  private readonly destinations = viewChildren<ElementRef<HTMLElement>>('publicationTarget');
  readonly key = portalContentKey;
  readonly types = CONTENT_TYPES;
  readonly iconColor = contentIconColor;
  readonly cards = computed(() => {
    const rows = this.rows();
    const visible = rows.slice(0,this.section().limit ?? 3);
    const target = this.revealTarget()?.key;
    if (target && !visible.some(card=>portalContentKey(card)===target)) {
      const row = rows.find(card=>portalContentKey(card)===target);
      if (row) visible.push(row);
    }
    return visible.map(row => 'cardText' in row ? row : {...row,...projectContentCard(row,parseFragment)});
  });
  constructor() {
    effect(onCleanup => {
      const target = this.revealTarget()?.key;
      if (!target) return;
      const render = afterNextRender(() => {
        const element = this.destinations().find(item=>item.nativeElement.dataset['publicationKey']===target)?.nativeElement;
        if (!element) return;
        const reduced = element.ownerDocument.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const details = element.querySelector("details");
        if (details) details.open = true;
        element.focus({preventScroll:true});
        element.scrollIntoView({behavior:reduced ? 'instant' : 'smooth',block:'start',inline:'nearest'});
      },{injector:this.injector});
      onCleanup(()=>render.destroy());
    });
  }
  open(slug:string) {
    this.selectedSlug.set(slug);
    this.dialog()?.nativeElement.showModal();
  }
  close() { this.dialog()?.nativeElement.close(); }
  onClose() { this.selectedSlug.set(undefined); }
  readLabel(type:ContentCard['type']) { return type === 'article' ? 'לפרסום המלא' : 'לצפייה בעדכון המלא'; }
}

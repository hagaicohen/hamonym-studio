import { PublicPartsService } from '../parts/public-parts.service';
import { isClippedText } from './text-overflow';
import { rewardCardLayout, rewardDisplay } from './reward-display';
import { ARCHIVE_READ_ONLY } from '../../../archive-capabilities';
import { RewardResponsibilityNoticeComponent } from '../../../../shared/components/reward-responsibility-notice/reward-responsibility-notice.component';
import { AfterViewInit, OnChanges, ViewChild, ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, Injector, Input, OnDestroy, OnInit, Renderer2, ViewEncapsulation, inject } from '@angular/core';
import { CampaignCartService } from '../../cart/campaign-cart.service';
import { CartStoreService } from '../../cart/cart-store.service';
import { CardData, asText, money } from './card-format';
import { CardMediaService } from './card-media.service';

/**
 * Reward card of the public page (old core `rewardTileMarkup`). Used in the rewards collection,
 * the desktop sidebar list, and scaled down in the manager. `[data-donate]` on its button and
 * `data-reward-index` are read by the document handlers (cart, reward dialog).
 */
@Component({
  selector: 'article[ham-reward-tile]',
  standalone: true,
  imports: [RewardResponsibilityNoticeComponent],
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'reward-tile',
    '[class.ham-reward-is-selected]': 'selected',
    '[attr.title]': "live && !archive && cfg['showDescription'] !== false ? item['description'] || null : null",
    '[class.reward-sold-out]': 'soldOut',
    '[class.reward-featured]': 'featured',
    '[class.hc-card]': 'collection',
    '[attr.data-reward-style]': 'placement ? display.style : null',
    '[attr.data-reward-display]': 'placement ? layout : null',
    '[style.--reward-display-height.px]': 'display.imageHeight',
    '[style.--reward-display-fit]': 'display.fit',
    '[style.--reward-display-lines]': 'display.descriptionLines',
    '[attr.data-reward-index]': 'indexText'
  },
  styleUrl: './reward-display.css',
  template: `@if(cfg['guided'] && !archive){
    @let count = quantity;
    @let chosen = count > 0;
    @let label = (chosen ? 'הסרה מהסל' : soldOut ? 'אזל המלאי' : 'הוספה לסל') + ' — ' + item['name'] + ', ' + price + (count > 1 ? ', כמות ' + count : '');
    @if(photo && !failed){<img class="choice-photo" [src]="photo" alt="" (error)="imageFailed()">}
    <div class="choice-copy">
      @if(featured){<small class="choice-pick">תשורה מומלצת</small>}
      <strong>{{item['name']}}</strong>
      @if(item['description']){<p>{{item['description']}}</p>}
      @if(item['stockEnabled']){<small>{{soldOut?'אזל המלאי':'נותרו '+left+' יחידות'}}</small>}
      @if(count>1){<small>כמות שנבחרה: {{count}}</small>}
    </div>
    <div class="choice-action">
      <div class="choice-price">
        <bdi>{{price}}</bdi>
        <span aria-hidden="true" class="choice-check" [class.visible]="chosen">
          <svg viewBox="0 0 16 16"><path d="m3 8 3 3 7-7"/></svg>
        </span>
      </div>
      <button type="button" class="guided-choice" [class.remove]="chosen"
        [disabled]="soldOut && !chosen" [attr.aria-label]="label" [title]="label"
        (click)="changeReward($event,chosen)">
        @if(chosen || !soldOut){
          <svg viewBox="0 0 16 16" aria-hidden="true"><path [attr.d]="chosen?'M3 3l10 10M13 3 3 13':'M8 2v12M2 8h12'"/></svg>
        }
        {{chosen?'הסרה':soldOut?'אזל':'הוספה'}}
      </button>
    </div>
  }@else{@if (featured) {<span class="reward-featured-badge" aria-label="תשורה מומלצת" title="תשורה מומלצת"><span class="reward-featured-star" aria-hidden="true">★</span></span>}<span class="ham-reward-selected-mark" aria-label="תשורה נבחרה" title="התשורה נבחרה" [hidden]="!selected">✓</span>@if (showImages && ((photo && !failed) || !placement)) {<div class="reward-tile-photo">@if (photo) {<img [attr.src]="photo" [attr.alt]="item['name'] ?? ''" loading="lazy" (load)="imageLoaded($event)" (error)="imageFailed()">} @else {<div class="reward-photo-placeholder" aria-hidden="true">◇</div>}</div>}<div class="reward-tile-copy"><div class="reward-tile-price">{{ price }}</div><strong #rewardTitle data-reward-clamp [class.ham-text-clamped]="placement && !expanded">{{ item['name'] || 'שם התשורה' }}</strong>@if (cfg['showDescriptions'] !== false && item['description']) {<p #rewardDescription data-reward-clamp [class.ham-text-clamped]="placement && !expanded">{{ item['description'] }}</p>}@if (placement) {<button type="button" class="ham-reward-expand" [hidden]="!clipped && !expanded" [attr.aria-expanded]="expanded" (click)="toggleCopy($event)">{{ expanded ? 'קראו פחות ↑' : 'קראו עוד ↓' }}</button>}@if (!archive && cfg['showAvailability'] !== false && item['stockEnabled']) {<small class="reward-availability" [class.is-out]="soldOut">{{ soldOut ? 'אזל מהמלאי' : 'נותרו ' + left + ' יחידות' }}</small>}@if (!archive) {@if (selected) {<small class="reward-chosen">נבחרה · {{quantity}} בסל</small>}<button type="button" [disabled]="soldOut && !selected" [attr.data-donate]="soldOut && !selected ? null : 'true'" [attr.aria-pressed]="synced ? String(selected) : null">{{ selected ? 'ביטול בחירה' : soldOut ? 'אזל' : 'בחירת תשורה' }}</button><app-reward-responsibility-notice />}</div>}`
})
export class RewardTileComponent implements OnInit, AfterViewInit, OnChanges, OnDestroy {
  readonly archive = inject(ARCHIVE_READ_ONLY, { optional: true });
  private readonly media = inject(CardMediaService);
  @Input() item: CardData = {};
  @Input() cfg: CardData = {};
  /** `data-reward-index` (the core defaulted a missing index to 0). */
  @Input() index: unknown = 0;
  /** Inside a public collection: the card also carries `hc-card`. */
  @Input() collection = false;
  @Input() placement: 'sidebar' | 'body' | null = null;
  @Input() device = 'desktop';
  @ViewChild('rewardTitle') private titleEl?: ElementRef<HTMLElement>;
  @ViewChild('rewardDescription') private descriptionEl?: ElementRef<HTMLElement>;
  private readonly parts = inject(PublicPartsService);
  private get copyKey(): string {
    return JSON.stringify([this.item['businessId'] ?? this.item['id'] ?? this.index, this.item['name'], this.item['description']]);
  }
  get expanded(): boolean { return !!this.placement && this.parts.openRewardCopy.has(this.copyKey); }
  clipped = false;
  private observer?: ResizeObserver;
  private destroyed = false;
  get display() { return rewardDisplay(this.cfg, this.placement ?? 'body', this.device); }

  private width = 0;
  private ratio = 0;
  failed = false;
  private frame?: number;
  private ready = false;
  private readonly fontsChanged = () => this.scheduleMeasurement();

  get layout() {
    return rewardCardLayout(this.display.style, this.showImages && !!this.photo && !this.failed, this.width, this.ratio);
  }

  ngOnChanges(): void {
    const photo = this.photo;
    if (photo !== this.previousPhoto) {
      this.previousPhoto = photo;
      this.failed = false;
      this.ratio = 0;
    }
    this.scheduleMeasurement();
  }
  private previousPhoto = '';

  ngAfterViewInit(): void {
    if (!this.placement) return;
    this.ready = true;
    this.observer = new ResizeObserver(([entry]) => {
      this.width = entry.borderBoxSize[0]?.inlineSize ?? this.host.getBoundingClientRect().width;
      this.cdr.markForCheck();
      this.scheduleMeasurement();
    });
    this.observer.observe(this.host);
    document.fonts?.addEventListener('loadingdone', this.fontsChanged);
    void document.fonts?.ready.then(this.fontsChanged);
    this.scheduleMeasurement();
  }

  private scheduleMeasurement(): void {
    if (!this.ready || this.destroyed || this.frame !== undefined) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = undefined;
      if (this.expanded) return;
      const clipped = [this.titleEl?.nativeElement, this.descriptionEl?.nativeElement]
        .some(element => !!element && isClippedText(element));
      if (clipped !== this.clipped) {
        this.clipped = clipped;
        this.cdr.detectChanges();
      }
    });
  }

  imageLoaded(event: Event): void {
    const image = event.target as HTMLImageElement;
    this.ratio = image.naturalHeight ? image.naturalWidth / image.naturalHeight : 0;
    this.scheduleMeasurement();
  }
  imageFailed(): void {
    this.failed = true;
    this.scheduleMeasurement();
  }

  toggleCopy(event: Event): void {
    event.stopPropagation();
    if (this.expanded) this.parts.openRewardCopy.delete(this.copyKey);
    else this.parts.openRewardCopy.add(this.copyKey);
    // Render the clamp and button bindings before the next measurement.
    this.cdr.detectChanges();
    this.scheduleMeasurement();
  }
  /** Read directly from the session cart, including immediately after a remount. */
  @Input() live = false;
  private readonly cart = inject(CartStoreService);
  private readonly injector = inject(Injector);
  private changing = false;

  changeReward(event: MouseEvent, remove: boolean): void {
    if (event.detail > 1 || this.changing || !this.synced || !this.cfg['guided'] || (this.soldOut && !remove)) return;
    this.changing = true;
    try {
      this.injector.get(CampaignCartService).changeGuidedReward(Number(this.index),remove);
    } finally {
      this.changing = false;
    }
  }
  private readonly cdr = inject(ChangeDetectorRef);
  readonly String = String;

  private readonly host = inject(ElementRef<HTMLElement>).nativeElement as HTMLElement;
  private readonly renderer = inject(Renderer2);

  ngOnInit(): void { if (!this.archive && this.live) this.cart.addTile(this); }
  ngOnDestroy(): void {
    this.destroyed = true;
    this.observer?.disconnect();
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    document.fonts?.removeEventListener('loadingdone', this.fontsChanged);
    if (!this.archive) this.cart.removeTile(this);
  }
  /** A cart sync (CartStoreService `syncTiles`): the selected class on the host, and this template. */
  refresh(): void {
    if (this.selected) this.renderer.addClass(this.host, 'ham-reward-is-selected'); else this.renderer.removeClass(this.host, 'ham-reward-is-selected');
    this.cdr.detectChanges();
  }
  get synced(): boolean { return !this.archive && this.live; }
  get quantity(): number { return this.synced ? this.cart.rewardQuantity(Number(this.indexText)) : 0; }
  get selected(): boolean { return this.quantity>0; }

  get soldOut(): boolean { return !this.archive && !!this.item['stockEnabled'] && Number(this.item['quantity'] || 0) <= 0; }
  get featured(): boolean { return !!this.item['recommended']; }
  get showImages(): boolean { return this.cfg['showImages'] !== false && (!this.placement || this.display.style !== 'text'); }
  get photo(): string { return this.media.photo(this.item['image']); }
  get price(): string { return money(this.item['amount']); }
  get left(): number { return Math.max(0, Number(this.item['quantity']) || 0); }
  get indexText(): string | null { return this.archive ? null : asText(this.index === undefined ? 0 : this.index); }
}

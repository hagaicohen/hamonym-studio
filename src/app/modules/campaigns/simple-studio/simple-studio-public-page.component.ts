
import { mobileDonationAvailable, donationEnded, CAMPAIGN_ENDED } from '../shared/mobile-donation';
import { FundraisingAnimationSession } from '../shared/components/fundraising-animation';
import { archivePresentation } from './public-archive-layout';
import { StoryVideoComponent } from './vendor-v462/media/story-video.component';
import { GadiOpeningComponent } from '../mvp-studio/gadi-opening.component';
import { GadiFrequencyComponent } from '../mvp-studio/gadi-frequency.component';
import { Area, storyManager, GadiDesign, gadiDesign, gadiProjection, monthlyTerm, selectMonthly } from '../mvp-studio/gadi-template';
import { CampaignMobileActionsComponent } from './vendor-v462/public-header/campaign-mobile-actions.component';
import { PUBLIC_CONTACT } from './vendor-v462/wizard/manager-session';
import { GADI_SLOTS, STUDIO_DONATION_FOCUS } from './vendor-v462/public-page/parts/public-page.component';
import { STUDIO_AMBASSADOR_COUNT } from '../utils/ambassador-count';
import { ARCHIVE_READ_ONLY, archiveCapabilities } from './archive-capabilities';
import { AfterViewInit, Component, ElementRef, EnvironmentInjector, EventEmitter, HostListener, Input, Output, OnChanges, OnDestroy, SimpleChanges, TemplateRef, ViewChild, ViewEncapsulation, createEnvironmentInjector, inject, effect, input, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { ToastService } from '../../../core/services/toast.service';
import { STUDIO_PUBLIC_ACTIONS } from './studio-public-actions';
import { CAMPAIGN_INITIAL_LOAD_TIMEOUT_MS, CampaignPendingComponent } from '../../../core/ui/campaign-loading.component';
import { CampaignJoinDialogComponent } from '../shared/components/campaign-join-dialog/campaign-join-dialog.component';
import { CartStoreService } from './vendor-v462/cart/cart-store.service';
import { PublicPartsService } from './vendor-v462/public-page/parts/public-parts.service';
import { RaceRegistrationService } from './vendor-v462/races/race-registration.service';
import { Subscription } from 'rxjs';
import { DonationService } from '../services/donation.service';
import { Ambassador, AmbassadorMembership, AmbassadorService } from '../services/ambassador.service';
import { CampaignDraft, CampaignStudioStateService } from '../services/campaign-studio-state.service';
import { drawerReturn } from './studio-payment-return';
import type { PublicStudioCheckout, SimpleStudioCheckoutService } from './simple-studio-checkout.service';
import { STUDIO_CHECKOUT } from './studio-checkout';
import { CampaignStateService } from './vendor-v462/core/campaign-state.service';
import { EditorService } from './vendor-v462/core/editor.service';
import { STUDIO_SERVICES } from './vendor-v462/core/studio-services';
import { StudioSession } from './vendor-v462/core/studio-session';
import { CampaignRenderFinalizerService } from './vendor-v462/preview/campaign-render-finalizer.service';
import { CampaignCardsService } from './vendor-v462/public-page/campaign-cards.service';
import { CampaignCartService } from './vendor-v462/cart/campaign-cart.service';
import { campaignCategoryId } from '../../../shared/config/shared-category-catalog';
import { normalizeCampaignDisplayContent } from '../../../shared/utils/campaign-display-text';
import { portalAccent, PortalSettingsService } from '../../onboarding/pages/portal-home/portal-settings.service';

/** Public host for the exact Angular page used by Studio Preview. No editor or local-draft initialization. */
@Component({
  selector: 'app-simple-studio-public-page',
  standalone: true,
  encapsulation: ViewEncapsulation.None,
  imports: [CampaignMobileActionsComponent, CampaignPendingComponent, CampaignJoinDialogComponent, GadiOpeningComponent, GadiFrequencyComponent, StoryVideoComponent],
  providers: [FundraisingAnimationSession],
  styleUrls: ['../mvp-studio/gadi-page.css', './public-archive-layout.css'],
  host: {
    '[class.archive-pilot]': '!!archiveView',
    '[class.gadi-v1]':'!!gadi', '[class.gadi-mobile]':'!!gadi && gadiMobile',
    '[class.gadi-monthly]':'!!gadi && monthly && gadiMonthlyAllowed',
    '[class.gadi-edit]':'mvpEdit', '[class.gadi-public]':'!!gadi && !mvpDevice',
    '[style.--g-ink]':'gadi?.ink', '[style.--g-accent]':'gadi?.accent', '[style.--g-cta]':'gadi?.cta',
    '[style.--g-story-head]':'font(gadi?.storyHeading)', '[style.--g-head]':'font(gadi?.heading)', '[style.--g-font]':'font(gadi?.body)',
    '[style.--g-amounts]':'gadi ? amountColumns : null',
    '[style.--g-align]':'gadiMobile ? gadi?.mobile : gadi?.desktop',
    '[style.--g-last]':"gadiMobile && gadi ? (gadi.mobile==='justify' ? 'right' : gadi.mobile) : null",
  },
  template: `@if (!rendered() && !error && !frozenComparison) { <app-campaign-pending /> }
    <ng-template #archiveTools>
      <span class="archive-ended">הקמפיין הסתיים</span>
      @if (archiveView?.video; as source) {
        @for (revision of [videoRevision]; track revision) {
        <button type="button" class="archive-play" aria-haspopup="dialog" (click)="player.showModal(); clip.play($event)">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="10"/><path d="M10 8l6 4-6 4z"/></svg>
          צפייה בסרטון
        </button>
        <dialog #player class="archive-player" aria-label="סרטון הקמפיין" (close)="videoRevision = videoRevision + 1">
          <button type="button" autofocus aria-label="סגירת הסרטון" (click)="player.close()">×</button>
          <ham-story-video #clip [source]="source" [deferFile]="true" />
        </dialog>
        }
      }
    </ng-template>
    <ng-template #opening let-tools>
    @if (gadi) {
      <ham-gadi-opening [draft]="archiveView?.opening ?? draft" [config]="gadi" [replay]="mvpReplay" [mobile]="gadiMobile" [ambassador]="ambassador" [tools]="archiveView ? archiveTools : tools"
        (select)="mvpEdit && mvpSelect.emit($event)" (donors)="gadiDonors()" />
    }
    </ng-template>
    <ng-template #manager>
      @if (managerCredit; as person) {
        <div class="mvp-manager" dir="rtl" (click)="mvpEdit && mvpSelect.emit('details')">
          @if (person.photo && failedPhoto !== person.photo) {
            <img [src]="person.photo" alt="" (error)="failedPhoto=person.photo">
          } @else {<span aria-hidden="true">{{person.initials}}</span>}
          <div><strong>{{person.manager}}</strong><small>{{person.role.trim() || 'מנהל הקמפיין'}}</small></div>
        </div>
      }
    </ng-template>
    <ng-template #frequency>
      @if (gadi && gadiCart && !ambassadorRouteBlocked && gadiMonthlyAllowed) {
        <ham-gadi-frequency [draft]="draft" [cart]="gadiCart" [trust]="showCardcomTrust()" [monthly]="monthly"
          [editing]="mvpEdit" (edit)="mvpSelect.emit('campaign')" (mode)="setGadiMode($event)"
          (continue)="openGadiCart()" />
      }
    </ng-template>
    <ng-template #faq>
      @if (gadi && visibleFaq.length) {
        <section id="gadi-faq" class="gadi-faq" (click)="mvpEdit && mvpSelect.emit('faq')">
          <h2>שאלות נפוצות</h2>
          @for (item of visibleFaq; track item.id) {
            <div class="gadi-answer">
              <button type="button" [attr.aria-expanded]="expandedQuestion===item.id" (click)="toggleQuestion(item.id)">{{item.question}}</button>
              <p [hidden]="expandedQuestion!==item.id">{{item.answer}}</p>
            </div>
          }
        </section>
      }
    </ng-template>
    <div id="preview" [hidden]="!!error" [attr.data-archive-review]="archiveReadOnly ? '' : null" #page dir="rtl" [attr.inert]="ambassadorRouteBlocked ? '' : null" [style.--ham-campaign-accent]="campaignAccent" data-renderer="simple-studio-v462"></div>
    @if (rendered() && gadi && mvpDevice === 'mobile' && !error && !ambassadorRouteBlocked && !joining &&
         !draft.isHidden && environmentAllowsGadiDock) {
      <div ham-campaign-mobile-actions [preview]="mvpEdit" [accent]="gadi.cta" (donate)="previewDonation()"></div>
    }
    @if (rendered() && mobileDonation && !joining) {
      <div ham-campaign-mobile-actions [accent]="mobileAccent"

           (donate)="openMobileDonation()"></div>
    }
    @if (joining) { @defer (on immediate) { <app-campaign-join-dialog (closed)="joining=false" (joined)="ambassadorsChanged()" /> } }
    @if (error) { <p role="alert">{{ error }}</p> }`,
  styles: [`
    app-simple-studio-public-page { display:block; position:relative; }
    app-simple-studio-public-page #preview[hidden] { display:none !important; }
    #preview.preview[data-archive-review] .ham-archive-split-opening .ham-split-intro { padding:8px; }
    @media (max-width:767px) {
      #preview.preview[data-archive-review] .ham-archive-split-opening .ham-split-intro { padding:6px; }
    }
    app-simple-studio-public-page #preview[data-archive-review] .donation-demo-note { display:none; }
    #preview[data-archive-review] .catalog-info-strip .info-facts { display:flex; flex-wrap:wrap; }
    #preview[data-archive-review] .catalog-info-strip .info-fact { order:4; min-inline-size:0; overflow-wrap:anywhere; }
    #preview[data-archive-review] .catalog-info-strip .info-fact:has(a[href*="organizer="]) { order:1; }
    #preview[data-archive-review] .catalog-info-strip .campaign-category-fact { order:2; }
    #preview[data-archive-review] .catalog-info-strip .info-fact:has(+ .campaign-category-fact) { order:3; }

    app-simple-studio-public-page #preview.desktop.layout-panorama > app-public-ambassador-panel {
      inline-size: calc(100% - clamp(20px, 4cqw, 48px));
      margin-inline: auto;
    }
    body.hamonym-simple-public { margin:0; background:#fff; overflow:auto !important; height:auto !important; }
    @media (max-width:700px) {
      /* The document scrolls on mobile. Keep the intermediate body from trapping sticky. */
      body.hamonym-simple-public:has(app-simple-studio-public-page #preview.mobile > .cex-anchor) {
        overflow:clip !important;
      }
    }
    body.hamonym-simple-public #preview { margin:0; width:100%; max-width:none; min-height:0; max-height:none !important; height:auto; overflow:visible; box-shadow:none; border:0; }
    body.hamonym-simple-public #preview .donation-box :is(.donation-amount,.donation-other).donation-selected,
    body.hamonym-simple-public #preview .donation-box :is(.donation-amount,.donation-other).is-chosen {
      border: 1px solid var(--ham-campaign-accent) !important;
      background: color-mix(in srgb, var(--ham-campaign-accent) 8%, white) !important;
      box-shadow: none !important;
    }
    body.hamonym-simple-public #preview .donation-box .donation-amount:is(.donation-selected,.is-chosen)::after {
      background: var(--ham-campaign-accent) !important;
    }
    body.hamonym-simple-public #preview :is(button,input,a):not(:where([data-hm-public-account-menu] *)):focus-visible {
      outline: 2px solid var(--ham-campaign-accent) !important;
      outline-offset: 2px;
    }
    body.hamonym-simple-public #preview .edit-pencil { display:none !important; }
  `]
})
export class SimpleStudioPublicPageComponent implements AfterViewInit, OnChanges, OnDestroy {
  @Input() mvpDevice?: 'desktop'|'mobile';
  @Input() mvpEdit = false;
  @Input() mvpReplay = 0;
  @Output() mvpSelect = new EventEmitter<Area>();
  gadi: GadiDesign | null = null;
  monthly = false;
  font(name?:string) { return name && name !== 'Arial' ? 'Gadi'+name : name; }
  get amountColumns() { return Math.max(1,Math.min(4,this.draft.suggestedAmounts?.length ?? 0)); }
  get gadiCart() { return this.environment?.get(CartStoreService); }
  get gadiMonthlyAllowed() {
    if (this.archiveReadOnly) return false;
    const doc = this.draft.layout.simpleStudio as Record<string,any>;
    return this.draft.allowMonthlyDonation && (this.draft.recurringBillingMode === 'until_cancelled' || !!monthlyTerm(this.draft)) &&
      doc['content'].donate.boxEnabled !== false &&
      doc['visible'].donate !== false && (this.mvpDevice || this.draft.status === 'published') &&
      !donationEnded(this.draft);
  }
  get visibleFaq() { return this.gadi?.faq.filter(q => q.question.trim() && q.answer.trim()) ?? []; }
  expandedQuestion?: string;
  toggleQuestion(id: string) {
    this.expandedQuestion = this.expandedQuestion === id ? undefined : id;
    this.environment?.get(CampaignCardsService).refreshPublicActions();
  }
  setGadiMode(monthly: boolean) {
    this.monthly = monthly;
    this.environment?.get(CampaignCardsService).refreshPublicActions();
  }
  // Only the MVP host supplies drawer options. Preview retains the disabled payment adapter.
  private readonly guided = {
    amountAllowed:()=>{
      const doc = this.environment?.get(CampaignStateService).current;
      return !!doc && !this.ambassadorRouteBlocked && !this.archiveReadOnly && !this.mvpEdit &&
        doc.visible?.donate !== false && doc.content?.donate?.boxEnabled !== false &&
        !!this.environment?.get(PublicPartsService).deviceAllowed('donate');
    },
    draft:()=>this.draft, monthlyAllowed:()=>!!this.gadiMonthlyAllowed, monthly:()=>this.monthly,
    setMonthly:(value:boolean)=>{this.monthly=value;},
    selectMonthly:(price:number,custom:boolean)=>selectMonthly(this.draft,this.gadiCart!,price,custom),
    ambassadorName:()=>this.ambassador?.fullName, edit:()=>this.mvpEdit
  };
  openGadiCart() {
    if (this.gadi && this.gadiMonthlyAllowed && !this.ambassadorRouteBlocked) this.environment?.get(CampaignCartService).openMobileDonation();
  }
  private readonly narrow = window.matchMedia('(max-width:800px), (max-height:500px) and (max-width:960px)');
  get gadiMobile() { return this.mvpDevice ? this.mvpDevice === 'mobile' : this.narrow.matches; }
  private get device() { return (this.gadi ? this.gadiMobile : this.mobile.matches) ? 'mobile' : 'desktop'; }
  gadiDonors() {
    if (this.mvpEdit) this.mvpSelect.emit('community');
    else if (this.environment) this.navigate('donors');
  }
  @HostListener('click', ['$event'])
  selectGadiPart(event: Event) {
    if (!this.mvpEdit || !this.gadi) return;
    const sections: Record<string, Area> = { story:'story', rewards:'rewards', donationBox:'campaign', donate:'campaign',
      header:'hero', updates:'community', donors:'community', ambassadors:'community', nav:'story' };
    for (const node of event.composedPath()) {
      if (!(node instanceof HTMLElement)) continue;
      const key = node.dataset['part'] || node.dataset['hamMobileTab'] || node.dataset['hamPanoramaTab'];
      if (key && sections[key]) { this.mvpSelect.emit(sections[key]); return; }
    }
  }
  @Input({ required: true }) draft!: CampaignDraft;
  @Input() ambassadorId?: string;
  @Input() ambassadorRouteBlocked = false;
  @Input() canEditAmbassador = false;
  @Output() editAmbassador = new EventEmitter<void>();
  @Input() myAmbassador: AmbassadorMembership | null = null;
  @Input() ambassadorLookupReady = true;
  @Output() ambassadorJoined = new EventEmitter<void>();
  @Input() ambassador: Ambassador | null = null;
  @Input() archiveReadOnly = false;
  @Input() archiveLayout = false;
  archiveView: ReturnType<typeof archivePresentation> | null = null;
  videoRevision = 0;
  readonly showCardcomTrust = input(false);
  @Input() frozenComparison = false;
  failedPhoto = '';
  get managerCredit() {
    const doc = this.draft.layout.simpleStudio as Record<string,any>;
    const info = doc['content']?.campaignInfo;
    const person = storyManager(info);
    if (!info?.showManager || !person.manager.trim() || doc['visible']?.campaignInfo === false ||
      doc['deviceVisibility']?.campaignInfo === (this.gadiMobile ? 'desktop' : 'mobile')) return null;
    return {...person, initials:person.manager.trim().split(/\s+/).slice(0,2).map(word=>word[0]).join('')};
  }
  @ViewChild('manager', {static:true}) manager!: TemplateRef<unknown>;
  @ViewChild('opening', {static:true}) opening!: TemplateRef<unknown>;
  @ViewChild('frequency', {static:true}) frequency!: TemplateRef<unknown>;
  @ViewChild('faq', {static:true}) faq!: TemplateRef<unknown>;
  @ViewChild('page', { static: true }) page!: ElementRef<HTMLElement>;
  get campaignAccent(): string { return (this.draft.layout.simpleStudio as any)?.theme?.primary || '#246f65'; }
  error = '';
  joining = false;
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly parent = inject(EnvironmentInjector);
  private readonly platform = inject(CampaignStudioStateService);
  private readonly donations = inject(DonationService);
  private readonly ambassadors = inject(AmbassadorService);
  private readonly element = inject(ElementRef);
  private readonly portalSettings = inject(PortalSettingsService);
  private environment?: EnvironmentInjector;
  private session?: StudioSession;
  private sheet?: HTMLLinkElement;
  private finishStyles?: () => void;
  private payment?: ReturnType<SimpleStudioCheckoutService['paymentAdapter']>;
  private paymentLoading?: Promise<ReturnType<SimpleStudioCheckoutService['paymentAdapter']>>;
  private checkoutContext?: PublicStudioCheckout;
  private subscription?: Subscription;
  private readonly requests = new Subscription();
  private destroyed = false;
  private lastLive = '';
  private readonly publicActionRevision = signal(0);
  readonly rendered = signal(false);
  private joinRequested = ['1', 'ambassador'].includes(new URLSearchParams(location.search).get('join') || '');
  private readonly mobile = window.matchMedia('(max-width: 767px)');

  async ngAfterViewInit(): Promise<void> {
    try {
      this.session = StudioSession.begin(this.element.nativeElement);
      document.body.classList.add('hamonym-simple-public');
      await new Promise<void>((resolve, reject) => {
        this.sheet = document.createElement('link');
        this.sheet.rel = 'stylesheet';
        this.sheet.href = '/simple-studio/v462/styles.css';
        const finish = (failed = false) => {
          clearTimeout(deadline);
          this.finishStyles = undefined;
          if (failed) reject(new Error('לא ניתן לטעון את עיצוב הקמפיין. יש לרענן את הדף.'));
          else resolve();
        };
        const deadline = setTimeout(() => finish(true), CAMPAIGN_INITIAL_LOAD_TIMEOUT_MS);
        this.finishStyles = finish;
        this.sheet.onload = () => finish();
        this.sheet.onerror = () => finish(true);
        document.head.append(this.sheet);
      });
      if (this.destroyed) return;
      if (!this.archiveReadOnly && !this.mvpDevice) {
        this.checkoutContext={draft:this.draft,amount:0, directDrawer: !!this.gadi};
      }
      this.environment = createEnvironmentInjector([...STUDIO_SERVICES,
        ...(this.gadi ? [{provide:GADI_SLOTS, useValue:{
          active:() => !!this.gadi, opening:this.opening, manager:this.manager, frequency:this.frequency, faq:this.faq
        }}] : []),
        { provide: PUBLIC_CONTACT, useValue: (revision:string) =>
          revision && revision === (this.draft.layout.simpleStudio as any)?.management?.managerRevision
            ? this.draft.managerContact ?? {} : {} }, { provide: STUDIO_DONATION_FOCUS, useValue: () => this.draft.studioDesignEnabled === true && !this.archiveReadOnly }, {
        provide: STUDIO_AMBASSADOR_COUNT,
        useValue: () => this.archiveReadOnly || this.ambassador ? undefined : this.draft.ambassadorCount,
      }, ...(this.mvpDevice ? [{ provide: STUDIO_CHECKOUT, useValue: {
        guided:this.gadi ? this.guided : undefined, preview: true, enabled: () => false, availability: () => this.draft,
        submit: async () => { throw new Error('אין חיוב בתצוגה המקדימה'); },
      }}] : this.archiveReadOnly ? [] : [{
        provide: STUDIO_CHECKOUT, useValue: { guided:this.gadi ? this.guided : undefined, availability: () => this.draft, submit: async (...args: Parameters<ReturnType<SimpleStudioCheckoutService['paymentAdapter']>['submit']>) => (await this.loadPayment()).submit(...args), enabled: () => this.draft.status === 'published' && !this.ambassadorRouteBlocked, showCardcomTrust: () => this.showCardcomTrust() }
      }]), {provide: STUDIO_PUBLIC_ACTIONS, useValue: {
        // Read the saved fields before Studio fills in template defaults.
        savedIntroAlignment: () => {
          const saved = this.draft.layout.simpleStudio as { content?: { title?: Record<string, unknown> } } | undefined;
          const title = saved?.content?.title;
          const align = (key: string) => {
            const value = title?.[key];
            if (value === 'center' || value === 'left' || value === 'right' || value === 'justify') return value;
            // Legacy templates include textAlign: right even without a selection.
            const legacy = title?.['textAlign'];
            return legacy === 'center' || legacy === 'left' ? legacy : undefined;
          };
          return { title: align('titleAlign') ?? 'right', description: align('descriptionAlign') ?? 'justify' };
        },
        user: () => { const user=this.auth.currentUser(); return user?{isLoggedIn:true,name:user.full_name,photo:user.picture || undefined}:null; },
        account: (action:string) => { if (!this.archiveReadOnly) this.account(action); }, donate: () => this.donate(), join: () => { if (!this.archiveReadOnly) this.openAmbassadorAction(); },
        navigate: (section:string) => this.navigate(section), share: (action:string) => { if (!this.archiveReadOnly) this.share(action); },
        selectHeroAmount: (key: string | null) => {
          if (this.blockEndedDonation()) return;
          if (!this.checkoutContext || this.ambassadorRouteBlocked || this.draft.status !== 'published') return;
          const cart = this.environment?.get(CartStoreService);
          if (key === null) cart?.removeSelectedDonation();
          else cart?.addPreset(key);
        },
        donateThroughAmbassador: (id: string) => {
          if (this.blockEndedDonation()) return;
          const instance = this.environment;
          if (!instance || !id || this.ambassadorRouteBlocked || this.draft.status !== 'published' || !this.checkoutContext) return;
          const ambassador = instance.get(CampaignStateService).current.management?.modules?.ambassadors?.items
            ?.find((item: { id?: string }) => item.id === id);
          if (!ambassador?.name) {
            this.toast.show('error', 'לא ניתן לתרום דרך השגריר שנבחר', 'בחרו שגריר פעיל ונסו שוב.');
            return;
          }
          const person = {
            id, name: String(ambassador.name), campaignTitle: this.draft.title, photo: ambassador.photo ? String(ambassador.photo) : undefined,
          };
          const attributed = instance.get(CartStoreService).attributeCurrent(person);
          instance.get(CampaignCartService).open(false, undefined, attributed ? undefined : person);
        },
        blockEndedDonation: () => this.blockEndedDonation(),
        anonymousAllowed: () => this.draft.layout.allowAnonymousDonations !== false,
        campaignDeadline: () => this.draft.campaignLifecycle === 'ongoing' ? null : this.draft.endDateTime ?? null,
        isAmbassadorPage: () => {
          this.publicActionRevision();
          return !!this.ambassador;
        },
        ambassadorPanel: () => {
          this.publicActionRevision();
          return this.ambassador ? {
          ambassador: this.ambassador,
          campaignUrl: '/campaigns/' + encodeURIComponent(this.draft.slug) + '/view',
          campaignTitle: this.draft.title,
          accent: this.campaignAccent,
          edit: this.canEditAmbassador ? () => this.editAmbassador.emit() : undefined,
          showAmounts: this.environment?.get(CampaignStateService).current.management?.modules?.ambassadors?.publicAmounts !== false,
          } : null;
        },
        campaignAccent: () => this.campaignAccent,
        ambassadorActionLabel: () => {
          this.publicActionRevision();
          return this.ambassadorActionLabel;
        },
        registrationOptions:()=>this.draft.registrationOptions
      }}, ...(this.archiveReadOnly ? [{provide: ARCHIVE_READ_ONLY,
        useValue:{...archiveCapabilities(new Set(), this.mobile.matches ? 'mobile' : 'desktop', () => {}), sharedPublicHost:true, pilotLayout:!!this.archiveView}}] : [])], this.parent);
      this.environment.get(CampaignStateService).replace(this.displayDocument());
      if (this.archiveReadOnly) {
        const archive = this.environment.get(CampaignStateService).current.content.stats;
        this.environment.get(PublicPartsService).heroNameHidden = archive['archiveSummaryTitleOnly'] === true;
      }
      const editor = this.environment.get(EditorService);
      editor.setDeviceOnly(this.device);
      editor.startPublicPage();
      // The shared finalizer stops amount clicks when checkout is disabled. In a donor
      // preview, register the isolated cart first and leave payment disabled throughout.
      if (this.mvpDevice && this.gadi) {
        this.environment.get(CampaignCartService).start();
        this.environment.get(CartStoreService).setPageAmbassador(this.ambassadorId,this.ambassador?.fullName);
      }
      this.environment.get(CampaignRenderFinalizerService).start();
      if (!this.archiveReadOnly && !this.frozenComparison && !this.mvpDevice) {
        this.environment.get(CampaignCartService).start();
        this.environment.get(RaceRegistrationService).start();
        const cart=this.environment.get(CartStoreService);
        cart.setPageAmbassador(this.ambassadorId, this.ambassador?.fullName);
        const cartKey=`hamonym-public-cart:${this.draft.id}`;
        try { const saved=JSON.parse(sessionStorage.getItem(cartKey)||'null'); if(Array.isArray(saved))cart.entries.set(saved); } catch {}
        effect(()=>{try{sessionStorage.setItem(cartKey,JSON.stringify(cart.entries()));}catch{}},{injector:this.environment});
        const resume = this.gadi && this.draft.id && !this.ambassadorRouteBlocked && this.draft.status === 'published'
          ? drawerReturn(this.draft.id) : undefined;
        if (resume && cart.entries().some(item => resume.entries.includes(item.uid))) {
          this.environment.get(CampaignCartService).open(true, resume.donor, undefined, resume.note);
        } else {
          this.maybeOpenRequestedJoin();
        }
        this.subscription = this.platform.draft$.subscribe(draft => this.updateLive(draft));
        this.requests.add(this.ambassadors.listPublic(this.draft.slug).subscribe({ next: items => {
          const modules = this.environment!.get(CampaignStateService).current.management.modules;
          if (modules?.ambassadors) modules.ambassadors.items = items.map(item => ({
            ...modules.ambassadors.items?.find((saved: any) => saved.id === item.id),
            id: item.id, name: item.fullName, ...(item.photoUrl ? { photo: item.photoUrl } : {}), target: item.goalAmount, raised: item.raisedTotal,
            url: `/campaigns/${encodeURIComponent(this.draft.slug)}/${encodeURIComponent(item.slug)}`
          }));
          editor.renderPublicPage();
        }, error: () => {} }));
      } else if (!this.archiveView) {
        const stats = this.environment.get(CampaignStateService).current.content.stats;
        Object.assign(stats, { raised:this.draft.currentAmount, donors:this.draft.supportersCount, goal:this.draft.targetAmount });
        if(this.gadi && this.ambassador)Object.assign(stats,this.personalMetrics(this.ambassador));
      }
      if (this.gadi && this.gadiMonthlyAllowed) this.monthly = !!this.gadiCart?.selectedLine()?.recurring;
      editor.renderPublicPage();
      this.rendered.set(true);
      if (!this.archiveReadOnly && !this.frozenComparison) {
        const state = this.environment.get(CampaignStateService);
        this.requests.add(this.portalSettings.publicSettings().subscribe({
          next: settings => {
            const document = state.current;
            // Existing Studio colors lack provenance. Preserve any saved color.
            if (!settings.revision || document.theme?.primary) return;
            document.theme = {...document.theme,
              primary: portalAccent(settings, campaignCategoryId(this.draft.category), this.draft.id ?? '')};
            editor.renderPublicPage();
          },
          error: () => { /* Portal settings do not block campaign rendering. */ },
        }));
      }
    } catch (error) { this.error = error instanceof Error ? error.message : 'טעינת הקמפיין נכשלה.'; }
  }

  ngOnChanges(changes: SimpleChanges): void {
    this.archiveView = this.archiveReadOnly && this.archiveLayout
      ? archivePresentation(this.draft, this.campaignAccent) : null;
    this.gadi = this.archiveReadOnly ? this.archiveView?.config ?? null : gadiDesign(this.draft);
    if (!this.environment) return;
    if (this.mvpDevice && this.gadi) {
      if(changes['ambassador'] || changes['ambassadorId'])this.environment.get(CartStoreService).setPageAmbassador(this.ambassadorId,this.ambassador?.fullName);
      const editor = this.environment.get(EditorService);
      editor.setDeviceOnly(this.device);
      this.environment.get(CampaignStateService).replace(this.displayDocument());
      editor.renderPublicPage();
      return;
    }
    if (changes['ambassador'] || changes['ambassadorId'] || changes['ambassadorRouteBlocked']) {
      this.environment.get(CartStoreService).setPageAmbassador(this.ambassadorId, this.ambassador?.fullName);
    }
    if (changes['draft'] && this.archiveReadOnly && this.draft.layout.simpleStudio) {
      // Archive inputs contain the updated read-only projection as protected assets arrive.
      this.environment.get(CampaignStateService).replace(this.displayDocument());
      this.environment.get(EditorService).renderPublicPage();
    } else if (changes['draft'] || (this.gadi && changes['ambassador'])) {
      this.updateLive(this.draft);
    }
    this.maybeOpenRequestedJoin();
    this.publicActionRevision.update(revision => revision + 1);
    this.environment.get(CampaignCardsService).refreshPublicActions();
  }

  private displayDocument(): Parameters<CampaignStateService['replace']>[0] {
    const copy = (this.gadi && !this.archiveReadOnly ? gadiProjection(this.draft,this.mvpClaims) : structuredClone(this.draft.layout.simpleStudio)) as Parameters<CampaignStateService['replace']>[0];
    if (this.archiveView) {
      // Keep the story, catalog, metrics and read-only capabilities from projectArchiveDocument.
      // The opening slot owns the title, media and identity, just as it does for live MVP.
      Object.assign(copy.visible, {hero:false, title:false, campaignInfo:false, donate:false, sticky:false});
      Object.assign(copy.content.hero, {splitEnabled:false, showOrgLogo:false});
      Object.assign(copy.content.header, {height:82, brandWidth:132, navGap:22,
        textColor:this.archiveView.config.ink, desktopNavStyle:'hamburger'});
    }
    if (!this.archiveReadOnly && copy.content?.campaignInfo) {
      copy.content.campaignInfo.endAt = this.draft.campaignLifecycle === 'ongoing' ? '' : (this.draft.endDateTime ?? '');
    }
    if(this.gadi && this.ambassador)Object.assign(copy.content.stats,this.personalMetrics(this.ambassador));
    normalizeCampaignDisplayContent(copy.content);
    return copy;
  }

  private maybeOpenRequestedJoin(): void {
    if (!this.joinRequested || !this.ambassadorLookupReady) return;
    this.joinRequested = false;
    this.openAmbassadorAction();
  }

  private account(action:string):void {
    if(action==='logout'){this.auth.logout(this.router.url);return;}
    const path=action==='login'?'/login':action==='register'?'/register':action==='donations'?'/my-donations':'/welcome';
    void this.router.navigate([path],{queryParams:{returnUrl:this.router.url}});
  }

  private get ambassadorActionLabel(): string | null {
    if (!this.ambassadorLookupReady || (!this.mvpDevice && this.draft.status !== 'published')) return null;
    if (this.gadi && this.myAmbassador && (!this.myAmbassador.id || !this.myAmbassador.slug))return null;
    if (this.myAmbassador) return this.myAmbassador.status === 'active' && this.myAmbassador.id !== this.ambassador?.id
      ? 'לדף השגריר שלי' : null;
    const ambassadors = this.environment?.get(CampaignStateService).current.management?.modules?.ambassadors;
    return ambassadors?.enabled === false || (this.gadi && ambassadors?.showJoin===false) ? null : 'הצטרפו כשגרירים';
  }

  private openAmbassadorAction(): void {
    if(this.mvpDevice){this.mvpSelect.emit('community');return;}
    if (!this.ambassadorLookupReady) return;
    if (this.gadi && (!this.ambassadorActionLabel || this.joining))return;
    if (this.myAmbassador?.slug) {
      if (this.myAmbassador.status === 'active' && this.myAmbassador.id !== this.ambassador?.id) {
        void this.router.navigate(['/campaigns', this.draft.slug, this.myAmbassador.slug]);
      }
      return;
    }
    if (this.draft.status === 'published' &&
        this.environment?.get(CampaignStateService).current.management?.modules?.ambassadors?.enabled !== false) {
      this.joining = true;
    }
  }

  private blockEndedDonation(): boolean {
    if (!donationEnded(this.draft)) return false;
    this.toast.show('info', CAMPAIGN_ENDED, '');
    return true;
  }

  get environmentAllowsGadiDock() {
    const parts = this.environment?.get(PublicPartsService);
    return parts?.deviceAllowed('donate') || (parts?.deviceAllowed('rewards') &&
      this.draft.offeringsEnabled && this.draft.offerings.length > 0);
  }

  get mobileAccent(): string {
    if (this.gadi) return this.gadi.cta;
    const doc = this.environment?.get(CampaignStateService).current;
    return doc?.theme?.primary || doc?.content?.donate?.bg || this.draft.layout.theme.primaryColor || this.campaignAccent;
  }

  get mobileDonation(): boolean {
    if (!(this.gadi ? this.gadiMobile : this.mobile.matches) || this.archiveReadOnly || this.frozenComparison || this.error ||
        this.ambassadorRouteBlocked || !this.checkoutContext || !this.environment) return false;
    const doc = this.environment.get(CampaignStateService).current;
    if (!doc || !mobileDonationAvailable(this.draft)) return false;
    const parts = this.environment.get(PublicPartsService);
    return doc.management?.campaignKind === 'simple' ||
      (doc.visible?.donate !== false && parts.deviceAllowed('donate')) ||
      (doc.visible?.rewards !== false && parts.deviceAllowed('rewards') && !!doc.content?.rewards?.items?.length);
  }

  previewDonation() {
    if (this.mvpDevice && this.gadi && !this.mvpEdit && !this.blockEndedDonation()) this.environment?.get(CampaignCartService).openMobileDonation();
  }
  openMobileDonation(): void {
    const env = this.environment;
    if (!env || !this.mobileDonation || this.joining || this.blockEndedDonation()) return;
    if (this.gadi && this.monthly) { this.openGadiCart(); return; }
    const doc = env.get(CampaignStateService).current;
    // The simple page collects donor details inline before handing off to the cart.
    if (doc.management?.campaignKind === 'simple') {
      this.donate();
      return;
    }
    if (!env.get(CartStoreService).entries().length &&
        (doc.visible?.donate === false || !env.get(PublicPartsService).deviceAllowed('donate'))) {
      this.navigate('rewards');
      return;
    }
    env.get(CampaignCartService).openMobileDonation();
  }

  private donate(fromAmbassadorCard = false):void {
    if (this.archiveReadOnly || this.blockEndedDonation()) return;
    if (!fromAmbassadorCard) this.environment?.get(CartStoreService).selectDonationAmbassador();
    if (this.gadi && this.environment && !this.ambassadorRouteBlocked) {
      this.environment.get(CampaignCartService).openMobileDonation();
      return;
    }
    const minimal=this.page.nativeElement.querySelector<HTMLElement>('[ham-simple-donation]');
    if(minimal){minimal.scrollIntoView({behavior:'smooth',block:'start'});return;}
    const box=this.page.nativeElement.querySelector<HTMLElement>('.donation-box');
    if(box){this.navigate('donationBox');if(!fromAmbassadorCard && this.environment!.get(CartStoreService).entries().length)this.environment!.get(CampaignCartService).open(false);else box.querySelector<HTMLButtonElement>('[data-donation-choice]')?.focus({preventScroll:true});}
    else if(this.environment!.get(CartStoreService).entries().length)this.environment!.get(CampaignCartService).open(false);
    else this.toast.show('info','בחירת סכום לתרומה','בחרו סכום באזור התרומה בקמפיין.');
  }

  private navigate(section:string):void {
    if(section==='donate'){this.donate();return;}
    const preview=this.page.nativeElement;
    if(this.environment!.get(CampaignStateService).current.visible?.[section]===false)return;
    if(!this.environment!.get(PublicPartsService).deviceAllowed(section))return;
    const mobileSection=this.gadi && section==='rewards' && this.gadiMobile ? 'story' : section;
    const tab=preview.querySelector<HTMLElement>(`[data-ham-mobile-tab="${mobileSection}"], [data-ham-panorama-tab="${section}"]`);
    tab?.click();
    requestAnimationFrame(()=>{
      const target=Array.from(preview.querySelectorAll<HTMLElement>(`[data-part="${section}"], [data-ham-mobile-panel="${section}"], [data-ham-panorama-panel="${section}"]`)).find(e=>e.getClientRects().length && getComputedStyle(e).display!=='none') || tab;
      if(!target)return;
      if(this.gadi && this.mvpDevice){
        target.scrollIntoView({block:'start',behavior:'instant'});
        return;
      }
      const header=preview.querySelector<HTMLElement>('[data-part="header"]');
      const sticky=header && ['sticky','fixed'].includes(getComputedStyle(header).position)?header.offsetHeight:0;
      window.scrollTo({top:Math.max(0,scrollY+target.getBoundingClientRect().top-sticky-12),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
    });
  }

  private async share(action:string):Promise<void> {
    if(this.draft.status!=='published'){this.toast.show('warning','הקמפיין עדיין לא פורסם');return;}
    const ambassador = this.ambassador ? '/' + encodeURIComponent(this.ambassador.slug) : '';
    // Same public application origin used by the existing ambassador API; never share a localhost/editor URL.
    const origin=['localhost','127.0.0.1'].includes(location.hostname)?'https://app.hamonym.com':location.origin;
    const url=`${origin}/campaigns/${encodeURIComponent(this.draft.slug)}${ambassador}`;
    const title=this.draft.title;
    const links:Record<string,string>={whatsapp:`https://wa.me/?text=${encodeURIComponent(title+' '+url)}`,facebook:`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`,telegram:`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(title)}`};
    try{
      if(links[action]){window.open(links[action],'_blank','noopener,noreferrer');return;}
      if(action==='native' && navigator.share){await navigator.share({title,url});return;}
      await navigator.clipboard.writeText(url);this.toast.show('success','הקישור הועתק');
    }catch(error){if((error as Error).name!=='AbortError')this.toast.show('error','לא ניתן לשתף את הקישור','אפשר להעתיק את כתובת הקמפיין מסרגל הכתובת.');}
  }

  ambassadorsChanged():void {
    this.ambassadorJoined.emit();
    this.toast.show('success','ההרשמה לשגרירות הושלמה');
    this.requests.add(this.ambassadors.listPublic(this.draft.slug).subscribe(items=>{
      const modules=this.environment!.get(CampaignStateService).current.management.modules;
      if(modules?.ambassadors)modules.ambassadors.items=items.map(item=>({id:item.id,name:item.fullName,photo:item.photoUrl,target:item.goalAmount,raised:item.raisedTotal,url:`/campaigns/${this.draft.slug}/${item.slug}`}));
      this.environment!.get(EditorService).renderPublicPage();
    }));
  }

  private personalMetrics(person:Ambassador){
    return {raised:person.raisedTotal,goal:person.goalAmount??0,donors:person.donorCount};
  }
  private inventoryRevision=0;
  @Input() mvpClaims?:ReadonlyMap<string,number>;
  private updateLive(draft: CampaignDraft): void {
    if (this.frozenComparison || this.archiveReadOnly || !this.environment || draft.id !== this.draft.id) return;
    const live = JSON.stringify([draft.currentAmount, draft.supportersCount, draft.targetAmount, draft.endDate,
      this.gadi && this.ambassador ? [this.ambassador.id,this.ambassador.raisedTotal,this.ambassador.goalAmount,this.ambassador.donorCount] : null]);
    if (live === this.lastLive) return;
    this.lastLive = live;
    const document = this.environment.get(CampaignStateService).current;
    // Presentation stays in the saved document; only authoritative live business counters are projected.
    const end = draft.endDate ? Date.parse(draft.endDate) : NaN;
    Object.assign(document.content.stats, { raised: draft.currentAmount || 0, donors: draft.supportersCount || 0,
      goal: draft.targetAmount, meterDays: Number.isFinite(end) ? Math.max(0, Math.ceil((end - Date.now()) / 86400000)) : null });
    if(this.gadi && this.ambassador)Object.assign(document.content.stats,this.personalMetrics(this.ambassador));
    const revision=++this.inventoryRevision;
    for(const item of document.content.rewards?.items || []){
      const reward=draft.offerings.find(row=>row.id===item.businessId);
      if(reward){item.amount=reward.minimumAmount;item.stockEnabled=reward.stock!==null;item.quantity=this.gadi ? 0 : (reward.stock ?? 0);}
    }
    if (draft.offerings.some(reward => reward.stock != null)) this.requests.add(this.donations.getRewardCounts(draft.slug).subscribe({next:counts=>{
      if(this.gadi && revision!==this.inventoryRevision)return;
      for(const item of document.content.rewards?.items || []){
        const reward=draft.offerings.find(row=>row.id===item.businessId);
        if(reward?.stock!==null && reward?.stock!==undefined)item.quantity=Math.max(0,reward.stock-(counts[reward.id]||0));
      }
      this.environment?.get(EditorService).renderPublicPage();
    },error:()=>{}}));
    this.environment.get(EditorService).renderPublicPage();
    this.requests.add(this.donations.getDonors(draft.slug).subscribe({ next: result => {
      if (document.management.modules?.donors) document.management.modules.donors.items = result.donors.map(donor => ({
        name: donor.name, amount: donor.amount, isAnonymous: donor.isAnonymous,
        donatedAt: donor.completedAt, dedication: donor.isAnonymous ? '' : donor.note || '',
        ambassadorName: donor.isAnonymous ? undefined : donor.ambassadorName
      }));
      this.environment?.get(EditorService).renderPublicPage();
    }, error: () => {} }));
  }

  @HostListener('window:resize') resized(): void {
    if (!this.environment) return;
    const editor = this.environment.get(EditorService);
    const device = this.device;
    if (editor.device() !== device) { editor.setDeviceOnly(device); editor.renderPublicPage(); }
    else editor.syncDonationCtas();
  }

  private loadPayment(): Promise<ReturnType<SimpleStudioCheckoutService['paymentAdapter']>> {
    return this.paymentLoading ??= import('./simple-studio-checkout.service').then(({ SimpleStudioCheckoutService }) => {
      if (this.destroyed || !this.checkoutContext) throw new Error('Checkout closed');
      return this.payment = this.parent.get(SimpleStudioCheckoutService).paymentAdapter(this.checkoutContext);
    }).catch(error => {
      this.paymentLoading = undefined;
      throw error;
    });
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.finishStyles?.();
    this.subscription?.unsubscribe();
    this.requests.unsubscribe();
    this.payment?.destroy();
    this.environment?.destroy();
    this.sheet?.remove();
    this.session?.end();
  }
}

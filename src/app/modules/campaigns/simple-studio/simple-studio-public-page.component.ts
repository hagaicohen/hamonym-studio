import { mobileDonationAvailable, donationEnded, CAMPAIGN_ENDED } from '../shared/mobile-donation';
import { CampaignMobileActionsComponent } from './vendor-v462/public-header/campaign-mobile-actions.component';
import { PUBLIC_CONTACT } from './vendor-v462/wizard/manager-session';
import { STUDIO_DONATION_FOCUS } from './vendor-v462/public-page/parts/public-page.component';
import { STUDIO_AMBASSADOR_COUNT } from '../utils/ambassador-count';
import { ARCHIVE_READ_ONLY, archiveCapabilities } from './archive-capabilities';
import { AfterViewInit, Component, ElementRef, EnvironmentInjector, EventEmitter, HostListener, Input, Output, OnChanges, OnDestroy, SimpleChanges, ViewChild, ViewEncapsulation, createEnvironmentInjector, inject, effect, input, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { CurrentContextService } from '../../../core/services/current-context.service';
import { PlatformService } from '../../platform/services/platform.service';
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
  imports: [CampaignMobileActionsComponent, CampaignPendingComponent, CampaignJoinDialogComponent],
  template: `@if (!rendered() && !error && !frozenComparison) { <app-campaign-pending /> }
    <div id="preview" [hidden]="!!error" [attr.data-archive-review]="archiveReadOnly ? '' : null" #page dir="rtl" [attr.inert]="ambassadorRouteBlocked ? '' : null" [style.--ham-campaign-accent]="campaignAccent" data-renderer="simple-studio-v462"></div>
    @if (rendered() && mobileDonation && !joining) {
      @if (reviewingDock) {
        <span class="b1-review-note" role="status">מצב קבלה למנהל · הסמלים להמחשה בלבד</span>
      }
      <div ham-campaign-mobile-actions [accent]="mobileAccent"
           [verifiedMarks]="reviewingDock ? reviewMarks : []"
           (donate)="openMobileDonation()"></div>
    }
    @if (joining) { @defer (on immediate) { <app-campaign-join-dialog (closed)="joining=false" (joined)="ambassadorsChanged()" /> } }
    @if (error) { <p role="alert">{{ error }}</p> }`,
  styles: [`
    app-simple-studio-public-page .b1-review-note {
      position: fixed; bottom: var(--ham-bar-space, calc(88px + env(safe-area-inset-bottom, 0px)));
      inset-inline: 0; width: fit-content; margin: auto; padding: 3px 9px;
      background: #fff; color: #24343c; font-size: 12px; z-index: 1210; pointer-events: none;
    }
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
  readonly showCardcomTrust = input(false);
  @Input() frozenComparison = false;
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
      if (!this.archiveReadOnly) {
        this.checkoutContext={draft:this.draft,amount:0};
      }
      this.environment = createEnvironmentInjector([...STUDIO_SERVICES,
        { provide: PUBLIC_CONTACT, useValue: (revision:string) =>
          revision && revision === (this.draft.layout.simpleStudio as any)?.management?.managerRevision
            ? this.draft.managerContact ?? {} : {} }, { provide: STUDIO_DONATION_FOCUS, useValue: () => this.draft.studioDesignEnabled === true && !this.archiveReadOnly }, {
        provide: STUDIO_AMBASSADOR_COUNT,
        useValue: () => this.archiveReadOnly || this.ambassador ? undefined : this.draft.ambassadorCount,
      }, ...(this.archiveReadOnly ? [] : [{
        provide: STUDIO_CHECKOUT, useValue: { submit: async (...args: Parameters<ReturnType<SimpleStudioCheckoutService['paymentAdapter']>['submit']>) => (await this.loadPayment()).submit(...args), enabled: () => this.draft.status === 'published' && !this.ambassadorRouteBlocked, showCardcomTrust: () => this.showCardcomTrust() }
      }]), {provide: STUDIO_PUBLIC_ACTIONS, useValue: {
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
        useValue:{...archiveCapabilities(new Set(), this.mobile.matches ? 'mobile' : 'desktop', () => {}), sharedPublicHost:true}}] : [])], this.parent);
      this.environment.get(CampaignStateService).replace(this.displayDocument());
      if (this.archiveReadOnly) {
        const archive = this.environment.get(CampaignStateService).current.content.stats;
        this.environment.get(PublicPartsService).heroNameHidden = archive['archiveSummaryTitleOnly'] === true;
      }
      const editor = this.environment.get(EditorService);
      editor.setDeviceOnly(this.mobile.matches ? 'mobile' : 'desktop');
      editor.startPublicPage();
      this.environment.get(CampaignRenderFinalizerService).start();
      if (!this.archiveReadOnly && !this.frozenComparison) {
        this.environment.get(CampaignCartService).start();
        this.environment.get(RaceRegistrationService).start();
        const cart=this.environment.get(CartStoreService);
        cart.setPageAmbassador(this.ambassadorId, this.ambassador?.fullName);
        const cartKey=`hamonym-public-cart:${this.draft.id}`;
        try { const saved=JSON.parse(sessionStorage.getItem(cartKey)||'null'); if(Array.isArray(saved))cart.entries.set(saved); } catch {}
        effect(()=>{try{sessionStorage.setItem(cartKey,JSON.stringify(cart.entries()));}catch{}},{injector:this.environment});
        this.maybeOpenRequestedJoin();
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
      } else {
        const stats = this.environment.get(CampaignStateService).current.content.stats;
        Object.assign(stats, { raised:this.draft.currentAmount, donors:this.draft.supportersCount, goal:this.draft.targetAmount });
      }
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
    if (changes['draft']) {
      this.reviewCampaignId.set(this.draft?.slug === 'JERUSALEM' ? this.draft.id ?? null : null);
    }
    if (!this.environment) return;
    if (changes['ambassador'] || changes['ambassadorId'] || changes['ambassadorRouteBlocked']) {
      this.environment.get(CartStoreService).setPageAmbassador(this.ambassadorId, this.ambassador?.fullName);
    }
    if (changes['draft'] && this.archiveReadOnly && this.draft.layout.simpleStudio) {
      // Archive inputs contain the updated read-only projection as protected assets arrive.
      this.environment.get(CampaignStateService).replace(this.displayDocument());
      this.environment.get(EditorService).renderPublicPage();
    } else if (changes['draft']) {
      this.updateLive(this.draft);
    }
    this.maybeOpenRequestedJoin();
    this.publicActionRevision.update(revision => revision + 1);
    this.environment.get(CampaignCardsService).refreshPublicActions();
  }

  private displayDocument(): Parameters<CampaignStateService['replace']>[0] {
    const copy = structuredClone(this.draft.layout.simpleStudio) as Parameters<CampaignStateService['replace']>[0];
    if (!this.archiveReadOnly && copy.content?.campaignInfo) {
      copy.content.campaignInfo.endAt = this.draft.campaignLifecycle === 'ongoing' ? '' : (this.draft.endDateTime ?? '');
    }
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
    if (!this.ambassadorLookupReady || this.draft.status !== 'published') return null;
    if (this.myAmbassador) return this.myAmbassador.status === 'active' && this.myAmbassador.id !== this.ambassador?.id
      ? 'לדף השגריר שלי' : null;
    const ambassadors = this.environment?.get(CampaignStateService).current.management?.modules?.ambassadors;
    return ambassadors?.enabled === false ? null : 'הצטרפו כשגרירים';
  }

  private openAmbassadorAction(): void {
    if (!this.ambassadorLookupReady) return;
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

  // Design samples only. Never feed these into checkout or terminal capabilities.
  readonly reviewMarks = [
    { method: 'paypal', label: 'PayPal', src: '/b1-review/paypal.svg' },
    { method: 'apple_pay', label: 'Apple Pay', src: '/b1-review/apple_pay.svg' },
    { method: 'google_pay', label: 'Google Pay', src: '/b1-review/google_pay.svg' },
    { method: 'card', label: 'כרטיס אשראי', src: '/b1-review/card.svg' },
    { method: 'bit', label: 'bit', src: '/b1-review/bit.svg' },
  ] as const;
  private readonly reviewQuery = toSignal(inject(ActivatedRoute).queryParamMap);
  private readonly admin = inject(CurrentContextService);
  private readonly reviewCampaignId = signal<string | null>(null);
  private readonly reviewGrant = signal<{ id: string; userId: number } | null>(null);

  private get requestedReview() {
    return this.reviewQuery()?.get('review') === 'b1' && this.admin.adminMode() &&
      !this.admin.impersonating() && this.admin.hasPlatformSection('campaigns');
  }

  constructor() {
    effect(cleanup => {
      this.reviewGrant.set(null);
      const id = this.reviewCampaignId();
      const user = this.auth.currentUser();
      if (!id || !user || !this.requestedReview) return;
      const token = this.auth.getToken();
      if (!token) return;
      // The URL and local admin flags alone never authorize the display.
      const request = this.parent.get(PlatformService).getCampaign(id).subscribe({
        next: result => {
          if (result?.campaign?.id === id && result.campaign.slug === 'JERUSALEM' &&
              this.auth.getToken() === token) {
            this.reviewGrant.set({ id, userId: user.id });
          }
        },
        error: () => this.reviewGrant.set(null),
      });
      cleanup(() => request.unsubscribe());
    }, { allowSignalWrites: true });
  }

  get reviewingDock(): boolean {
    const grant = this.reviewGrant();
    return !!grant && this.requestedReview && this.draft.slug === 'JERUSALEM' &&
      grant.id === this.draft.id && grant.userId === this.auth.currentUser()?.id;
  }

  get mobileAccent(): string {
    const doc = this.environment?.get(CampaignStateService).current;
    return doc?.theme?.primary || doc?.content?.donate?.bg || this.draft.layout.theme.primaryColor || this.campaignAccent;
  }

  get mobileDonation(): boolean {
    if (!this.mobile.matches || this.archiveReadOnly || this.frozenComparison || this.error ||
        this.ambassadorRouteBlocked || !this.checkoutContext || !this.environment) return false;
    const doc = this.environment.get(CampaignStateService).current;
    if (!doc || !mobileDonationAvailable(this.draft)) return false;
    const parts = this.environment.get(PublicPartsService);
    return doc.management?.campaignKind === 'simple' ||
      (doc.visible?.donate !== false && parts.deviceAllowed('donate')) ||
      (doc.visible?.rewards !== false && parts.deviceAllowed('rewards') && !!doc.content?.rewards?.items?.length);
  }

  openMobileDonation(): void {
    if (this.reviewingDock) {
      this.toast.show('info', 'מצב קבלה בלבד', 'הסירו את מצב הקבלה כדי לחזור לתרומה רגילה.');
      return;
    }
    const env = this.environment;
    if (!env || !this.mobileDonation || this.joining || this.blockEndedDonation()) return;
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
    const tab=preview.querySelector<HTMLElement>(`[data-ham-mobile-tab="${section}"], [data-ham-panorama-tab="${section}"]`);
    tab?.click();
    requestAnimationFrame(()=>{
      const target=Array.from(preview.querySelectorAll<HTMLElement>(`[data-part="${section}"], [data-ham-mobile-panel="${section}"], [data-ham-panorama-panel="${section}"]`)).find(e=>e.getClientRects().length && getComputedStyle(e).display!=='none') || tab;
      if(!target)return;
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

  private updateLive(draft: CampaignDraft): void {
    if (this.frozenComparison || this.archiveReadOnly || !this.environment || draft.id !== this.draft.id) return;
    const live = JSON.stringify([draft.currentAmount, draft.supportersCount, draft.targetAmount, draft.endDate]);
    if (live === this.lastLive) return;
    this.lastLive = live;
    const document = this.environment.get(CampaignStateService).current;
    // Presentation stays in the saved document; only authoritative live business counters are projected.
    const end = draft.endDate ? Date.parse(draft.endDate) : NaN;
    Object.assign(document.content.stats, { raised: draft.currentAmount || 0, donors: draft.supportersCount || 0,
      goal: draft.targetAmount, meterDays: Number.isFinite(end) ? Math.max(0, Math.ceil((end - Date.now()) / 86400000)) : null });
    for(const item of document.content.rewards?.items || []){
      const reward=draft.offerings.find(row=>row.id===item.businessId);
      if(reward){item.amount=reward.minimumAmount;item.stockEnabled=reward.stock!==null;item.quantity=reward.stock ?? 0;}
    }
    if (draft.offerings.some(reward => reward.stock != null)) this.requests.add(this.donations.getRewardCounts(draft.slug).subscribe({next:counts=>{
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
    const device = this.mobile.matches ? 'mobile' : 'desktop';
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

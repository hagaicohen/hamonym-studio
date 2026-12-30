import archiveLayoutConfig from '../../../../../public/archive-layout.json';
import { PlatformFooterComponent } from '../../../shared/ui/platform-footer.component';
import { CAMPAIGN_INITIAL_LOAD_TIMEOUT_MS, CampaignPendingComponent } from '../../../core/ui/campaign-loading.component';
import { setCampaignPageMetadata } from '../../../shared/utils/campaign-page-metadata';
import { Meta, Title } from '@angular/platform-browser';
import { campaignDisplayText, normalizeCampaignDisplayContent } from '../../../shared/utils/campaign-display-text';
import { applyHistoricalHeroFacts } from './historical-hero-facts';
import { HttpClient } from '@angular/common/http';
import { Component, SecurityContext, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { DomSanitizer } from '@angular/platform-browser';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, map, of, startWith, switchMap, timeout } from 'rxjs';
import { PUBLIC_ARCHIVE_CARDS, publicArchiveAccent } from '../../onboarding/pages/portal-home/portal-public-archive';
import { defaultPortalSettings } from '../../onboarding/pages/portal-home/portal-settings.service';
import { CampaignApiService } from '../services/campaign-api.service';
import type { ArchiveDetail, ConvertedArchivePreview } from './archive-api.service';
import { CampaignPublicPageComponent } from '../pages/campaign-public-page/campaign-public-page.component';
import { CampaignStudioStateService } from '../services/campaign-studio-state.service';
import { archivePresentation, pilotCandidate, useArchiveLayout } from './public-archive-layout';
import { projectArchiveDocument } from './shared-archive-preview';
import { SimpleStudioPublicPageComponent } from './simple-studio-public-page.component';
import { resolveVideoSource } from './vendor-v462/media/video-source';

interface PublicArchivePageFile {
  version: 1;
  approvalReference: string;
  studio: Pick<ConvertedArchivePreview, 'document'|'bindings'|'rewards'|'historicalSupportAmounts'|'partners'>;
  metrics: ArchiveDetail['approvedMetrics'];
  media: {role:string; ordinal:number; file:string}[];
  attributes?: {location?:string; manager?:string; organizationManager?:string};
  embeds?: {role:string; ordinal:number; url:string}[];
}

@Component({
  standalone:true, providers:[CampaignStudioStateService], imports:[CampaignPublicPageComponent,PlatformFooterComponent,SimpleStudioPublicPageComponent,RouterLink,CampaignPendingComponent],
  styles: `:host { display:flex; flex:1 0 auto; flex-direction:column; } .with-platform-footer { display:flex; flex:1 0 auto; flex-direction:column; } app-platform-footer { margin-block-start:auto; }`,
  template: `
    @let current = view();
    @if (current && current.pilot) {
      @for (version of [current]; track version) {
        <app-campaign-public-page [endedCampaign]="version.draft" />
      }
    } @else {
    <div class="campaign-page-frame campaign-page-frame--archive with-platform-footer">
    @if (view(); as campaign) {
      @for (version of [campaign]; track version) {
        <app-simple-studio-public-page [draft]="version.draft" [archiveReadOnly]="true" />
      }
    } @else if (view() === null) {
      <main dir="rtl"><p role="alert">לא ניתן לטעון את הקמפיין. יש לרענן את הדף או לחזור לדף הבית.</p><a routerLink="/">לדף הבית</a></main>
    } @else {
      <app-campaign-pending />
    }
    @if (view() !== undefined) { <app-platform-footer /> }
    </div>
    }
  `,
})
export class LocalPublicArchiveComponent {
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  private readonly http = inject(HttpClient);
  private readonly api = inject(CampaignApiService);
  private readonly sanitizer = inject(DomSanitizer);
  readonly view = toSignal(inject(ActivatedRoute).paramMap.pipe(switchMap(params => {
    const slug = params.get('slug') ?? '';
    if (!/^[a-z0-9-]+$/.test(slug)) return of(null);
    const canonical = '/archive/' + slug;
    const card = PUBLIC_ARCHIVE_CARDS.find(entry => entry.storyPath === canonical && !!entry.approvalReference);
    if (!card) return of(null);
    const base = '/portal/archive-pages/' + slug + '/';
    const color = publicArchiveAccent(card, {...defaultPortalSettings(), categories:[]});
    return this.http.get<PublicArchivePageFile>(base + 'page.json').pipe(
      timeout(CAMPAIGN_INITIAL_LOAD_TIMEOUT_MS),
      map(file => {
        if (file.version !== 1 || file.approvalReference !== card.approvalReference) return null;
        const urls = new Map(file.media
          .filter(asset => /^[a-z0-9_-]+\.(?:webp|avif|mp4|webm)$/.test(asset.file))
          .map(asset => [asset.role + ':' + asset.ordinal,new URL(base + asset.file,location.origin).href]));
        for (const embed of file.embeds ?? []) {
          const source = resolveVideoSource(embed.url);
          if (source && source.kind !== 'file') urls.set(embed.role + ':' + embed.ordinal,source.url);
        }
        const {document,rewards,historicalSupportAmounts,partners} = file.studio;
        const bindings = Object.fromEntries(Object.entries(file.studio.bindings)
          .filter(([,binding]) => binding.reviewStatus === 'approved')
          .map(([handle,{role,ordinal}]) => [handle,{role,ordinal,reviewStatus:'approved' as const}]));
        const title = campaignDisplayText(card.title);
        const description = campaignDisplayText(card.description);
        setCampaignPageMetadata(this.title,this.meta,title,description);
        const page: ArchiveDetail = {
          kind:'archive',status:'ended',canonical,title,excerpt:description,
          approvedMetrics:file.metrics,organizations:[],
          presentation:{template:document.template,content:{hero:{subtitle:''},story:{blocks:[]}},media:[]},
          convertedPreview:{
            document,bindings,rewards,historicalSupportAmounts,partners,reviewStatus:'approved',unified:true,
            sharedHistoricalPresentation:true,useSharedRewardsShortcut:true,
          },
        };
        const projection = projectArchiveDocument(page,urls,text => this.sanitizer.sanitize(SecurityContext.HTML,text) ?? '');
        const fact = (value: string | null | undefined) => ({sourceValue:value ?? null,manualValue:null,proposal:null});
        const common = document.content['campaignInfo'] ?? {};
        const organizationManager = file.attributes?.organizationManager;
        applyHistoricalHeroFacts(projection.document,{
          organizer:fact(card.organizer), category:fact(card.category),
          location:fact(file.attributes?.location ?? (common['showLocation'] ? common['location'] as string : null)),
          manager:fact(file.attributes?.manager ?? (common['showManager'] ? common['manager'] as string : null)),
          ...(organizationManager ? {organizationManager:{name:organizationManager,verified:true,approvedForDisplay:true}} : {}),
          showCatalogStrip:true,
        });
        projection.document.theme = {...projection.document.theme,primary:color};
        normalizeCampaignDisplayContent(projection.document.content);
        const draft = this.api.sharedArchiveDraft('archive:' + card.id,title,description,projection.document);
        // Ship the switch atomically with its renderer. A second request previously
        // could cause an unrelated fallback on slow connections.
        const pilot = !projection.missingMedia && pilotCandidate(card, projection.document) &&
          useArchiveLayout(card, archiveLayoutConfig);
        return {draft:pilot ? archivePresentation(draft) : draft, pilot};
      }),
      catchError(() => of(null)),
      startWith(undefined),
    );
  })));
}

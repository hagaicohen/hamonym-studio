import { DecimalPipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { Component, Input, inject } from '@angular/core';
import { Ambassador } from '../../services/ambassador.service';
import { FundraisingMeterComponent } from './fundraising-meter.component';

@Component({
  selector: 'app-public-ambassador-panel',
  standalone: true,
  imports: [DecimalPipe, FundraisingMeterComponent, RouterLink],
  host: { '[class.dynamic-hero]': 'dynamicHero' },
  template: `
    <ng-template #dynamicMeter let-meter>
      <div class="personal-values">
        <div>
          <small>עד כה גויסו דרכי</small>
          <bdi class="personal-money" dir="ltr" aria-hidden="true"><span>₪</span>{{ meter.displayed() | number:'1.0-0' }}</bdi>
          <span class="personal-accessible">{{ meter.raised | number:'1.0-0' }} שקלים</span>
        </div>
        @if (meter.goal > 0) {
          <div><small>יעד אישי</small><strong><bdi dir="ltr">₪{{ meter.goal | number:'1.0-0' }}</bdi></strong></div>
        }
      </div>
      @if (meter.goal > 0) {
        <progress class="personal-progress" [value]="meter.fill" max="100" aria-label="התקדמות בגיוס האישי"></progress>
      }
      @if (meter.goal > 0 || ambassador.donorCount != null) {
        <div class="personal-meta">
          @if (meter.goal > 0) { <span>{{ meter.finalPercent | number:'1.0-0' }}% מהיעד האישי</span> }
          @if (ambassador.donorCount != null) { <span>{{ ambassador.donorCount | number }} תורמים</span> }
        </div>
      }
    </ng-template>
    <section aria-label="שגריר הקמפיין">
      <div class="identity">
        @if (ambassador.photoUrl || ambassador.accountPhotoUrl; as photo) {
          <img [src]="photo" alt="" />
        } @else { <span class="initials" aria-hidden="true">{{ initials }}</span> }
        <div class="bio">
          <h2>{{ ambassador.fullName }}</h2>
          <small>{{ dynamicHero ? 'שגריר הקמפיין' : ambassador.personalTitle || 'שגריר הקמפיין' }}</small>
          @if (dynamicHero && ambassador.personalTitle) { <small class="personal-title">{{ ambassador.personalTitle }}</small> }
          @if (personalMessage; as message) { <p>{{ message }}</p> }
          @else if (!dynamicHero) { <p>בואו לתרום דרכי ולעזור לנו להגיע ליעד!</p> }
        </div>
      </div>
      @if (showAmounts) {
        <app-fundraising-meter class="personal-stats" [raised]="ambassador.raisedTotal"
          [goal]="ambassador.goalAmount || 0" [personalDonorCount]="ambassador.donorCount"
          [presentation]="dynamicHero ? dynamicMeter : undefined" personal />
      }
      <div class="actions">
        <a class="campaign-link" [routerLink]="campaignRoute"><span aria-hidden="true">←</span> לדף הקמפיין הראשי</a>
        @if (editAction) { <button type="button" (click)="editAction()"><span aria-hidden="true">✎</span> עריכת הדף שלי</button> }
      </div>
    </section>
  `,
  styles: [`
    :host { display:block; inline-size:100%; min-inline-size:0; box-sizing:border-box; margin-block-start:12px; }
    section {
      display:grid; grid-template-columns:minmax(0,1.1fr) minmax(0,1.25fr) minmax(100px,.6fr); gap:18px;
      align-items:center; padding:18px 20px; background:#fff; color:#1b292e;
      border:1px solid #dce5df; border-radius:12px;
    }
    section:not(:has(.personal-stats)) { grid-template-columns:minmax(0,1fr) auto; }
    .identity { display:flex; align-items:flex-start; gap:10px; min-width:0; overflow-wrap:anywhere; }
    img,.initials { width:56px; height:56px; flex:none; object-fit:cover; border-radius:50%; }
    .initials { display:grid; place-items:center; color:var(--fundraising-accent,currentColor); background:color-mix(in srgb,var(--fundraising-accent,currentColor) 10%,white); }
    h2 { margin:0 0 3px; font-size:18px; line-height:1.3; font-weight:800; }
    small { font-size:12px; color:#526761; }
    p { margin:4px 0 0; font-size:13px; line-height:1.5; }
    .personal-stats { min-width:0; border-inline-start:1px solid #dce5df; padding-inline-start:16px; }
    .actions { display:flex; flex-direction:column; align-items:stretch; gap:8px; min-width:0; text-align:center; }
    .campaign-link {
      border:1px solid color-mix(in srgb,var(--fundraising-accent,currentColor) 50%,white);
      border-radius:7px; color:var(--fundraising-accent,currentColor); font-size:12px;
      padding:8px; text-decoration:none; line-height:1.3;
    }
    button { border:0; border-radius:5px; background:none; color:#526761; font:inherit; font-size:12px; cursor:pointer; padding:3px; }
    @media(max-width:767px) {
      :host(:not(.dynamic-hero)) section,:host(:not(.dynamic-hero)) section:not(:has(.personal-stats)) { grid-template-columns:minmax(0,1fr); gap:14px; padding:16px; }
      :host(:not(.dynamic-hero)) .personal-stats { border-inline-start:0; padding-inline-start:0; }
      :host(:not(.dynamic-hero)) :is(.personal-stats,.actions) { border-block-start:1px solid #dce5df; padding-block-start:12px; }
      :host(:not(.dynamic-hero)) .actions { flex-direction:row; justify-content:space-between; align-items:center; flex-wrap:wrap; }
    }
    :host(.dynamic-hero) { container-type:inline-size; }
    :host(.dynamic-hero) section { gap:24px; padding:17px 18px; border-color:#e1e5e1; border-radius:10px; }
    :host(.dynamic-hero) section:has(.personal-stats) {
      grid-template-columns:minmax(0,1fr) minmax(240px,42%) auto;
    }
    :host(.dynamic-hero) .identity { align-items:center; }
    :host(.dynamic-hero) :is(img,.initials) { width:58px; height:58px; }
    .personal-title { display:block; }
    :host(.dynamic-hero) .personal-stats { padding-inline-start:18px; }
    :host(.dynamic-hero) .actions { gap:7px; }
    :host(.dynamic-hero) .actions button { font-size:11px; padding:6px; }
    .personal-values,.personal-meta { display:flex; justify-content:space-between; align-items:end; gap:8px; flex-wrap:wrap; }
    .personal-values small { display:block; color:#737872; }
    .personal-values bdi { white-space:nowrap; }
    .personal-money { font-size:28px; font-weight:850; color:var(--fundraising-accent,currentColor); }
    .personal-money span { font-size:.62em; margin-inline-end:.12em; }
    .personal-meta { font-size:12px; color:#737872; }
    .personal-progress { width:100%; height:7px; appearance:none; border:0; border-radius:99px; overflow:hidden; background:#dce8e3; }
    .personal-progress::-webkit-progress-bar { background:#dce8e3; }
    .personal-progress::-webkit-progress-value { background:var(--fundraising-accent,#21695f); }
    .personal-progress::-moz-progress-bar { background:var(--fundraising-accent,#21695f); }
    .personal-accessible { position:absolute; inline-size:1px; block-size:1px; overflow:hidden; clip-path:inset(50%); }
    @container (max-width:570px) {
      :host(.dynamic-hero) section:is(:has(.personal-stats),:not(:has(.personal-stats))) {
        grid-template-columns:minmax(0,1fr); gap:12px; padding:13px;
      }
      :host(.dynamic-hero) .personal-stats { border-inline-start:0; padding-inline-start:0; border-block-start:1px solid #e1e5e1; padding-block-start:10px; }
      :host(.dynamic-hero) .actions { flex-direction:row; justify-content:space-between; align-items:center; flex-wrap:wrap; }
    }
    :host(.compact) section { gap:10px; padding:12px; }
    :host(.compact) img, :host(.compact) .initials { width:36px; height:36px; }
  `],
})
export class PublicAmbassadorPanelComponent {
  @Input({required:true}) ambassador!: Ambassador;
  @Input({required:true}) campaignUrl!: string;
  private readonly router = inject(Router);
  get campaignRoute() { return this.router.parseUrl(this.campaignUrl); }
  @Input() showAmounts = true;
  @Input() dynamicHero = false;
  @Input() editAction?: () => void;
  get personalMessage(): string { return this.ambassador.personalMessage?.trim() ?? ''; }
  get initials(): string {
    return this.ambassador.fullName.trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0] || '').join('');
  }
}

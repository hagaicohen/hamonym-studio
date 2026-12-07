import { ChangeDetectionStrategy, Component } from '@angular/core';
import { CARDCOM_LOGO } from '../../modules/campaigns/simple-studio/vendor-v462/public-page/parts/cardcom-logo';

@Component({
  selector: 'app-cardcom-trust',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
      <rect x="5" y="10" width="14" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </svg>
    <span>הסליקה המאובטחת מתבצעת באמצעות</span>
    <img [src]="logo" alt="CardCom" width="64" height="19">
  `,
  styles: `
    :host { display:flex; align-items:center; justify-content:center; gap:6px; color:#65727a; font-size:11px; line-height:1.5; }
    :host(.below-donation-action) { margin-block-start:8px; }
    svg { width:12px; height:12px; flex:none; }
    img { width:64px; height:19px; object-fit:contain; mix-blend-mode:multiply; flex:none; }
    @media (min-width:768px) { img { width:76.8px; height:22.8px; } }
  `,
})
export class CardcomTrustComponent {
  protected readonly logo = CARDCOM_LOGO;
}

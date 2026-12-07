import { Component } from '@angular/core';
import { PlatformTopStripComponent } from '../layout/platform-top-strip/platform-top-strip.component';

@Component({
  selector: 'app-campaign-loading',
  standalone: true,
  imports: [PlatformTopStripComponent],
  template: `
    <app-platform-top-strip />
    <section class="campaign-placeholder" aria-busy="true" aria-label="טוען קמפיין">
      <div class="intro"></div>
      <div class="line"></div>
      <div class="line short"></div>
    </section>
  `,
  styles: [`
    :host { display:block; }
    .campaign-placeholder { max-width:1200px; margin:0 auto; padding:1rem; }
    .intro, .line { background:#f1f2f5; border-radius:.5rem; }
    .intro { min-height:clamp(12rem, 30vw, 21rem); margin-bottom:1rem; }
    .line { width:60%; height:.75rem; margin-bottom:.6rem; }
    .line.short { width:38%; }
  `],
})
export class CampaignLoadingComponent {}

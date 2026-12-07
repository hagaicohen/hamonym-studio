import { Component, input } from '@angular/core';

@Component({
  selector: 'app-campaign-loading',
  standalone: true,
  template: `
    <div class="campaign-page-frame campaign-opening" [class.campaign-page-frame--archive]="archive()" dir="rtl">
      <header class="campaign-opening-header">
        <a class="campaign-opening-brand" href="/" aria-label="המונים, דף הבית">
          <img src="/campaign-wordmark.svg" alt="" width="258" height="80">
          <span aria-hidden="true">גיוס כספים למטרות טובות</span>
        </a>
      </header>
      <section class="campaign-opening-content" aria-busy="true" aria-label="טוען קמפיין">
        <div></div><div></div><div></div>
      </section>
    </div>
  `,
})
export class CampaignLoadingComponent {
  readonly archive = input(false);
}

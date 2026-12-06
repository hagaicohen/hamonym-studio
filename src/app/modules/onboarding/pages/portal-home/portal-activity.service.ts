import { Injectable, inject } from '@angular/core';
import { finalize, shareReplay } from 'rxjs';
import { CampaignApiService } from '../../../campaigns/services/campaign-api.service';

@Injectable({providedIn:'root'})
export class PortalActivityService {
  private readonly api = inject(CampaignApiService);
  private inFlight?: ReturnType<CampaignApiService['discover']>;

  discover(): ReturnType<CampaignApiService['discover']> {
    if (this.inFlight) return this.inFlight;
    const request = this.api.discover({sortBy:'newest',limit:50}).pipe(
        finalize(() => { this.inFlight = undefined; }),
        shareReplay({bufferSize:1,refCount:false}),
      );
    this.inFlight = request;
    return request;
  }
}

import { Component } from '@angular/core';
export const CAMPAIGN_INITIAL_LOAD_TIMEOUT_MS = 20_000;
@Component({ selector:'app-campaign-loading', standalone:true, host:{dir:'rtl'}, template: `
    <span class="campaign-spinner-ring" aria-hidden="true"></span>
    <span role="status" aria-live="polite">טוען את הקמפיין...</span>
` })
export class CampaignLoadingComponent {}
@Component({ selector:'app-campaign-pending', standalone:true, template:'' })
export class CampaignPendingComponent {}

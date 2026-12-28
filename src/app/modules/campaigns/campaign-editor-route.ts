// Ordinary routes resolve the editor after checking the organization or saved document.
// Explicit editor links remain available for special types and existing deep links.
export type CampaignEditor = 'mvp-studio' | 'simple-studio' | 'studio' | 'classic';
export const DEFAULT_CAMPAIGN_EDITOR: CampaignEditor = 'mvp-studio';

// The classic Wizard's step 10 ("סיכום ופרסום"); the Studio opens its
// publish dialog for it.
export const PUBLISH_STEP = 10;

export function campaignCreatePath(editor: CampaignEditor = DEFAULT_CAMPAIGN_EDITOR): string[] {
  return editor === 'mvp-studio' ? ['/campaigns/create'] : ['/campaigns/create', editor];
}

export function campaignEditPath(id: string, editor: CampaignEditor = DEFAULT_CAMPAIGN_EDITOR): string[] {
  return ['/campaigns', id, editor === 'mvp-studio' ? 'edit' : editor];
}

// Deep link to a wizard step. Both editors read ?returnStep=<step>: the
// Wizard opens that step, the Studio selects that area (or opens publishing).
export function campaignStepLink(id: string, step: number, editor: CampaignEditor = DEFAULT_CAMPAIGN_EDITOR): { commands: string[]; queryParams: { returnStep: number } } {
  return { commands: campaignEditPath(id, editor), queryParams: { returnStep: step } };
}

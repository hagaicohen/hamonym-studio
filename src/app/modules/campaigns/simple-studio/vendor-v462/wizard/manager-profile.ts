export interface ManagerProfile { manager:string; role:string; photo:string }
export const DISPLAY_MANAGER = 'campaign-profile';

export function managerProfile(name:string, role='', photo=''):ManagerProfile | null {
  const manager=name.trim();
  if (!manager || /^data:/i.test(photo)) return null;
  return {manager,role:role.trim(),photo};
}

export function hasCampaignCredit(source:unknown):boolean {
  return source==='member' || source===DISPLAY_MANAGER;
}

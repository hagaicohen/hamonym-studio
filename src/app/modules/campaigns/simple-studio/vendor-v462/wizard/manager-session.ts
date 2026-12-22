import { InjectionToken } from '@angular/core';
import type { Observable } from 'rxjs';
import { DISPLAY_MANAGER, ManagerProfile } from './manager-profile';

export interface ManagerChoice { id:string; name:string }
export interface Contacts { email:string; phone:string; showEmail:boolean; showPhone:boolean }
export type PrivateManager = Contacts & {memberId:string|null};
export type ManagerUpdate = PrivateManager & {base:string|null};
export type Selection = ManagerProfile & PrivateManager;
export type PublicContact = Partial<Pick<Contacts,'email'|'phone'>>;
export const CAMPAIGN_MANAGERS = new InjectionToken<Observable<{managers:ManagerChoice[]}>>('Campaign managers');
export const MANAGER_SESSION = new InjectionToken<ManagerSession>('Private manager editor');
export const PUBLIC_CONTACT = new InjectionToken<(revision:string)=>PublicContact>('Visible campaign contact');
export const emptyContact = ():Contacts => ({email:'',phone:'',showEmail:false,showPhone:false});
export const validEmail = (s:string) => s.length <= 254 && /^[^\s@<>?&#%:"\\]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(s);
export const validPhone = (s:string) => s.length <= 32 && /^\+?[\d ()-]+$/.test(s) && /^\d{7,15}$/.test(s.replace(/\D/g,''));

export function blankSelection(member?:ManagerChoice): Selection {
  return {...emptyContact(),memberId:member?.id ?? null,manager:member?.name ?? '',role:'',photo:''};
}

// Per-editor memory, never serialized into the document, history or recovery storage.
// An opaque revision pairs each queued save and undo snapshot with its own private values.
export class ManagerSession {
  private readonly versions = new Map<string,PrivateManager>();
  private base:string|null = null;
  accountId:string|null = null;

  load(revision:string|undefined, details?:PrivateManager) {
    if (revision && !details) throw new Error('לא ניתן לטעון את פרטי מנהל הקמפיין');
    this.versions.clear();
    this.base = revision ?? null;
    if (revision && details) this.versions.set(revision,{...details});
  }

  details(revision:string):PrivateManager|undefined { return this.versions.get(revision); }

  visible(revision:string):PublicContact {
    const d=this.details(revision);
    return {...(d?.showEmail && {email:d.email}),...(d?.showPhone && {phone:d.phone})};
  }

  select(doc:Record<string,any>, choice:Selection) {
    const {manager,role,photo,memberId,email,phone,showEmail,showPhone}=choice;
    const revision=crypto.randomUUID();
    this.versions.set(revision,{memberId,email,phone,showEmail,showPhone});
    Object.assign(doc['content'].campaignInfo,{manager,role,photo});
    Object.assign(doc['management'],{managerRevision:revision,managerSource:memberId?'member':DISPLAY_MANAGER});
  }

  update(revision:string|undefined):ManagerUpdate|undefined {
    if ((revision ?? null) === this.base) return;
    const data=revision && this.versions.get(revision);
    if (!data) throw new Error('יש לבחור מחדש את מנהל הקמפיין לפני השמירה');
    return {...data,base:this.base};
  }
  saved(revision:string) { this.base=revision; }
}

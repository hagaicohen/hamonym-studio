import type { ContentDocument } from './portal-content.service';
export interface ContentCardCopy {
  cardTitle: string;
  summaryRepeats: boolean;
  cardText: string;
  hasMore: boolean;
  cardLinks: {url:string;label:string}[];
}
export function projectContentCard(document: ContentDocument, parseFragment: typeof import('parse5').parseFragment): ContentCardCopy;

export function isPortalContentExpired(expiresOn: string|undefined, now?:number): boolean;

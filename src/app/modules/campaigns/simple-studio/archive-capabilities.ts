import { InjectionToken } from '@angular/core';

export const ARCHIVE_PARTS = ['header', 'hero', 'title', 'stats', 'donationBox', 'share', 'story', 'rewards', 'sponsors'] as const;

export type ArchiveMediaDemand =
  | {kind: 'tab'; id: string}
  | {kind: 'section'; group: string; ids: string[]}
  | {kind: 'sponsors'};

export interface ArchiveCapabilities {
  readonly requestMedia?: (demand: ArchiveMediaDemand) => void;
  readonly mode: 'ARCHIVE_READ_ONLY';
  readonly sharedPublicHost?: true;
  readonly viewParts: ReadonlySet<string>;
  readonly device: 'desktop' | 'mobile';
  readonly order?: readonly string[];
  readonly share: () => void;
  readonly donate: false;
  readonly cart: false;
  readonly checkout: false;
  readonly recurring: false;
  readonly rewards: false;
  readonly ambassadorJoin: false;
  readonly registration: false;
  readonly publicWrites: false;
  readonly liveFeed: false;
  readonly polling: false;
  readonly countdown: false;
}

export const ARCHIVE_READ_ONLY = new InjectionToken<ArchiveCapabilities>('Archive read-only capabilities');

export function archiveCapabilities(viewParts: ReadonlySet<string>, device: ArchiveCapabilities['device'], share: () => void, order?: readonly string[]): ArchiveCapabilities {
  return { mode: 'ARCHIVE_READ_ONLY', viewParts, device, share, order, donate: false, cart: false, checkout: false, recurring: false,
    rewards: false, ambassadorJoin: false, registration: false, publicWrites: false, liveFeed: false, polling: false, countdown: false };
}

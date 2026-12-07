import { DestroyRef, signal } from '@angular/core';
import type { PortalHistoricalCard, PortalSettings } from './portal-settings.service';

import type { ContentDocument } from './portal-content.service';

export const LIVE_PREVIEW_QUERY = 'live';
export interface PortalPreviewSnapshot {
  settings: PortalSettings;
  rows: PortalHistoricalCard[];
  content?: ContentDocument[];
  editingContent?: ContentDocument|null;
}
export type PortalPreviewMessage =
  | { type: 'request' }
  | { type: 'snapshot'; snapshot: PortalPreviewSnapshot }
  | { type: 'closed' }
  | { type: 'unavailable' };

export function portalPreviewChannel(id: string | null): BroadcastChannel | undefined {
  if (id && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) &&
      typeof BroadcastChannel === 'function') {
    return new BroadcastChannel('hamonym.portal-preview.' + id);
  }
  return undefined;
}

/** A subscriber is created only by the guarded private portal routes. */
export function receivePortalPreview(id: string | null, destroy: DestroyRef) {
  const snapshot = signal<PortalPreviewSnapshot | undefined>(undefined);
  const closed = signal(false);
  const unavailable = signal(false);
  const channel = portalPreviewChannel(id);
  if (!channel) {
    closed.set(true);
    return {snapshot,closed,unavailable};
  }
  channel.onmessage = (event: MessageEvent<PortalPreviewMessage>) => {
    if (event.data?.type === 'snapshot') {
      unavailable.set(false);
      const next = event.data.snapshot;
      const previous = new Map(snapshot()?.rows.map(row => [row.id,row]));
      // Keep card inputs stable when only settings or order changed.
      const rows = next.rows.map(row => {
        const prior = previous.get(row.id);
        return prior && JSON.stringify(prior) === JSON.stringify(row) ? prior : row;
      });
      snapshot.set({...next,rows});
    }
    if (event.data?.type === 'closed') closed.set(true);
    if (event.data?.type === 'unavailable') unavailable.set(true);
  };
  channel.postMessage({type:'request'} satisfies PortalPreviewMessage);
  destroy.onDestroy(() => channel.close());
  return {snapshot,closed,unavailable};
}

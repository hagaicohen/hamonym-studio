import { InjectionToken } from '@angular/core';

export const STUDIO_DIRECT_EDIT = new InjectionToken<() => boolean>('Simple Studio direct canvas edit');

export interface CanvasTextTarget {
  readonly id: string;
  readonly part: string;
  readonly field: string;
  readonly label: string;
}

export const CANVAS_TEXT_TARGETS = {
  bodyTitle: { id: 'body-title', part: 'title', field: 'title', label: 'כותרת גוף הקמפיין' },
} satisfies Record<string, CanvasTextTarget>;

export function normalizeCanvasText(value: string): string {
  return value.replace(/[\r\n]+/g, ' ');
}

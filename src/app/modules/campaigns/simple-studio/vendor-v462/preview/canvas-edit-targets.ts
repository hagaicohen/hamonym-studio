import { InjectionToken } from '@angular/core';

export const STUDIO_DIRECT_EDIT = new InjectionToken<() => boolean>('Simple Studio direct canvas edit');

export interface CanvasTextStyle {
  readonly field: string;
  readonly kind: 'font' | 'size' | 'weight' | 'color' | 'align';
  readonly min?: number;
  readonly max?: number;
}

export interface CanvasTextTarget {
  readonly id: string;
  readonly part: string;
  readonly field: string;
  readonly label: string;
  readonly businessName?: boolean;
  readonly styles?: readonly CanvasTextStyle[];
}

export const CANVAS_TEXT_TARGETS = {
  heroTitle: { id: 'hero-title', part: 'hero', field: 'title', label: 'כותרת הפתיחה', businessName: true, styles: [
    { field: 'titleFontFamily', kind: 'font' }, { field: 'titleFontSize', kind: 'size', min: 12, max: 100 },
    { field: 'titleWeight', kind: 'weight' }, { field: 'titleColor', kind: 'color' }, { field: 'titleAlign', kind: 'align' },
  ] },
  heroSubtitle: { id: 'hero-subtitle', part: 'hero', field: 'subtitle', label: 'כותרת המשנה של הפתיחה', styles: [
    { field: 'subtitleFontFamily', kind: 'font' }, { field: 'subtitleFontSize', kind: 'size', max: 60 }, { field: 'subtitleWeight', kind: 'weight' },
    { field: 'subtitleColor', kind: 'color' }, { field: 'subtitleAlign', kind: 'align' },
  ] },
  bodyTitle: { id: 'body-title', part: 'title', field: 'title', label: 'כותרת גוף הקמפיין', styles: [
    { field: 'titleFontFamily', kind: 'font' }, { field: 'titleFontSize', kind: 'size', min: 16, max: 52 }, { field: 'titleWeight', kind: 'weight' },
    { field: 'titleColor', kind: 'color' }, { field: 'titleAlign', kind: 'align' },
  ] },
} satisfies Record<string, CanvasTextTarget>;

export function normalizeCanvasText(value: string): string {
  return value.replace(/[\r\n]+/g, ' ');
}

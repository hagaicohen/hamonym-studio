import { InjectionToken } from '@angular/core';
import type { PreviewSelectionService } from './preview-selection.service';

export const STUDIO_DIRECT_EDIT = new InjectionToken<() => boolean>('Simple Studio direct canvas edit');

export const STUDIO_CANVAS_SELECTION = new InjectionToken<PreviewSelectionService>('Studio canvas selection');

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
  readonly settingsPart?: string;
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
  heroTag: { id: 'hero-tag', part: 'hero', field: 'tag', label: 'תגית הכותרת' },
  shareLabel: { id: 'share-label', part: 'share', field: 'text', label: 'טקסט כפתור השיתוף' },
  newsletter: { id: 'footer-newsletter', part: 'footer', field: 'newsletterText', label: 'טקסט הרשמה לעדכונים' },
  headerAction: { id: 'header-action', part: 'header', field: 'action', label: 'טקסט הפעולה בכותרת' },
  storyHeading: { id: 'story-heading', part: 'story', field: 'heading', label: 'כותרת הסיפור' },
  donateLabel: { id: 'donate-label', part: 'donate', field: 'text', label: 'טקסט כפתור התרומה', styles: [
    { field: 'fontSize', kind: 'size', max: 42 }, { field: 'textColor', kind: 'color' },
  ] },
  donationHeading: { id: 'donation-heading', part: 'donate', field: 'boxHeading', label: 'כותרת תיבת התרומה', settingsPart: 'donationBox' },
  footerTitle: { id: 'footer-title', part: 'footer', field: 'footerRightTitle', label: 'כותרת תחתית הדף' },
  footerSubtitle: { id: 'footer-subtitle', part: 'footer', field: 'footerRightSubtitle', label: 'כותרת משנה בתחתית הדף' },
  footerBody: { id: 'footer-body', part: 'footer', field: 'footerRightBody', label: 'טקסט בתחתית הדף' },
  subtitle: { id: 'body-subtitle', part: 'title', field: 'subtitle', label: 'כותרת משנה', styles: [
    { field: 'subtitleFontSize', kind: 'size', max: 60 }, { field: 'subtitleWeight', kind: 'weight' },
    { field: 'subtitleColor', kind: 'color' }, { field: 'subtitleAlign', kind: 'align' },
  ] },
  description: { id: 'body-description', part: 'title', field: 'description', label: 'תקציר הקמפיין', styles: [
    { field: 'descriptionFontSize', kind: 'size', max: 60 }, { field: 'descriptionWeight', kind: 'weight' },
    { field: 'descriptionColor', kind: 'color' }, { field: 'descriptionAlign', kind: 'align' },
  ] },
} satisfies Record<string, CanvasTextTarget>;

export function normalizeCanvasText(value: string): string {
  return value.replace(/[\r\n]+/g, ' ');
}

import type { ConvertedArchivePreview } from './archive-api.service';

type Document = ConvertedArchivePreview['document'];
type EditingDocument = Pick<Document, 'template' | 'theme' | 'content' | 'visible' | 'deviceVisibility' | 'sectionOrder'>;
const editableParts = ['hero','title','story','campaignInfo','header','footer','share','nav'];
const presentationKeys = ['boxAmountStyle','boxRewardsPlacement','boxAccent'];
const editableVisibility = new Set(editableParts);
const prefix = 'hamonym:historical-studio:';
export const canEditHistoricalLocally = () => globalThis.location?.origin === 'http://localhost:4200';
const key = (id: string) => prefix + id;

export function applyLocalArchiveEdits(id: string, original: Document, assets: ReadonlyMap<string, string>,
  sanitize: (value: string) => string): Document {
  if (!canEditHistoricalLocally()) return original;
  const raw = localStorage.getItem(key(id));
  if (!raw) return original;
  const edit = JSON.parse(raw) as EditingDocument;
  const aliases = new Map([...assets].map(([handle,url]) => ['archive-local-asset:' + handle, url]));
  const restore = (field: unknown): unknown => {
    if (typeof field === 'string' && field.startsWith('archive-local-asset:')) return aliases.get(field) ?? '';
    if (Array.isArray(field)) return field.map(restore);
    if (field && typeof field === 'object') return Object.fromEntries(Object.entries(field).map(([k,v]) => [k,restore(v)]));
    return field;
  };
  const restored = restore(edit) as EditingDocument;
  const sanitizeBlocks = (blocks: unknown): unknown => Array.isArray(blocks) ? blocks.map(block => ({
    ...block,
    ...(block.type === 'text' && typeof block.value === 'string' ? {value:sanitize(block.value)} : {}),
    ...(Array.isArray(block.children) ? {children:sanitizeBlocks(block.children)} : {}),
    ...(Array.isArray(block.sections) ? {sections:block.sections.map((section: Record<string, unknown>) => ({
      ...section, blocks:sanitizeBlocks(section['blocks']),
    }))} : {}),
  })) : blocks;
  if (restored.content['story']) restored.content['story']['blocks'] = sanitizeBlocks(restored.content['story']['blocks']);
  const content = {...original.content};
  for (const part of editableParts) if (restored.content[part]) content[part] = restored.content[part];
  const donate = {...content['donate']};
  const donation = restored.content['donatePresentation'];
  if (donation) {
    const project = (value: Record<string, unknown>) => ({
      ...(value['amountStyle'] === 'soft' || value['amountStyle'] === 'default' ? {boxAmountStyle:value['amountStyle']} : {}),
      ...(value['rewardsPlacement'] === 'default' || value['rewardsPlacement'] === 'integrated' ? {boxRewardsPlacement:value['rewardsPlacement']} : {}),
      ...(typeof value['accentColor'] === 'string' && /^#[0-9a-f]{6}$/i.test(value['accentColor']) ? {boxAccent:value['accentColor']} : {}),
    });
    const base = project(donation);
    Object.assign(donate, base, {sharedHistoricalPresentation:true, compactHistoricalControls:true, useSharedRewardsShortcut:true});
    const existing = (donate['boxResponsive'] ?? {}) as Record<string, Record<string, unknown>>;
    donate['boxResponsive'] = {...existing, ...Object.fromEntries(['desktop','mobile'].map(device => [
      device, {...existing[device], ...base, ...project((donation[device] ?? {}) as Record<string, unknown>)},
    ]))};
  }
  content['donate'] = donate;
  return {...original, template:restored.template, theme:restored.theme, content,
    visible:{...original.visible,...allowedFlags(restored.visible)},
    deviceVisibility:{...original.deviceVisibility,...allowedFlags(restored.deviceVisibility)},
    sectionOrder:restored.sectionOrder ?? original.sectionOrder};
}

function allowedFlags<T>(flags?: Record<string, T>): Record<string, T> {
  return Object.fromEntries(Object.entries(flags ?? {}).filter(([part]) => editableVisibility.has(part)));
}

export async function saveLocalArchiveEdits(id: string, document: Document, assets: ReadonlyMap<string, string>,
  localMedia: (reference: string) => Promise<string | null>): Promise<void> {
  if (!canEditHistoricalLocally()) throw new Error('Historical editing is available only on localhost:4200');
  const mediaAliases = new Map([...assets].map(([handle,url]) => [url, 'archive-local-asset:' + handle]));
  const content: Document['content'] = {};
  for (const part of editableParts) if (document.content[part]) content[part] = document.content[part];
  const donate = document.content['donate'] ?? {};
  const appearance = (fields: Record<string, unknown>) => Object.fromEntries(
    presentationKeys.flatMap((name,index) => fields[name] === undefined ? [] :
      [[['amountStyle','rewardsPlacement','accentColor'][index],fields[name]]]));
  const responsive = (donate['boxResponsive'] ?? {}) as Record<string, Record<string, unknown>>;
  content['donatePresentation'] = {...appearance(donate), ...Object.fromEntries(
    ['desktop','mobile'].filter(device => responsive[device]).map(device => [device,appearance(responsive[device])]))};
  const convert = async (field: unknown): Promise<unknown> => {
    if (typeof field === 'string') {
      if (mediaAliases.has(field)) return mediaAliases.get(field);
      if (/^(blob:|hamonymmedia:)/.test(field)) {
        const media = await localMedia(field);
        if (!media || !/^data:image\/(png|jpeg|webp|gif);base64,/i.test(media)) {
          throw new Error('תמונה לא זמינה לשמירה מקומית. יש לבחור תמונה בפורמט נתמך.');
        }
        return media;
      }
      return field;
    }
    if (Array.isArray(field)) return Promise.all(field.map(convert));
    if (field && typeof field === 'object') {
      return Object.fromEntries(await Promise.all(Object.entries(field).map(async ([k,v]) => [k,await convert(v)])));
    }
    return field;
  };
  const edit: EditingDocument = {template:document.template,theme:document.theme,content,
    visible:allowedFlags(document.visible),deviceVisibility:allowedFlags(document.deviceVisibility),
    sectionOrder:document.sectionOrder};
  localStorage.setItem(key(id), JSON.stringify(await convert(edit)));
}

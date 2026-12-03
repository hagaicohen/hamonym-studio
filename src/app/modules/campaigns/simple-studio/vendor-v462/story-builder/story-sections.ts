import type { StoryNode } from '../public-page/parts/story-node';

export const STORY_MODES = [
  { value: 'continuous', label: 'רציף' },
  { value: 'panels', label: 'פאנלים' },
  { value: 'tabs', label: 'תפריט פנימי' },
  { value: 'accordion', label: 'אקורדיון' }
] as const;
export type StoryMode = (typeof STORY_MODES)[number]['value'];
export interface StorySection { id: string; title: string; blocks: StoryNode[]; }
export interface StoryContent {
  heading?: string;
  blocks?: StoryNode[];
  structure?: 'flat' | 'sections';
  sections?: StorySection[];
  displayMode?: StoryMode;
  mobileDisplayMode?: StoryMode;
}

export function hasLegacyStorySections(story: StoryContent): boolean {
  return story.structure === 'sections' || Array.isArray(story.sections);
}

export function activeSections(story: StoryContent): StorySection[] | null {
  if (story.structure !== 'sections' || !Array.isArray(story.sections)) return null;
  const ids = new Set<string>();
  for (const section of story.sections) {
    if (typeof section?.id !== 'string' || !section.id || ids.has(section.id) ||
        typeof section.title !== 'string' || !Array.isArray(section.blocks)) return null;
    ids.add(section.id);
  }
  return story.sections;
}

export function activeStoryBlocks(story: StoryContent): StoryNode[] {
  return activeSections(story)?.flatMap(section => section.blocks) ?? story.blocks ?? [];
}

export function storyMode(value: unknown): StoryMode | undefined {
  return STORY_MODES.find(mode => mode.value === value)?.value;
}

export function displayStoryMode(story: StoryContent, device: string): StoryMode {
  const desktop = storyMode(story.displayMode) ?? 'continuous';
  return device === 'mobile' ? storyMode(story.mobileDisplayMode) ?? desktop : desktop;
}

export function newStorySection(title: string, blocks: StoryNode[] = []): StorySection {
  return { id: crypto.randomUUID(), title, blocks };
}

export function moveStorySection(sections: StorySection[], index: number, delta: number): void {
  const target = index + delta;
  if (index < 0 || index >= sections.length || target < 0 || target >= sections.length) return;
  const [section] = sections.splice(index, 1);
  sections.splice(target, 0, section);
}

export function storySectionTitle(value: string): string | undefined {
  const title = value.trim();
  return title && title.length <= 100 ? title : undefined;
}

export interface SectionsNode extends StoryNode {
  type: 'sections';
  id: string;
  sections: StorySection[];
  displayMode: StoryMode;
  mobileDisplayMode?: StoryMode;
}

export function isSectionsNode(node: StoryNode | undefined): node is SectionsNode {
  return node?.['type'] === 'sections' && Array.isArray(node['sections']);
}

export function sectionNodes(blocks: StoryNode[]): StoryNode[] {
  return blocks.flatMap(node => [node, ...sectionNodes(node.children ?? []),
    ...(isSectionsNode(node) ? node.sections.flatMap(section => sectionNodes(section.blocks)) : [])]);
}

export function copyStoryNode(node: StoryNode, nextId: () => string): StoryNode {
  const copy = structuredClone(node);
  for (const child of sectionNodes([copy])) {
    child.id = nextId();
    if (isSectionsNode(child)) for (const section of child.sections) section.id = nextId();
  }
  return copy;
}

export function removeStorySection(block: SectionsNode, id: string): boolean {
  const index = block.sections.findIndex(section => section.id === id);
  if (index < 0 || block.sections.length <= 1) return false;
  block.sections.splice(index, 1);
  return true;
}

export interface StorySectionContext { blockId: string; sectionId: string; }

export function storySectionAt(block: StoryNode | undefined, context: StorySectionContext): StorySection | undefined {
  if (!isSectionsNode(block) || block.id !== context.blockId) return undefined;
  return block.sections.find(section => section.id === context.sectionId);
}

export function canInsertStoryNode(node: StoryNode, insideSection: boolean): boolean {
  return !insideSection || !sectionNodes([node]).some(isSectionsNode);
}

export interface StoryEditTarget { section?: StorySectionContext; containerId?: string; }
export interface StoryInsertion { target: StoryEditTarget; beforeId?: string; }
export interface StoryLocation {
  node: StoryNode;
  items: StoryNode[];
  index: number;
  parent: StoryNode | null;
  target: StoryEditTarget;
}

export function findStoryLocation(items: StoryNode[], id: string, section?: StorySectionContext, parent: StoryNode | null = null): StoryLocation | undefined {
  for (const [index, node] of items.entries()) {
    if (node.id === id) return { node, items, index, parent, target: { section, containerId: parent?.id } };
    const child = node.children && findStoryLocation(node.children, id, section, node);
    if (child) return child;
    if (isSectionsNode(node)) {
      for (const item of node.sections) {
        const match = findStoryLocation(item.blocks, id, { blockId: node.id, sectionId: item.id });
        if (match) return match;
      }
    }
  }
  return undefined;
}

export function sameStoryTarget(a: StoryEditTarget, b: StoryEditTarget): boolean {
  return a.containerId === b.containerId && a.section?.blockId === b.section?.blockId && a.section?.sectionId === b.section?.sectionId;
}

export function storyTargetList(root: StoryNode[], target: StoryEditTarget): StoryNode[] | undefined {
  if (target.containerId) {
    const owner = findStoryLocation(root, target.containerId);
    if (!owner || owner.node.type !== 'container' || !sameStoryTarget({ section: owner.target.section }, { section: target.section })) return undefined;
    return owner.node.children;
  }
  if (!target.section) return root;
  return storySectionAt(findStoryLocation(root, target.section.blockId)?.node, target.section)?.blocks;
}

export function storyInsertionIndex(items: StoryNode[], beforeId?: string): number {
  return beforeId === undefined ? items.length : items.findIndex(node => node.id === beforeId);
}

export function canMoveStoryNode(source: StoryLocation, destination: StoryInsertion, items: StoryNode[]): boolean {
  if (!canInsertStoryNode(source.node, !!destination.target.section)) return false;
  const ancestors = [destination.target.containerId, destination.target.section?.blockId];
  if (sectionNodes([source.node]).some(node => ancestors.includes(node.id))) return false;
  const index = storyInsertionIndex(items, destination.beforeId);
  return index >= 0 && (items !== source.items || (index !== source.index && index !== source.index + 1));
}

export function moveStoryNode(source: StoryLocation, destination: StoryInsertion, items: StoryNode[]): boolean {
  if (!canMoveStoryNode(source, destination, items)) return false;
  source.items.splice(source.index, 1);
  items.splice(storyInsertionIndex(items, destination.beforeId), 0, source.node);
  return true;
}

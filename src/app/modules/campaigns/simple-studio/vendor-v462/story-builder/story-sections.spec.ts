import { storyInline, storySpacing } from '../public-page/parts/story-node';
import { blankCampaign } from '../core/campaign-defaults';
import { Injector, RendererFactory2 } from '@angular/core';
import { CampaignStateService } from '../core/campaign-state.service';
import { CampaignDraftStorageService } from '../persistence/campaign-draft-storage.service';
import { CampaignDocumentService } from '../persistence/campaign-document.service';
import { CampaignPersistenceService } from '../persistence/campaign-persistence.service';
import { StorySlidesService } from '../public-page/parts/story-slides.service';
import { StoryBuilderService } from './story-builder.service';
import { findStoryLocation, moveStoryNode, storyInsertionIndex, storyTargetList } from './story-sections';
import { sbFind, sbNew } from './story-render';
import { CampaignHistoryService } from '../preview/campaign-history.service';
import { activeSections, canInsertStoryNode, copyStoryNode, isSectionsNode, removeStorySection, sectionNodes, activeStoryBlocks, displayStoryMode, moveStorySection, newStorySection, STORY_MODES, StoryContent, storySectionAt, storySectionTitle } from './story-sections';

describe('Story sections', () => {
  const original = {
    heading: 'Campaign story',
    blocks: [{ id: 'container', type: 'container', children: [
      { id: 'copy', type: 'text', value: '<p><strong>Story</strong> <a href="https://example.com">link</a></p>' },
      { id: 'image', type: 'image', value: 'hamonymmedia:example' },
      { id: 'video', type: 'video', value: 'https://example.com/story.mp4' }
    ] }],
    retained: { custom: true }
  };

  it('keeps legacy documents flat and unmodified on read and JSON round-trip', () => {
    const legacy = structuredClone(original);
    expect(activeSections(legacy)).toBeNull();
    expect(activeStoryBlocks(legacy)).toBe(legacy.blocks);
    expect(JSON.parse(JSON.stringify(legacy))).toEqual(original);
  });

  const sectionBlock = () => ({ type: 'sections' as const, id: 'sections-1', displayMode: 'tabs' as const,
    sections: [newStorySection('First', structuredClone(original.blocks)), newStorySection('Second')] });

  it('starts a new campaign with an empty story and no section data', () => {
    const story = blankCampaign().content.story;
    expect(story.blocks).toEqual([]);
    expect(activeSections(story)).toBeNull();
    expect(Object.hasOwn(story, 'sections')).toBeFalse();
  });

  it('creates a new independent block with one empty section and tabs by default', () => {
    const first = sbNew('sections');
    const second = sbNew('sections');
    expect(first.displayMode).toBe('tabs');
    expect(first.sections).toEqual([{ id: first.sections[0].id, title: 'מקטע 1', blocks: [] }]);
    expect(second.id).not.toBe(first.id);
    expect(second.sections[0].id).not.toBe(first.sections[0].id);
  });

  it('round-trips a sections node between existing blocks while retaining rich media', () => {
    const block = sectionBlock();
    const story = { ...original, blocks: [{ id: 'before', type: 'text' }, block, { id: 'after', type: 'text' }] };
    const loaded = JSON.parse(JSON.stringify(story));
    expect(loaded).toEqual(story);
    expect(activeSections(loaded)).toBeNull();
    expect(loaded.blocks.map((node: {id: string}) => node.id)).toEqual(['before', block.id, 'after']);
  });
  it('keeps content in all four modes and supports mobile inheritance and override', () => {
    const story: StoryContent = sectionBlock();
    const sections = structuredClone(story.sections);
    for (const { value } of STORY_MODES) {
      story.displayMode = value;
      expect(displayStoryMode(story, 'desktop')).toBe(value);
      expect(displayStoryMode(story, 'mobile')).toBe(value);
    }
    story.mobileDisplayMode = 'panels';
    expect(displayStoryMode(story, 'desktop')).toBe('accordion');
    expect(displayStoryMode(story, 'mobile')).toBe('panels');
    expect(story.sections).toEqual(sections);
  });

  it('uses stable IDs for deletion, order, undo and redo', () => {
    const history = new CampaignHistoryService();
    const story = sectionBlock();
    const sections = story.sections!;
    const first = sections[0];
    const second = sections[1];
    history.snapshot(JSON.stringify(story));
    moveStorySection(sections, 1, -1);
    expect(sections.map(section => section.id)).toEqual([second.id, first.id]);
    history.snapshot(JSON.stringify(story));
    expect(removeStorySection(story, first.id)).toBeTrue();
    expect(removeStorySection(story, second.id)).toBeFalse();
    const deleted = JSON.stringify(story);
    const restored = history.restore('undo', deleted)!;
    expect((JSON.parse(restored) as StoryContent).sections?.map(section => section.id)).toEqual([second.id, first.id]);
    expect(history.restore('redo', restored)).toBe(deleted);
  });

  it('rekeys the section, the block and nested content on duplication', () => {
    const block = sectionBlock();
    let next = 0;
    const copy = copyStoryNode(block, () => 'copy-' + ++next);
    expect(isSectionsNode(copy)).toBeTrue();
    if (!isSectionsNode(copy)) return;
    expect(copy.sections[0].id).not.toBe(block.sections[0].id);
    expect(sectionNodes([copy]).every(node => node.id.startsWith('copy-'))).toBeTrue();
    expect(copy.sections[0].blocks[0].children[0].value).toBe(original.blocks[0].children[0].value);
  });
  it('keeps an asynchronous target bound to both its original block and section', () => {
    const block = sectionBlock();
    const section = block.sections[0];
    const target = { blockId: block.id, sectionId: section.id };
    const other = { ...block, id: 'another-block' };
    moveStorySection(block.sections, 0, 1);
    expect(storySectionAt(block, target)).toBe(section);
    expect(sbFind('image', storySectionAt(block, target)?.blocks).n.value).toBe('hamonymmedia:example');
    expect(storySectionAt(other, target)).toBeUndefined();
    removeStorySection(block, section.id);
    expect(storySectionAt(block, target)).toBeUndefined();
  });

  it('rejects direct and container nesting within a section', () => {
    const block = sectionBlock();
    const container = { type: 'container', children: [{type: 'container', children: [block]}] };
    expect(canInsertStoryNode(block, true)).toBeFalse();
    expect(canInsertStoryNode(container, true)).toBeFalse();
    expect(canInsertStoryNode(container, false)).toBeTrue();
    expect(canInsertStoryNode({type: 'gallery'}, true)).toBeTrue();
  });

  it('handles empty, incomplete and single-section stories and validates titles', () => {
    expect(activeSections({ structure: 'sections' })).toBeNull();
    expect(activeSections({ structure: 'sections', sections: [] })).toEqual([]);
    expect(activeStoryBlocks({})).toEqual([]);
    expect(displayStoryMode({}, 'mobile')).toBe('continuous');
    expect(newStorySection('First').blocks).toEqual([]);
    expect(storySectionTitle('  ')).toBeUndefined();
    expect(storySectionTitle('א'.repeat(100))).toBe('א'.repeat(100));
    expect(storySectionTitle('א'.repeat(101))).toBeUndefined();
  });
});

describe('Story Builder V4 destinations', () => {
  const fixture = () => {
    const first = sbNew('sections');
    const second = sbNew('sections');
    first.sections.push(newStorySection('Second section'));
    const copy = { id: 'copy', type: 'text', value: '<p>Text</p>' };
    const root = [copy, first, second];
    return { first, second, copy, root };
  };

  it('resolves explicit section and container lists without falling back to the root', () => {
    const { first, second, root } = fixture();
    const section = { blockId: first.id, sectionId: first.sections[1].id };
    const target = { section };
    const items = storyTargetList(root, target)!;
    expect(items).toBe(first.sections[1].blocks);
    expect(items).not.toBe(second.sections[0].blocks);
    const container = { id: 'container', type: 'container', children: [] };
    items.splice(storyInsertionIndex(items), 0, container);
    expect(storyTargetList(root, { section, containerId: container.id })).toBe(container.children);
    expect(storyTargetList(root, { containerId: container.id })).toBeUndefined();
    first.sections.pop();
    expect(storyTargetList(root, target)).toBeUndefined();
    expect(root.length).toBe(3);
  });

  it('moves a node between root and section and reorders it without changing its ID', () => {
    const { first, copy, root } = fixture();
    const target = { section: { blockId: first.id, sectionId: first.sections[1].id } };
    const items = storyTargetList(root, target)!;
    items.push({ id: 'next', type: 'text' });
    expect(moveStoryNode(findStoryLocation(root, copy.id)!, { target, beforeId: 'next' }, items)).toBeTrue();
    expect(items[0]).toBe(copy);
    expect(moveStoryNode(findStoryLocation(root, copy.id)!, { target }, items)).toBeTrue();
    expect(items[1]).toBe(copy);
    expect(moveStoryNode(findStoryLocation(root, copy.id)!, { target: {}, beforeId: first.id }, root)).toBeTrue();
    expect(root[0]).toBe(copy);
  });

  it('rejects a deleted anchor and indirect nesting without removing the source', () => {
    const { first, second, copy, root } = fixture();
    const target = { section: { blockId: first.id, sectionId: first.sections[0].id } };
    const items = storyTargetList(root, target)!;
    expect(moveStoryNode(findStoryLocation(root, copy.id)!, { target, beforeId: 'removed' }, items)).toBeFalse();
    root.pop();
    const container = { id: 'container', type: 'container', children: [second] };
    root.push(container);
    expect(moveStoryNode(findStoryLocation(root, container.id)!, { target }, items)).toBeFalse();
    expect(root).toContain(container);
    expect(items).toEqual([]);
  });
});

describe('Story Builder startup', () => {
  it('can resolve the initial root label before AppComponent loads the campaign', () => {
    const state = new CampaignStateService(new CampaignHistoryService(),
      new CampaignPersistenceService(new CampaignDraftStorageService()), new CampaignDocumentService());
    const injector = Injector.create({ providers: [
      { provide: CampaignStateService, useValue: state },
      { provide: StorySlidesService, useFactory: () => new StorySlidesService() },
      { provide: RendererFactory2, useValue: { createRenderer: () => null } },
      { provide: StoryBuilderService, useFactory: () => new StoryBuilderService() }
    ] });
    const builder = injector.get(StoryBuilderService);
    expect(state.peek()).toBeUndefined();
    expect(builder.isOpen).toBeFalse();
    expect(builder.destinationLabel).toBe('הסיפור הראשי');
    expect(state.peek()).toBeUndefined();
    injector.destroy();
  });
});

describe('V5 shared story presentation and history', () => {
  it('renders all four explicit alignments on the chosen device, including nested text', () => {
    const block = sbNew('sections');
    const text = { id: 'copy', type: 'text', value: '<p style="text-align:right">Text</p>', style: { desktop: { align: 'right' }, mobile: { align: 'left' } } };
    block.sections[0].blocks.push(text);
    for (const align of ['right', 'center', 'left', 'justify']) {
      text.style.desktop.align = align;
      const reloaded = JSON.parse(JSON.stringify(block));
      expect(storyInline(reloaded.sections[0].blocks[0], 'desktop')).toContain('--sb-text-align:' + align);
      expect(storyInline(reloaded.sections[0].blocks[0], 'mobile')).toContain('--sb-text-align:left');
    }
    expect(storyInline({ type: 'text' }, 'desktop')).not.toContain('--sb-text-align:');
  });

  it('keeps each spacing axis independent and falls back to a legacy value per axis', () => {
    const node = { type: 'text', style: { desktop: { margin: -12, padding: 8, marginX: 0, paddingY: 21 }, mobile: { marginX: -40, marginY: 2, paddingX: 7, paddingY: 0 } } };
    expect(storyInline(node, 'desktop')).toContain('margin:-12px 0px;padding:21px 8px;');
    expect(storyInline(node, 'mobile')).toContain('margin:2px -40px;padding:0px 7px;');
    expect(storySpacing({ marginY: -300 }, 'margin', 'Y')).toBe(-100);
    expect(storySpacing({ paddingX: -3 }, 'padding', 'X')).toBe(0);
  });

  it('preserves section identities and content when display mode changes', () => {
    const block = sbNew('sections');
    const sections = block.sections;
    sections.push(newStorySection('Other', [{ id: 'child', type: 'text', value: '<p>Content</p>' }]));
    const content = structuredClone(sections);
    for (const { value } of STORY_MODES) {
      block.displayMode = value;
      expect(displayStoryMode(block, 'desktop')).toBe(value);
      expect(displayStoryMode(block, 'mobile')).toBe(value);
      expect(block.sections).toBe(sections);
      expect(JSON.parse(JSON.stringify(block)).sections).toEqual(content);
    }
  });

  it('undoes renaming and restores a deleted section with its nested style and content', () => {
    const history = new CampaignHistoryService();
    const block = sbNew('sections');
    const child = { id: 'child', type: 'container', children: [{ id: 'text', type: 'text', style: { desktop: { paddingX: 8, align: 'center' } } }] };
    const section = newStorySection('Before', [child]);
    block.sections.push(section);
    const original = JSON.stringify(block);
    history.snapshot(original);
    section.title = storySectionTitle('  After ' )!;
    const renamed = JSON.stringify(block);
    expect(history.restore('undo', renamed)).toBe(original);
    expect(history.restore('redo', original)).toBe(renamed);
    history.snapshot(renamed);
    expect(removeStorySection(block, section.id)).toBeTrue();
    const deleted = JSON.stringify(block);
    expect(history.restore('undo', deleted)).toBe(renamed);
    expect(history.restore('redo', renamed)).toBe(deleted);
  });
});

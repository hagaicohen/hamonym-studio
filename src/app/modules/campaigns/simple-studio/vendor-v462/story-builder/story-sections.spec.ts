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

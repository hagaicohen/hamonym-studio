// Use the original Story Builder records, including metadata unknown to this editor.
export interface StoryBlock {
  id?: string;
  type: string;
  value?: string;
  [key: string]: unknown;
}

export function storyBlocksAfterEdit(blocks: StoryBlock[], target: StoryBlock, value: string | null) {
  return blocks.flatMap(block => {
    if (block !== target) return [block];
    return value === null ? [] : [{ ...block, value }];
  });
}

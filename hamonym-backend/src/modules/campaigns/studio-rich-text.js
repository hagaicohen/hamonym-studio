const { JSDOM } = require('jsdom');
const createDOMPurify = require('dompurify');

const purifier = createDOMPurify(new JSDOM('').window);
const options = {
  ALLOWED_TAGS: ['p', 'br', 'div', 'span', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'strong', 'em', 'b', 'i', 'u', 's', 'strike', 'mark', 'font', 'ul', 'ol', 'li',
    'blockquote', 'a', 'hr'],
  ALLOWED_ATTR: ['href', 'target', 'rel', 'style', 'class', 'dir', 'color', 'face', 'size', 'start'],
  ALLOW_DATA_ATTR: false,
};

function sanitizeStoryLayout(layout) {
  const story = layout?.simpleStudio?.content?.story;
  if (!story || typeof story !== 'object') return layout;
  const pending = [story];
  while (pending.length) {
    const node = pending.pop();
    if (!node || typeof node !== 'object') continue;
    if (node.type === 'text' && typeof node.value === 'string' && node.value.trimStart().startsWith('<')) {
      node.value = purifier.sanitize(node.value, options);
    }
    for (const key of ['blocks', 'children', 'sections']) {
      if (Array.isArray(node[key])) {
        for (const child of node[key]) pending.push(child);
      }
    }
  }
  return layout;
}

module.exports = { sanitizeStoryLayout };

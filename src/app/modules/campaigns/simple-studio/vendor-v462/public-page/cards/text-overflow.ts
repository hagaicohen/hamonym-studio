/** Compare the rendered clamped box with an unclamped copy at the same width. */
export function isClippedText(element: HTMLElement): boolean {
  const rect = element.getBoundingClientRect();
  if (!rect.width || !rect.height || !element.parentElement) return false;
  const full = element.cloneNode(true) as HTMLElement;
  full.removeAttribute('id');
  full.classList.remove('ham-text-clamped');
  full.setAttribute('aria-hidden', 'true');
  Object.assign(full.style, {
    position: 'absolute', visibility: 'hidden', pointerEvents: 'none',
    boxSizing: 'border-box', inlineSize: rect.width + 'px', maxInlineSize: 'none',
    blockSize: 'auto', maxBlockSize: 'none', display: 'block', overflow: 'visible'
  });
  element.parentElement.append(full);
  try {
    return full.getBoundingClientRect().height > rect.height + 1;
  } finally {
    full.remove();
  }
}

/** Extract plain display text without inserting markup into the live DOM. */
export function campaignDisplayText(value: unknown): string {
  if (typeof value !== 'string') return '';
  // Some historical imports used single guillemets around recognizable tag names.
  let text = value.replace(/‹(\/?(?:br|hr|h[1-6]|p|div|strong|em|b|i|span)\s*\/?)›/gi,'<$1>');
  for (let pass = 0; pass < 3 && /[<&]/.test(text); pass++) {
    const fragment = text.replace(/<\/?template(?=[\s/>])/gi, token => token.replace(/template/i,'r9-inert'));
    const parsed = new DOMParser().parseFromString('<template>' + fragment + '</template>', 'text/html');
    const inert = parsed.querySelector('template')!.content;
    inert.querySelectorAll('script,style,r9-inert,iframe,object,svg,math,noscript').forEach(node => node.remove());
    inert.querySelectorAll('br,hr').forEach(node => node.replaceWith(' '));
    inert.querySelectorAll('div,p,li,section,h1,h2,h3,h4,h5,h6').forEach(node => node.after(' '));
    const extracted = inert.textContent ?? '';
    if (extracted === text) break;
    text = extracted;
  }
  return text.replace(/\s+/gu, ' ').trim();
}

export function normalizeCampaignDisplayContent(content: Record<string,Record<string,unknown>>): void {
  const hero = content['hero'];
  const title = content['title'];
  for (const field of ['title','subtitle','orgName']) {
    if (typeof hero?.[field] === 'string') hero[field] = campaignDisplayText(hero[field]);
  }
  for (const field of ['title','subtitle','description']) {
    if (typeof title?.[field] === 'string') title[field] = campaignDisplayText(title[field]);
  }
}

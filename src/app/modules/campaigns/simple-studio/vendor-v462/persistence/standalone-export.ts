import { isClippedText } from '../public-page/cards/text-overflow';
import { rewardCardLayout } from '../public-page/cards/reward-display';

function bindStandaloneRead(root: ParentNode, isClipped: typeof isClippedText, layoutFor: typeof rewardCardLayout): void {
  for (const button of Array.from(root.querySelectorAll<HTMLButtonElement>('.ham-reward-expand, .ham-summary-expand'))) {
    // An exported snapshot has no Angular event bindings. Keep its existing disclosure
    // handler for older exports and reward cards, and use the split summary's dialog when present.
    const dialog=button.classList.contains('ham-summary-expand') && button.parentElement?.querySelector('dialog');
    if (dialog) {
      const summary=button.parentElement?.previousElementSibling;
      const field=summary?.matches('ham-canvas-text') ? summary.querySelector('p') : summary;
      if (field instanceof HTMLElement) {
        const measure=()=>{ button.hidden=!isClipped(field); };
        new ResizeObserver(measure).observe(field);
        void button.ownerDocument.fonts?.ready.then(measure);
        measure();
      }
      button.addEventListener('click',()=>dialog.showModal());
      dialog.querySelector('header button')?.addEventListener('click',()=>dialog.close());
      dialog.querySelector('.ham-full-story')?.addEventListener('click',()=>{
        dialog.close();
        root.querySelector<HTMLElement>('[data-ham-panorama-tab="story"],[data-ham-mobile-tab="story"]')?.click();
        root.querySelector<HTMLElement>('[data-part="story"]')?.scrollIntoView({block:'start'});
      });
      continue;
    }
    const fields = Array.from(button.parentElement?.querySelectorAll<HTMLElement>('[data-reward-clamp]') ?? []);
    const measure = () => {
      if (button.getAttribute('aria-expanded') === 'true') return;
      button.hidden = !fields.some(isClipped);
    };
    button.addEventListener('click', event => {
      event.stopPropagation();
      const expanded = button.getAttribute('aria-expanded') !== 'true';
      button.setAttribute('aria-expanded', String(expanded));
      button.textContent = expanded ? 'קראו פחות' : 'קראו עוד';
      fields.forEach(field => field.classList.toggle('ham-text-clamped', !expanded));
      measure();
    });
    const observer = new ResizeObserver(measure);
    fields.forEach(field => observer.observe(field));
    void button.ownerDocument.fonts?.ready.then(measure);
    measure();
  }
  for (const card of Array.from(root.querySelectorAll<HTMLElement>('[data-reward-style]'))) {
    const image = card.querySelector<HTMLImageElement>('.reward-tile-photo img');
    const measure = () => {
      const ratio = image?.naturalHeight ? image.naturalWidth / image.naturalHeight : 0;
      card.dataset['rewardDisplay'] = layoutFor(
        card.dataset['rewardStyle'] as Parameters<typeof layoutFor>[0],
        !!image?.isConnected, card.getBoundingClientRect().width, ratio
      );
    };
    image?.addEventListener('load', measure);
    image?.addEventListener('error', () => { image.parentElement?.remove(); measure(); });
    if (image?.complete && !image.naturalWidth) image.parentElement?.remove();
    new ResizeObserver(measure).observe(card);
    measure();
  }
}

/** Binds the exported HTML after Angular has rendered the shared story markup. */
export function bindStandaloneStorySections(root: ParentNode): void {
  for (const group of Array.from(root.querySelectorAll<HTMLElement>('.ham-story-sections'))) {
    const owned = (selector: string) => Array.from(group.querySelectorAll<HTMLElement>(selector))
      .filter(element => element.closest('.ham-story-sections') === group);
    const panel = (control: HTMLElement) => owned('[id]').find(element => element.id === control.getAttribute('aria-controls'));
    if (group.dataset['sectionsMode'] === 'tabs') {
      const tabs = owned('[role=tab]');
      const select = (selected: HTMLElement) => {
        for (const tab of tabs) {
          const active = tab === selected;
          tab.setAttribute('aria-selected', String(active));
          tab.tabIndex = active ? 0 : -1;
          const content = panel(tab);
          if (content) content.hidden = !active;
        }
      };
      tabs.forEach((tab, index) => {
        tab.addEventListener('click', () => select(tab));
        tab.addEventListener('keydown', event => {
          let next: number;
          switch (event.key) {
            case 'Home': next = 0; break;
            case 'End': next = tabs.length - 1; break;
            case 'ArrowLeft': next = (index + 1) % tabs.length; break;
            case 'ArrowRight': next = (index + tabs.length - 1) % tabs.length; break;
            default: return;
          }
          event.preventDefault();
          select(tabs[next]);
          tabs[next].focus();
        });
      });
    } else if (group.dataset['sectionsMode'] === 'accordion') {
      for (const button of owned('button[aria-expanded][aria-controls]')) {
        button.addEventListener('click', () => {
          const content = panel(button);
          if (!content) return;
          const expanded = content.hidden;
          content.hidden = !expanded;
          button.setAttribute('aria-expanded', String(expanded));
          const indicator = button.querySelector('[aria-hidden=true]');
          if (indicator) indicator.textContent = expanded ? '−' : '+';
        });
      }
    }
  }
}

// unchanged from the v4.60 core except: the exported page's listeners use `document.addEventListener` (v4.56 had
// `studioListen`, undefined in the exported page) and its navigation links select a panorama tab by clicking it.
/**
 * Opens the rendered public campaign in a new tab (or an in-page full-screen fallback), or downloads it as HTML. The
 * snapshot is the live `#preview` rendered for desktop with complete public lists, plus the page's CSS, the cart engine
 * and the public interaction scripts. Called by CampaignExportService.
 */
export interface StandaloneEnv {
  doc(): any; device(): string; setDevice(device: string): void; renderPreview(): void;
  collections: any; cart(): unknown[]; adopt<T extends Node>(node: T): T;
}
const hamCartEngineScript=atob('LyogSEFNT05ZTSB2MC4xLjk0IOKAkyB1bmlmaWVkIGxvY2FsIGRlbW9uc3RyYXRpb24gY2FydCAoZG9uYXRpb25zLCByZXdhcmRzIGFuZCByYWNlIHJlZ2lzdHJhdGlvbnMpLgogICBBIGNsaWVudC1zaWRlIHByb3RvdHlwZSBvbmx5LiBOZXZlciBzdWJtaXRzIGEgY2hhcmdlLCByZXNlcnZhdGlvbiBvciBwYXJ0aWNpcGFudCByZWNvcmQuICovCihmdW5jdGlvbigpewondXNlIHN0cmljdCc7CmNvbnN0IHN0b3JhZ2VJZD0naGFtLWNhcnQtc2VlZCc7CmxldCBzZWVkPW51bGw7CnRyeXtzZWVkPUpTT04ucGFyc2UoZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoc3RvcmFnZUlkKT8udGV4dENvbnRlbnR8fCdudWxsJyk7fWNhdGNoKF8pe3NlZWQ9bnVsbDt9CmNvbnN0IHNvdXJjZT0oKT0+e3RyeXtpZih0eXBlb2Ygc3RhdGUhPT0ndW5kZWZpbmVkJyYmc3RhdGU/LmNvbnRlbnQpcmV0dXJuIHN0YXRlO31jYXRjaChfKXt9cmV0dXJuIHNlZWQ/LmNhbXBhaWdufHx7Y29udGVudDp7ZG9uYXRlOntib3hBbW91bnRzOltdfSxyZXdhcmRzOntpdGVtczpbXX19LG1hbmFnZW1lbnQ6e21vZHVsZXM6e3JhY2VzOntpdGVtczpbXX19fX07fTsKbGV0IGVudHJpZXM9QXJyYXkuaXNBcnJheShzZWVkPy5jYXJ0KT9zZWVkLmNhcnQubWFwKHg9Pih7Li4ueH0pKTpbXTsKbGV0IGFjdGl2ZURpYWxvZz1udWxsLCBtb2RlPSdjYXJ0JywgZmVlZGJhY2s9Jyc7CmNvbnN0IGN1cnJlbmN5PW49Pm5ldyBJbnRsLk51bWJlckZvcm1hdCgnaGUtSUwnLHtzdHlsZTonY3VycmVuY3knLGN1cnJlbmN5OidJTFMnLG1heGltdW1GcmFjdGlvbkRpZ2l0czowfSkuZm9ybWF0KE51bWJlcihuKXx8MCk7CmNvbnN0IGNsZWFuPXM9PlN0cmluZyhzPz8nJykucmVwbGFjZSgvWyY8PiInXS9nLGM9Pih7JyYnOicmYW1wOycsJzwnOicmbHQ7JywnPic6JyZndDsnLCciJzonJnF1b3Q7JywiJyI6JyYjMzk7J31bY10pKTsKY29uc3QgaWQ9KCk9PlN0cmluZyhEYXRlLm5vdygpKSsnLScrTWF0aC5yYW5kb20oKS50b1N0cmluZygzNikuc2xpY2UoMiw4KTsKY29uc3Qgc3ZnPSc8c3ZnIHZpZXdCb3g9IjAgMCAyNCAyNCIgd2lkdGg9IjIyIiBoZWlnaHQ9IjIyIiBmaWxsPSJub25lIiBzdHJva2U9ImN1cnJlbnRDb2xvciIgc3Ryb2tlLXdpZHRoPSIxLjkiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCIgYXJpYS1oaWRkZW49InRydWUiPjxwYXRoIGQ9Ik0zIDRoMmwyLjQgMTEuMmEyIDIgMCAwIDAgMiAxLjZIMTlhMiAyIDAgMCAwIDItMS42TDIyIDhINiIvPjxjaXJjbGUgY3g9IjEwIiBjeT0iMjAiIHI9IjEiLz48Y2lyY2xlIGN4PSIxOSIgY3k9IjIwIiByPSIxIi8+PC9zdmc+JzsKY29uc3QgdG90YWxMaW5lPXg9PigreC5wcmljZXx8MCkqTWF0aC5tYXgoMSwreC5xdHl8fDEpKih4LmtpbmQ9PT0nZG9uYXRpb24nJiZ4LnJlY3VycmluZz9NYXRoLm1heCgxLCt4Lm1vbnRoc3x8MSk6MSk7CmNvbnN0IGdyYW5kVG90YWw9KCk9PmVudHJpZXMucmVkdWNlKChhLHgpPT5hK3RvdGFsTGluZSh4KSwwKTsKY29uc3QgZHVlTm93PSgpPT5lbnRyaWVzLnJlZHVjZSgoYSx4KT0+YSsoK3gucHJpY2V8fDApKk1hdGgubWF4KDEsK3gucXR5fHwxKSwwKTsKY29uc3QgY291bnQ9KCk9PmVudHJpZXMucmVkdWNlKChuLHgpPT5uK01hdGgubWF4KDEsK3gucXR5fHwxKSwwKTsKZnVuY3Rpb24gbm90aWZ5KHRleHQpewogbGV0IG49ZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2hhbUNhcnRUb2FzdCcpO2lmKCFuKXtuPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RpdicpO24uaWQ9J2hhbUNhcnRUb2FzdCc7bi5jbGFzc05hbWU9J2hhbS1jYXJ0LXRvYXN0JztuLnNldEF0dHJpYnV0ZSgncm9sZScsJ3N0YXR1cycpO2RvY3VtZW50LmJvZHkuYXBwZW5kKG4pfQogbi50ZXh0Q29udGVudD10ZXh0O24uY2xhc3NMaXN0LmFkZCgnc2hvdycpO2NsZWFyVGltZW91dChuLl90aW1lcik7bi5fdGltZXI9c2V0VGltZW91dCgoKT0+bi5jbGFzc0xpc3QucmVtb3ZlKCdzaG93JyksMjEwMCk7Cn0KZnVuY3Rpb24gbW91bnQoKXsKIGNvbnN0IHByZXZpZXc9ZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3ByZXZpZXcnKTtpZighcHJldmlldylyZXR1cm47CiBjb25zdCBjb250cm9scz1wcmV2aWV3LnF1ZXJ5U2VsZWN0b3IoJ1tkYXRhLXBhcnQ9ImhlYWRlciJdIC5jYW1wYWlnbi1oZWFkZXIgLmhlYWRlci1jb250cm9scycpfHxwcmV2aWV3LnF1ZXJ5U2VsZWN0b3IoJy5jYW1wYWlnbi1oZWFkZXIgLmhlYWRlci1jb250cm9scycpOwogaWYoY29udHJvbHMmJiFjb250cm9scy5xdWVyeVNlbGVjdG9yKCdbZGF0YS1oYW0tY2FydC10cmlnZ2VyXScpKXsKICBjb25zdCBiPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2J1dHRvbicpO2IudHlwZT0nYnV0dG9uJztiLmNsYXNzTmFtZT0naGFtLWNhcnQtaGVhZGVyLWJ1dHRvbic7Yi5kYXRhc2V0LmhhbUNhcnRUcmlnZ2VyPScnO2IuaW5uZXJIVE1MPXN2ZysnPHNwYW4gY2xhc3M9ImhhbS1jYXJ0LWNvdW50IiBhcmlhLWxpdmU9InBvbGl0ZSI+MDwvc3Bhbj4nO2NvbnRyb2xzLnByZXBlbmQoYik7CiB9CiByZWZyZXNoKCk7Cn0KZnVuY3Rpb24gcmVmcmVzaCgpewogZG9jdW1lbnQucXVlcnlTZWxlY3RvckFsbCgnW2RhdGEtaGFtLWNhcnQtdHJpZ2dlcl0nKS5mb3JFYWNoKGI9PnsKICBjb25zdCBiYWRnZT1iLnF1ZXJ5U2VsZWN0b3IoJy5oYW0tY2FydC1jb3VudCcpO2lmKGJhZGdlKWJhZGdlLnRleHRDb250ZW50PVN0cmluZyhjb3VudCgpKTsKICBiLnNldEF0dHJpYnV0ZSgnYXJpYS1sYWJlbCcsJ9eh15wg16fXoNeZ15XXqiwgJytjb3VudCgpKycg16TXqNeZ15jXmdedJyk7Yi5zZXRBdHRyaWJ1dGUoJ3RpdGxlJywn16HXnCDXp9eg15nXldeqIMK3ICcrY291bnQoKSsnINek16jXmdeY15nXnScpOwogIGIuY2xhc3NMaXN0LnRvZ2dsZSgnaGFzLWl0ZW1zJyxjb3VudCgpPjApOwogfSk7Cn0KZnVuY3Rpb24gYWRkUmV3YXJkKGluZGV4KXsKIGNvbnN0IHI9c291cmNlKCkuY29udGVudD8ucmV3YXJkcz8uaXRlbXM/LltpbmRleF07aWYoIXIpcmV0dXJuIGZhbHNlOwogY29uc3QgcHJpY2U9TnVtYmVyKHIuYW1vdW50KTtpZighTnVtYmVyLmlzRmluaXRlKHByaWNlKXx8cHJpY2U8MCl7bm90aWZ5KCfXnteX15nXqCDXlNeq16nXldeo15Qg15DXmdeg15Ug16rXp9eZ158nKTtyZXR1cm4gZmFsc2U7fQogY29uc3QgbWF0Y2g9ZW50cmllcy5maW5kKHg9Pngua2luZD09PSdyZXdhcmQnJiZ4LnNvdXJjZUluZGV4PT09aW5kZXgpOwogY29uc3QgY3VycmVudD1tYXRjaD8ucXR5fHwwOwogaWYoci5zdG9ja0VuYWJsZWQmJmN1cnJlbnQ+PU51bWJlcihyLnF1YW50aXR5fHwwKSl7bm90aWZ5KCfXnNeQINeg15XXqteoINee15zXkNeZINec16rXqdeV16jXlCDXlNeW15UnKTtyZXR1cm4gZmFsc2U7fQogaWYobWF0Y2gpbWF0Y2gucXR5Kys7ZWxzZSBlbnRyaWVzLnB1c2goe3VpZDppZCgpLGtpbmQ6J3Jld2FyZCcsc291cmNlSW5kZXg6aW5kZXgsdGl0bGU6U3RyaW5nKHIubmFtZXx8J9eq16nXldeo15QnKSxpbmZvOlN0cmluZyhyLmRlc2NyaXB0aW9ufHwnJykscHJpY2UscXR5OjF9KTsKIHJlZnJlc2goKTtub3RpZnkoJ9eU16rXqdeV16jXlCDXoNeV16HXpNeUINec16HXnCcpO3JldHVybiB0cnVlOwp9CmZ1bmN0aW9uIGFkZERvbmF0aW9uKGJveCl7CiBpZighYm94KXJldHVybiBmYWxzZTsKIGNvbnN0IGNob3Nlbj1ib3gucXVlcnlTZWxlY3RvcignW2RhdGEtZG9uYXRpb24tY2hvaWNlXS5kb25hdGlvbi1zZWxlY3RlZCxbZGF0YS1kb25hdGlvbi1jaG9pY2VdLmlzLWNob3NlbixbZGF0YS1kb25hdGlvbi1vdGhlcl0uZG9uYXRpb24tc2VsZWN0ZWQsW2RhdGEtZG9uYXRpb24tb3RoZXJdLmlzLWNob3NlbicpOwogY29uc3QgZG9uYXRlPXNvdXJjZSgpLmNvbnRlbnQ/LmRvbmF0ZXx8e307CiBsZXQgYW1vdW50PTAscmVjdXJyaW5nPWZhbHNlLG1vbnRocz0xOwogaWYoY2hvc2VuPy5oYXNBdHRyaWJ1dGUoJ2RhdGEtZG9uYXRpb24tb3RoZXInKSl7CiAgY29uc3QgaW5wdXQ9Ym94LnF1ZXJ5U2VsZWN0b3IoJy5kb25hdGlvbi1jdXN0b20tZW50cnkgaW5wdXQnKTthbW91bnQ9TnVtYmVyKFN0cmluZyhpbnB1dD8udmFsdWV8fCcnKS5yZXBsYWNlKC9b4oKqLFxzXS9nLCcnKSk7CiB9ZWxzZXsKICBjb25zdCBpbmRleD1OdW1iZXIoY2hvc2VuPy5kYXRhc2V0LmRvbmF0aW9uQ2hvaWNlPz8wKTtjb25zdCBwcmVzZXQ9ZG9uYXRlLmJveEFtb3VudHM/LltpbmRleF07CiAgaWYoIXByZXNldCl7bm90aWZ5KCfXkdeX16jXlSDXqteX15nXnNeUINeh15vXldedINec16rXqNeV157XlCcpO3JldHVybiBmYWxzZTt9CiAgYW1vdW50PU51bWJlcihwcmVzZXQuYW1vdW50KTtyZWN1cnJpbmc9cHJlc2V0LmtpbmQ9PT0ncmVjdXJyaW5nJzttb250aHM9cmVjdXJyaW5nP01hdGgubWF4KDEsTWF0aC5mbG9vcihOdW1iZXIocHJlc2V0Lm1vbnRocyl8fDEpKToxOwogfQogaWYoIU51bWJlci5pc0Zpbml0ZShhbW91bnQpfHxhbW91bnQ8PTApe25vdGlmeSgn15nXqSDXnNeU15bXmdefINeh15vXldedINeq16jXldee15Qg16rXp9eZ158nKTtib3gucXVlcnlTZWxlY3RvcignLmRvbmF0aW9uLWN1c3RvbS1lbnRyeSBpbnB1dCcpPy5mb2N1cygpO3JldHVybiBmYWxzZTt9CiBlbnRyaWVzLnB1c2goe3VpZDppZCgpLGtpbmQ6J2RvbmF0aW9uJyxwcmljZTphbW91bnQscXR5OjEscmVjdXJyaW5nLG1vbnRocyx0aXRsZTpyZWN1cnJpbmc/J9eq16jXldee15Qg15fXldeT16nXmdeqJzon16rXqNeV157XlCDXl9eT1r7XpNei157XmdeqJyxpbmZvOnJlY3VycmluZz9gJHttb250aHN9INeX15XXk9ep15nXnSDCtyAke2N1cnJlbmN5KGFtb3VudCl9INec15fXldeT16lgOifXnNee16LXnyDXlNen157XpNeZ15nXnyd9KTsKIHJlZnJlc2goKTtub3RpZnkoJ9eU16rXqNeV157XlCDXoNeV16HXpNeUINec16HXnCcpO3JldHVybiB0cnVlOwp9CmZ1bmN0aW9uIGFkZFJhY2UoZGF0YSl7CiBpZighZGF0YXx8IU51bWJlci5pc0Zpbml0ZSgrZGF0YS51bml0UHJpY2UpfHwrZGF0YS51bml0UHJpY2U8MClyZXR1cm4gZmFsc2U7CiBjb25zdCBwYXJ0aWNpcGFudHM9QXJyYXkuaXNBcnJheShkYXRhLnBhcnRpY2lwYW50cyk/ZGF0YS5wYXJ0aWNpcGFudHM6W107CiBjb25zdCBxdHk9cGFydGljaXBhbnRzLmxlbmd0aHx8TWF0aC5tYXgoMSxNYXRoLmZsb29yKE51bWJlcihkYXRhLnF0eSl8fDEpKTsKIGVudHJpZXMucHVzaCh7dWlkOmlkKCksa2luZDoncmFjZScsc291cmNlSW5kZXg6ZGF0YS5yYWNlSW5kZXgsdGl0bGU6U3RyaW5nKGRhdGEudGl0bGV8fCfXlNeo16nXnteUINec157Xmdeo15XXpScpLGluZm86U3RyaW5nKGRhdGEudHlwZXx8J9eU16jXqdee15Qg16jXkteZ15zXlCcpLHByaWNlOk51bWJlcihkYXRhLnVuaXRQcmljZSkscXR5LHBhcnRpY2lwYW50czpwYXJ0aWNpcGFudHMubWFwKHA9Pih7Li4ucH0pKSxjb250YWN0OmRhdGEuY29udGFjdD97Li4uZGF0YS5jb250YWN0fTpudWxsfSk7CiByZWZyZXNoKCk7bm90aWZ5KCfXlNeU16jXqdee15Qg16DXldeh16TXlCDXnNeh15wnKTtyZXR1cm4gdHJ1ZTsKfQpjb25zdCBraW5kcz17ZG9uYXRpb246J9eq16jXldee15QnLHJld2FyZDon16rXqdeV16jXlCcscmFjZTon15TXqNep157XlCDXnNee15nXqNeV16UnfTsKY29uc3Qgcm93PSh4LGkpPT5gPGFydGljbGUgY2xhc3M9ImhhbS1jYXJ0LXJvdyI+PGRpdiBjbGFzcz0iaGFtLWNhcnQtcm93LWtpbmQiPiR7a2luZHNbeC5raW5kXXx8J9ek16jXmdeYJ308L2Rpdj48ZGl2IGNsYXNzPSJoYW0tY2FydC1yb3ctbWFpbiI+PGRpdiBjbGFzcz0iaGFtLWNhcnQtcm93LWhlYWQiPjxzdHJvbmc+JHtjbGVhbih4LnRpdGxlKX08L3N0cm9uZz48YnV0dG9uIHR5cGU9ImJ1dHRvbiIgZGF0YS1oYW0tY2FydC1yZW1vdmU9IiR7aX0iIGFyaWEtbGFiZWw9IteU16HXqCAke2NsZWFuKHgudGl0bGUpfSIgdGl0bGU9IteU16HXqCI+w5c8L2J1dHRvbj48L2Rpdj48c21hbGw+JHtjbGVhbih4LmluZm98fCcnKX0ke3gua2luZD09PSdyYWNlJz8nIMK3ICcreC5xdHkrJyDXntep16rXqtek15nXnSc6Jyd9PC9zbWFsbD48ZGl2IGNsYXNzPSJoYW0tY2FydC1yb3ctYm90dG9tIj4ke3gua2luZD09PSdyZXdhcmQnP2A8ZGl2IGNsYXNzPSJoYW0tY2FydC1xdHkiIGFyaWEtbGFiZWw9Iteb157XldeqIj48YnV0dG9uIHR5cGU9ImJ1dHRvbiIgZGF0YS1oYW0tY2FydC1xdHk9IiR7aX0iIGRhdGEtZGVsdGE9Ii0xIiBhcmlhLWxhYmVsPSLXlNek15fXqiDXm9ee15XXqiI+4oiSPC9idXR0b24+PGI+JHt4LnF0eX08L2I+PGJ1dHRvbiB0eXBlPSJidXR0b24iIGRhdGEtaGFtLWNhcnQtcXR5PSIke2l9IiBkYXRhLWRlbHRhPSIxIiBhcmlhLWxhYmVsPSLXlNeS15PXnCDXm9ee15XXqiI+KzwvYnV0dG9uPjwvZGl2PmA6YDxzcGFuIGNsYXNzPSJoYW0tY2FydC11bml0Ij4ke3gua2luZD09PSdkb25hdGlvbicmJngucmVjdXJyaW5nP2NsZWFuKGAke3gubW9udGhzfSDXqtep15zXldee15nXnWApOngua2luZD09PSdyYWNlJz94LnF0eSsnINee16nXqteq16TXmdedJzon16TXqNeZ15gg15DXl9eTJ308L3NwYW4+YH08Yj4ke2N1cnJlbmN5KHRvdGFsTGluZSh4KSl9PC9iPjwvZGl2PjwvZGl2PjwvYXJ0aWNsZT5gOwpjb25zdCBoYXNSZWN1cnJpbmc9KCk9PmVudHJpZXMuc29tZSh4PT54LnJlY3VycmluZyk7CmZ1bmN0aW9uIGRyYXcoKXsKIGlmKCFhY3RpdmVEaWFsb2cpcmV0dXJuOwogY29uc3QgZGlzYWJsZWQ9ZW50cmllcy5sZW5ndGg9PT0wOwogY29uc3QgY2FydEJvZHk9YDxkaXYgY2xhc3M9ImhhbS1jYXJ0LWxpbmVzIj4ke2VudHJpZXMubGVuZ3RoP2VudHJpZXMubWFwKHJvdykuam9pbignJyk6JzxkaXYgY2xhc3M9ImhhbS1jYXJ0LWVtcHR5Ij48c3Bhbj4ke3N2Z308L3NwYW4+PGgzPteU16HXnCDXqdec15vXnSDXqNeZ16c8L2gzPjxwPteR15fXqNeVINeq16jXldee15QsINeq16nXldeo15Qg15DXlSDXlNeo16nXnteUINec157Xmdeo15XXpSDXldeU16TXqNeZ15jXmdedINeZ15XXpNeZ16LXlSDXm9eQ158uPC9wPjwvZGl2Pid9PC9kaXY+PGRpdiBjbGFzcz0iaGFtLWNhcnQtc3VtbWFyeSI+PGRpdj48c3Bhbj7XodeaINeU15TXltee16DXlCR7aGFzUmVjdXJyaW5nKCk/JyAo15vXldec15wg16rXqdec15XXnteZ150g16LXqteZ15PXmdeZ150pJzonJ308L3NwYW4+PHN0cm9uZz4ke2N1cnJlbmN5KGdyYW5kVG90YWwoKSl9PC9zdHJvbmc+PC9kaXY+JHtoYXNSZWN1cnJpbmcoKT9gPHNtYWxsPtec16rXqdec15XXnSDXm9ei16ogKNeU16LXqNeb15QpOiAke2N1cnJlbmN5KGR1ZU5vdygpKX0gwrcg15nXqteo16og15TXqteo15XXnteV16og15TXl9eV15PXqdeZ15XXqiDXqteX15XXmdeRINeR16LXqteZ15MsINeR15vXpNeV16Mg15zXnteg15LXoNeV158g15TXl9eZ15XXkS48L3NtYWxsPmA6Jyd9PC9kaXY+YDsKIGNvbnN0IGNoZWNrb3V0Qm9keT1gPGRpdiBjbGFzcz0iaGFtLWNhcnQtY2hlY2tvdXQiPjxidXR0b24gdHlwZT0iYnV0dG9uIiBjbGFzcz0iaGFtLWNhcnQtYmFjayIgZGF0YS1oYW0tY2FydC1iYWNrPuKGkiDXl9eW16jXlCDXnNeh15w8L2J1dHRvbj48cD7XpNeo15jXmSDXlNen16nXqCDXnNeU15bXnteg15Q8L3A+PGZvcm0gaWQ9ImhhbUNhcnRDaGVja291dEZvcm0iIGNsYXNzPSJoYW0tY2FydC1mb3JtIj48bGFiZWw+16nXnSDXntec15A8aW5wdXQgYXV0b2NvbXBsZXRlPSJuYW1lIiBuYW1lPSJmdWxsTmFtZSIgcmVxdWlyZWQgbWlubGVuZ3RoPSIyIiBwbGFjZWhvbGRlcj0i16nXnSDXpNeo15jXmSDXldee16nXpNeX15QiPjwvbGFiZWw+PGxhYmVsPteY15zXpNeV1588aW5wdXQgdHlwZT0idGVsIiBhdXRvY29tcGxldGU9InRlbCIgbmFtZT0icGhvbmUiIHJlcXVpcmVkIG1pbmxlbmd0aD0iNyIgcGxhY2Vob2xkZXI9IjA1MC0wMDAwMDAwIj48L2xhYmVsPjxsYWJlbD7Xk9eV15DXtNecINec16fXkdec16og16HXmdeb15XXnTxpbnB1dCB0eXBlPSJlbWFpbCIgYXV0b2NvbXBsZXRlPSJlbWFpbCIgbmFtZT0iZW1haWwiIHJlcXVpcmVkIHBsYWNlaG9sZGVyPSJuYW1lQGV4YW1wbGUuY29tIj48L2xhYmVsPjwvZm9ybT48ZGl2IGNsYXNzPSJoYW0tY2FydC1jaGVja291dC1icmVha2Rvd24iPjxzcGFuPiR7Y291bnQoKX0g16TXqNeZ15jXmdedINeR16HXnDwvc3Bhbj48c3Ryb25nPiR7Y3VycmVuY3koZ3JhbmRUb3RhbCgpKX08L3N0cm9uZz48L2Rpdj48cCBjbGFzcz0iaGFtLWNhcnQtbm90ZSI+15bXldeU15kg15TXk9ee15nXmdeqINeq16nXnNeV150g15HXnNeR15MuINeQ15nXnyDXl9eZ15HXldeoINec16HXnNeZ16fXlCwg15zXkCDXnteq15HXpteiINeX15nXldeRINeV15zXkCDXoNeo16nXnteZ150g157Xqdeq16rXpNeZ150g15HXqdeo16ouPC9wPjwvZGl2PmA7CiBhY3RpdmVEaWFsb2cuaW5uZXJIVE1MPWA8ZGl2IGNsYXNzPSJoYW0tY2FydC1zaGVsbCIgZGlyPSJydGwiPjxoZWFkZXIgY2xhc3M9ImhhbS1jYXJ0LXRvcCI+PGRpdiBjbGFzcz0iaGFtLWNhcnQtaGVhZGluZyI+PHNwYW4gY2xhc3M9ImhhbS1jYXJ0LW1hcmsiPiR7c3ZnfTwvc3Bhbj48ZGl2PjxzbWFsbD5IQU1PTllNIMK3INeh15wg157XqdeV16rXozwvc21hbGw+PGgyPiR7bW9kZT09PSdjYXJ0Jz8n16HXnCDXlNen16DXmdeV16og16nXnNeZJzon16HXmdeb15XXnSDXldee16LXkdeoINec16rXqdec15XXnSd9PC9oMj48L2Rpdj48L2Rpdj48YnV0dG9uIHR5cGU9ImJ1dHRvbiIgY2xhc3M9ImhhbS1jYXJ0LWNsb3NlIiBkYXRhLWhhbS1jYXJ0LWNsb3NlIGFyaWEtbGFiZWw9Iteh15LXmdeo16og15TXodecIj7DlzwvYnV0dG9uPjwvaGVhZGVyPjxkaXYgY2xhc3M9ImhhbS1jYXJ0LWJvZHkiPiR7bW9kZT09PSdjYXJ0Jz9jYXJ0Qm9keTpjaGVja291dEJvZHl9PC9kaXY+JHtmZWVkYmFjaz9gPGRpdiBjbGFzcz0iaGFtLWNhcnQtZmVlZGJhY2siIHJvbGU9InN0YXR1cyI+JHtjbGVhbihmZWVkYmFjayl9PC9kaXY+YDonJ308Zm9vdGVyIGNsYXNzPSJoYW0tY2FydC1mb290ZXIiPiR7bW9kZT09PSdjYXJ0Jz9gPGJ1dHRvbiBjbGFzcz0iaGFtLWNhcnQtc2Vjb25kYXJ5IiB0eXBlPSJidXR0b24iIGRhdGEtaGFtLWNhcnQtY2xvc2U+15TXntep15og15HXp9ee16TXmdeZ1588L2J1dHRvbj48YnV0dG9uIGNsYXNzPSJoYW0tY2FydC1wcmltYXJ5IiB0eXBlPSJidXR0b24iIGRhdGEtaGFtLWNhcnQtY2hlY2tvdXQgJHtkaXNhYmxlZD8nZGlzYWJsZWQnOicnfT7Xntei15HXqCDXnNeq16nXnNeV150gPHNwYW4+4oaQPC9zcGFuPjwvYnV0dG9uPmA6YDxidXR0b24gY2xhc3M9ImhhbS1jYXJ0LXByaW1hcnkiIHR5cGU9ImJ1dHRvbiIgZGF0YS1oYW0tY2FydC1maW5pc2g+15TXntep15og15zXodec15nXp9eUIMK3INeU15PXktee15Qg15HXnNeR15MgPHNwYW4+4oaQPC9zcGFuPjwvYnV0dG9uPmB9PC9mb290ZXI+PC9kaXY+YDsKfQpmdW5jdGlvbiBvcGVuKGNoZWNrb3V0PWZhbHNlKXsKIGNvbnN0IG9sZD1kb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnaGFtVW5pZmllZENhcnREaWFsb2cnKTtpZihvbGQpe3RyeXtvbGQuY2xvc2UoKTt9Y2F0Y2goXyl7fW9sZC5yZW1vdmUoKTt9CiBhY3RpdmVEaWFsb2c9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnZGlhbG9nJyk7YWN0aXZlRGlhbG9nLmlkPSdoYW1VbmlmaWVkQ2FydERpYWxvZyc7YWN0aXZlRGlhbG9nLmNsYXNzTmFtZT0naGFtLWNhcnQtcGFuZWwnO2FjdGl2ZURpYWxvZy5zZXRBdHRyaWJ1dGUoJ2FyaWEtbGFiZWwnLCfXodecINeU16fXoNeZ15XXqiDXqdecINeU16fXntek15nXmdefJyk7ZG9jdW1lbnQuYm9keS5hcHBlbmQoYWN0aXZlRGlhbG9nKTsKIG1vZGU9Y2hlY2tvdXQmJmVudHJpZXMubGVuZ3RoPydjaGVja291dCc6J2NhcnQnO2ZlZWRiYWNrPScnO2RyYXcoKTsKIGNvbnN0IGRpYWxvZz1hY3RpdmVEaWFsb2c7CiBkaWFsb2cuYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLGU9PnsKICBpZihlLnRhcmdldD09PWRpYWxvZ3x8ZS50YXJnZXQuY2xvc2VzdCgnW2RhdGEtaGFtLWNhcnQtY2xvc2VdJykpe2RpYWxvZy5jbG9zZSgpO3JldHVybjt9CiAgY29uc3QgcmVtPWUudGFyZ2V0LmNsb3Nlc3QoJ1tkYXRhLWhhbS1jYXJ0LXJlbW92ZV0nKTtpZihyZW0pe2VudHJpZXMuc3BsaWNlKE51bWJlcihyZW0uZGF0YXNldC5oYW1DYXJ0UmVtb3ZlKSwxKTtyZWZyZXNoKCk7ZHJhdygpO3JldHVybjt9CiAgY29uc3QgcGx1cz1lLnRhcmdldC5jbG9zZXN0KCdbZGF0YS1oYW0tY2FydC1xdHldJyk7aWYocGx1cyl7Y29uc3QgaT1OdW1iZXIocGx1cy5kYXRhc2V0LmhhbUNhcnRRdHkpLGl0ZW09ZW50cmllc1tpXTtpZighaXRlbSlyZXR1cm47Y29uc3QgcT1NYXRoLm1heCgxLChpdGVtLnF0eXx8MSkrTnVtYmVyKHBsdXMuZGF0YXNldC5kZWx0YSkpO2NvbnN0IG9yaWdpbmFsPXNvdXJjZSgpLmNvbnRlbnQ/LnJld2FyZHM/Lml0ZW1zPy5baXRlbS5zb3VyY2VJbmRleF07aWYoaXRlbS5raW5kPT09J3Jld2FyZCcmJm9yaWdpbmFsPy5zdG9ja0VuYWJsZWQmJnE+TnVtYmVyKG9yaWdpbmFsLnF1YW50aXR5fHwwKSl7bm90aWZ5KCfXnNeQINeg15nXqtefINec16LXkdeV16gg15DXqiDXlNee15zXkNeZINeU15bXnteZ158nKTtyZXR1cm47fWl0ZW0ucXR5PXE7cmVmcmVzaCgpO2RyYXcoKTtyZXR1cm47fQogIGlmKGUudGFyZ2V0LmNsb3Nlc3QoJ1tkYXRhLWhhbS1jYXJ0LWNoZWNrb3V0XScpKXttb2RlPSdjaGVja291dCc7ZmVlZGJhY2s9Jyc7ZHJhdygpO3JldHVybjt9CiAgaWYoZS50YXJnZXQuY2xvc2VzdCgnW2RhdGEtaGFtLWNhcnQtYmFja10nKSl7bW9kZT0nY2FydCc7ZmVlZGJhY2s9Jyc7ZHJhdygpO3JldHVybjt9CiAgaWYoZS50YXJnZXQuY2xvc2VzdCgnW2RhdGEtaGFtLWNhcnQtZmluaXNoXScpKXsKICAgY29uc3QgZm9ybT1kaWFsb2cucXVlcnlTZWxlY3RvcignI2hhbUNhcnRDaGVja291dEZvcm0nKTtpZighZm9ybT8ucmVwb3J0VmFsaWRpdHkoKSlyZXR1cm47CiAgIGZlZWRiYWNrPSfXlNek16jXmNeZ150g15TXldeW16DXlSDXkdeU16bXnNeX15Qg15zXlNeT15LXnteULiDXkdep15zXkSDXlteUINeQ15nXnyDXodec15nXp9eUINek16LXmdec15QsINec15Ag15HXldem16Ig15fXmdeV15Eg15XXnNeQINeg15XXpteo15Qg15TXltee16DXlC4nOwogICBkcmF3KCk7ZGlhbG9nLnF1ZXJ5U2VsZWN0b3IoJy5oYW0tY2FydC1mZWVkYmFjaycpPy5zY3JvbGxJbnRvVmlldyh7YmxvY2s6J25lYXJlc3QnLGJlaGF2aW9yOidzbW9vdGgnfSk7CiAgfQogfSk7CiBkaWFsb2cuYWRkRXZlbnRMaXN0ZW5lcignY2xvc2UnLCgpPT57aWYoYWN0aXZlRGlhbG9nPT09ZGlhbG9nKWFjdGl2ZURpYWxvZz1udWxsO2RpYWxvZy5yZW1vdmUoKTt9KTsKIGRpYWxvZy5zaG93TW9kYWwoKTtkaWFsb2cucXVlcnlTZWxlY3RvcignLmhhbS1jYXJ0LWNsb3NlJyk/LmZvY3VzKHtwcmV2ZW50U2Nyb2xsOnRydWV9KTsKfQpmdW5jdGlvbiBwdWJsaWNSYWNlKGluZGV4KXsKIGNvbnN0IHI9c291cmNlKCkubWFuYWdlbWVudD8ubW9kdWxlcz8ucmFjZXM/Lml0ZW1zPy5baW5kZXhdO2lmKCFyKXJldHVybjsKIGNvbnN0IG9wdGlvbnM9KHIudXNlUmVnaXN0cmF0aW9uVHlwZXMmJkFycmF5LmlzQXJyYXkoci5yZWdpc3RyYXRpb25UeXBlcyk/ci5yZWdpc3RyYXRpb25UeXBlczpbXSkuZmlsdGVyKHg9PngudGl0bGUpfHxbe2lkOidiYXNlJyx0aXRsZTon15TXqNep157XlCDXqNeS15nXnNeUJyxwcmljZTpOdW1iZXIoci5wcmljZSl8fDB9XTsKIGNvbnN0IGQ9ZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnZGlhbG9nJyk7ZC5jbGFzc05hbWU9J2hhbS1jYXJ0LXJhY2UtbW9kYWwnO2QuaW5uZXJIVE1MPWA8Zm9ybSBtZXRob2Q9ImRpYWxvZyIgZGlyPSJydGwiPjxkaXYgY2xhc3M9ImhhbS1jYXJ0LXJhY2UtaGVhZCI+PGgyPteU16jXqdee15Qg15wke2NsZWFuKHIudGl0bGV8fCfXnteZ16jXldelJyl9PC9oMj48YnV0dG9uIHZhbHVlPSJjYW5jZWwiIGFyaWEtbGFiZWw9Iteh15LXmdeo15QiIHR5cGU9InN1Ym1pdCI+w5c8L2J1dHRvbj48L2Rpdj48bGFiZWw+16HXldeSINeU16jXqdee15Q8c2VsZWN0IG5hbWU9InR5cGUiPiR7b3B0aW9ucy5tYXAoKHYsaSk9PmA8b3B0aW9uIHZhbHVlPSIke2l9Ij4ke2NsZWFuKHYudGl0bGUpfSDCtyAke2N1cnJlbmN5KHYucHJpY2UpfTwvb3B0aW9uPmApLmpvaW4oJycpfTwvc2VsZWN0PjwvbGFiZWw+PGxhYmVsPtee16HXpNeoINee16nXqteq16TXmdedPGlucHV0IG5hbWU9InF0eSIgdHlwZT0ibnVtYmVyIiBpbnB1dG1vZGU9Im51bWVyaWMiIG1pbj0iMSIgbWF4PSIke01hdGgubWF4KDEsTnVtYmVyKHIubWF4UGVyT3JkZXIpfHw5OSl9IiB2YWx1ZT0iMSIgcmVxdWlyZWQ+PC9sYWJlbD48bGFiZWw+16nXnSDXkNeZ16kg16fXqdeoPGlucHV0IG5hbWU9ImNvbnRhY3QiIHJlcXVpcmVkIG1pbmxlbmd0aD0iMiIgcGxhY2Vob2xkZXI9Itep150g157XnNeQIj48L2xhYmVsPjxkaXYgY2xhc3M9ImhhbS1jYXJ0LXJhY2UtYWN0aW9ucyI+PGJ1dHRvbiB2YWx1ZT0iY2FuY2VsIiB0eXBlPSJzdWJtaXQiPteR15nXmNeV15w8L2J1dHRvbj48YnV0dG9uIHZhbHVlPSJhZGQiIHR5cGU9InN1Ym1pdCI+15TXldeh16TXlCDXnNeh15w8L2J1dHRvbj48YnV0dG9uIHZhbHVlPSJjaGVja291dCIgdHlwZT0ic3VibWl0Ij7XnNeq16nXnNeV150g16LXm9ep15nXlTwvYnV0dG9uPjwvZGl2PjxzbWFsbD7XlNeT157XmdeUINeR15zXkdeTIMK3INeQ15nXnyDXqNeZ16nXldedINeQ157Xmdeq15kg15zXnteZ16jXldelLjwvc21hbGw+PC9mb3JtPmA7CiBkb2N1bWVudC5ib2R5LmFwcGVuZChkKTtkLmFkZEV2ZW50TGlzdGVuZXIoJ2Nsb3NlJywoKT0+e2NvbnN0IGFjdGlvbj1kLnJldHVyblZhbHVlO2lmKGFjdGlvbj09PSdhZGQnfHxhY3Rpb249PT0nY2hlY2tvdXQnKXtjb25zdCBmPWQucXVlcnlTZWxlY3RvcignZm9ybScpLG9wdD1vcHRpb25zW051bWJlcihmLmVsZW1lbnRzLnR5cGUudmFsdWUpXSxxdHk9TWF0aC5taW4oOTksTWF0aC5tYXgoMSxOdW1iZXIoZi5lbGVtZW50cy5xdHkudmFsdWUpfHwxKSk7Y29uc3QgcGVyc29uPWYuZWxlbWVudHMuY29udGFjdC52YWx1ZS50cmltKCk7aWYocGVyc29uKXthZGRSYWNlKHtyYWNlSW5kZXg6aW5kZXgsdGl0bGU6ci50aXRsZSx0eXBlOm9wdC50aXRsZSx1bml0UHJpY2U6b3B0LnByaWNlLHF0eSxjb250YWN0OntuYW1lOnBlcnNvbn0scGFydGljaXBhbnRzOkFycmF5LmZyb20oe2xlbmd0aDpxdHl9LCgpPT4oe2Z1bGxOYW1lOnBlcnNvbn0pKX0pO2lmKGFjdGlvbj09PSdjaGVja291dCcpb3Blbih0cnVlKTt9fWQucmVtb3ZlKCk7fSk7ZC5zaG93TW9kYWwoKTsKfQpmdW5jdGlvbiByZXNldCgpe2VudHJpZXM9W107cmVmcmVzaCgpO2lmKGFjdGl2ZURpYWxvZylkcmF3KCk7fQpmdW5jdGlvbiBleHBvcnRDYXJ0KCl7cmV0dXJuIGVudHJpZXMubWFwKHg9Pih7Li4ueCxwYXJ0aWNpcGFudHM6eC5wYXJ0aWNpcGFudHM/Lm1hcChwPT4oey4uLnB9KSksY29udGFjdDp4LmNvbnRhY3Q/ey4uLnguY29udGFjdH06bnVsbH0pKTt9CndpbmRvdy5oYW1VbmlmaWVkQ2FydD17bW91bnQscmVmcmVzaCxhZGRSZXdhcmQsYWRkRG9uYXRpb24sYWRkUmFjZSxvcGVuLHJlc2V0LGV4cG9ydENhcnR9Owpkb2N1bWVudC5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsZT0+ewogY29uc3QgYj1lLnRhcmdldC5jbG9zZXN0KCdidXR0b24nKTtpZighYilyZXR1cm47CiBpZihiLmhhc0F0dHJpYnV0ZSgnZGF0YS1oYW0tY2FydC10cmlnZ2VyJykpe2UucHJldmVudERlZmF1bHQoKTtlLnN0b3BJbW1lZGlhdGVQcm9wYWdhdGlvbigpO29wZW4oZmFsc2UpO3JldHVybjt9CiBpZihiLmhhc0F0dHJpYnV0ZSgnZGF0YS1oYW0tZGV0YWlsLXNlbGVjdCcpKXsKICBjb25zdCBpbmRleD1OdW1iZXIoYi5kYXRhc2V0LmhhbURldGFpbEluZGV4KTtpZihOdW1iZXIuaXNJbnRlZ2VyKGluZGV4KSYmYWRkUmV3YXJkKGluZGV4KSl7CiAgIHRyeXtpZih0eXBlb2YgY2xvc2VIYW1SZXdhcmREZXRhaWxzPT09J2Z1bmN0aW9uJyljbG9zZUhhbVJld2FyZERldGFpbHMoKTt9Y2F0Y2goXyl7fQogIH0KICBlLnByZXZlbnREZWZhdWx0KCk7ZS5zdG9wSW1tZWRpYXRlUHJvcGFnYXRpb24oKTtyZXR1cm47CiB9CiBpZihiLm1hdGNoZXMoJy5yZXdhcmQtdGlsZSBidXR0b25bZGF0YS1kb25hdGVdJykpewogIGNvbnN0IGNhcmQ9Yi5jbG9zZXN0KCdbZGF0YS1yZXdhcmQtaW5kZXhdJyk7aWYoY2FyZClhZGRSZXdhcmQoTnVtYmVyKGNhcmQuZGF0YXNldC5yZXdhcmRJbmRleCkpOwogIGUucHJldmVudERlZmF1bHQoKTtlLnN0b3BJbW1lZGlhdGVQcm9wYWdhdGlvbigpO3JldHVybjsKIH0KIGlmKGIuaGFzQXR0cmlidXRlKCdkYXRhLWRvbmF0aW9uLWNvbnRpbnVlJykpewogIGlmKGFkZERvbmF0aW9uKGIuY2xvc2VzdCgnLmRvbmF0aW9uLWJveCcpKSlvcGVuKGZhbHNlKTsKICBlLnByZXZlbnREZWZhdWx0KCk7ZS5zdG9wSW1tZWRpYXRlUHJvcGFnYXRpb24oKTtyZXR1cm47CiB9CiBpZihiLmhhc0F0dHJpYnV0ZSgnZGF0YS1yYWNlLXJlZ2lzdGVyJykpewogIC8vIFRoZSBmdWxsIGVkaXRvciBoYXMgaXRzIG93biBtdWx0aS1zdGVwIHBhcnRpY2lwYW50IHdpemFyZC4gU3RhbmRhbG9uZSBwYWdlcwogIC8vIHVzZSBhIGNvbXBhY3QgcmVnaXN0cmF0aW9uIGNob29zZXIgYW5kIGZlZWQgdGhlIHNhbWUgc2hhcmVkIGNhcnQuCiAgaWYodHlwZW9mIHJhY2VSZWdpc3RyYXRpb25EaWFsb2chPT0nZnVuY3Rpb24nKXtwdWJsaWNSYWNlKE51bWJlcihiLmRhdGFzZXQucmFjZVJlZ2lzdGVyKSk7ZS5wcmV2ZW50RGVmYXVsdCgpO2Uuc3RvcEltbWVkaWF0ZVByb3BhZ2F0aW9uKCk7fQogIHJldHVybjsKIH0KIGlmKGIuaGFzQXR0cmlidXRlKCdkYXRhLWhhbS1jYXJ0LXF1aWNrLWNoZWNrb3V0Jykpe2UucHJldmVudERlZmF1bHQoKTtlLnN0b3BJbW1lZGlhdGVQcm9wYWdhdGlvbigpO29wZW4odHJ1ZSk7cmV0dXJuO30KfSx0cnVlKTsKLy8gU3RhbmRhbG9uZSBwYWdlJ3MgcmV3YXJkLWNhcmQgZGV0YWlscyBhcmUgbm90IGJhY2tlZCBieSB0aGUgZWRpdG9yIGRpYWxvZy4KaWYoc2VlZClkb2N1bWVudC5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsZT0+ewogY29uc3QgY2FyZD1lLnRhcmdldC5jbG9zZXN0KCcucmV3YXJkLXRpbGVbZGF0YS1yZXdhcmQtaW5kZXhdJyk7aWYoIWNhcmR8fGUudGFyZ2V0LmNsb3Nlc3QoJ2J1dHRvbicpKXJldHVybjsKIGNvbnN0IGlkeD1OdW1iZXIoY2FyZC5kYXRhc2V0LnJld2FyZEluZGV4KSxpdGVtPXNvdXJjZSgpLmNvbnRlbnQ/LnJld2FyZHM/Lml0ZW1zPy5baWR4XTtpZighaXRlbSlyZXR1cm47CiBjb25zdCBkPWRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RpYWxvZycpO2QuY2xhc3NOYW1lPSdoYW0tY2FydC1yZXdhcmQtbW9kYWwnO2QuaW5uZXJIVE1MPWA8ZGl2IGNsYXNzPSJoYW0tY2FydC1yZXdhcmQtdmlldyIgZGlyPSJydGwiPjxidXR0b24gdHlwZT0iYnV0dG9uIiBkYXRhLWRpc21pc3MgYXJpYS1sYWJlbD0i16HXkteV16giPsOXPC9idXR0b24+PHNwYW4+16rXqdeV16jXlCDXnNen157XpNeZ15nXnzwvc3Bhbj48aDI+JHtjbGVhbihpdGVtLm5hbWUpfTwvaDI+PHA+JHtjbGVhbihpdGVtLmRlc2NyaXB0aW9ufHwnJyl9PC9wPjxzdHJvbmc+JHtjdXJyZW5jeShpdGVtLmFtb3VudCl9PC9zdHJvbmc+PGJ1dHRvbiB0eXBlPSJidXR0b24iIGRhdGEtcGljaz7XlNeV16HXoyDXnNeh15w8L2J1dHRvbj48L2Rpdj5gO2RvY3VtZW50LmJvZHkuYXBwZW5kKGQpO2QuYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLGV2PT57aWYoZXYudGFyZ2V0PT09ZHx8ZXYudGFyZ2V0LmNsb3Nlc3QoJ1tkYXRhLWRpc21pc3NdJykpZC5jbG9zZSgpO2lmKGV2LnRhcmdldC5jbG9zZXN0KCdbZGF0YS1waWNrXScpKXthZGRSZXdhcmQoaWR4KTtkLmNsb3NlKCk7fX0pO2QuYWRkRXZlbnRMaXN0ZW5lcignY2xvc2UnLCgpPT5kLnJlbW92ZSgpKTtkLnNob3dNb2RhbCgpOwp9LHRydWUpOwptb3VudCgpOwp9KSgpOwo=');
/* v0.1.81: open the rendered public campaign in a real, independent browser tab.
   Reuse the SAME live preview DOM, CSS, uploaded image object URLs and state.
   No server, separate renderer, or editor toolbar is included in the opened tab. */
 function publicInteractiveScript(){
  return String.raw`(function(){
    function filterSharedCollection(root){
      if(!root)return;
      var input=root.querySelector('[data-hcc-search]');var query=(input?.value||'').trim().toLocaleLowerCase('he');
      var track=root.querySelector('.hc-items');if(!track)return;
      var all=Array.from(track.querySelectorAll(':scope > .hc-card'));
      all.forEach(function(card){card.hidden=!!query&&!card.textContent.toLocaleLowerCase('he').includes(query)});
      var sort=root.dataset.hccSort||'recent';
      var arranged=all.slice().sort(function(a,b){if(sort==='name')return a.textContent.localeCompare(b.textContent,'he');if(sort==='oldest')return all.indexOf(b)-all.indexOf(a);return all.indexOf(a)-all.indexOf(b)});
      arranged.forEach(function(card){track.appendChild(card)});
    }
    document.addEventListener('input',function(event){if(event.target.hasAttribute('data-hcc-search'))filterSharedCollection(event.target.closest('.hc-content-collection'))});
    document.addEventListener('click',function(event){
      const button=event.target.closest('button');if(!button)return;
      if(button.hasAttribute('data-public-more')){
       const name=button.dataset.publicMore;
       const list=button.parentElement?.querySelector(name==='donors'?'.hc-items':'.ambassador-collection');
       if(list){
        const selector=name==='donors'?'.hc-card':'.ambassador-card';
        const cards=Array.from(list.querySelectorAll(':scope > '+selector));
        const shown=Math.max(0,Number(button.dataset.publicShown)||0);
        const next=Math.min(cards.length,shown+Math.max(1,Number(button.dataset.publicStep)||3));
        cards.slice(shown,next).forEach(card=>card.style.removeProperty('display'));
        button.dataset.publicShown=String(next);
        if(next>=cards.length)button.remove();
       }
       event.preventDefault();return;
      }
      if(button.hasAttribute('data-hcc-sort-trigger')){
       var dropdown=button.nextElementSibling;var opened=dropdown.hidden;
       document.querySelectorAll('.hc-content-sort-menu').forEach(function(m){m.hidden=true});dropdown.hidden=!opened;
       button.setAttribute('aria-expanded',String(opened));event.preventDefault();return;
      }
      if(button.hasAttribute('data-hcc-sort-option')){
       var root=button.closest('.hc-content-collection');if(root){root.dataset.hccSort=button.dataset.sort;root.querySelectorAll('[data-hcc-sort-option]').forEach(function(opt){opt.setAttribute('aria-selected',String(opt===button))});root.querySelector('.hc-content-sort-menu').hidden=true;filterSharedCollection(root);}
       event.preventDefault();return;
      }
      if(button.hasAttribute('data-hc-view')){
       const root=button.closest('.hc-public-collection');
       if(root){root.dataset.hcMode=button.dataset.hcView;root.querySelectorAll('[data-hc-view]').forEach(b=>{const active=b===button;b.classList.toggle('is-active',active);b.setAttribute('aria-pressed',String(active))});/* Exported pages have no editor state: use the DOM mode directly. */if(window.HamonymCollection?.carousel)window.HamonymCollection.carousel(root);const nav=root.querySelector('.hc-carousel-nav');if(nav)nav.hidden=button.dataset.hcView!=='carousel';}
       event.preventDefault();return;
      }
      if(button.hasAttribute('data-hc-prev')||button.hasAttribute('data-hc-next')){
       const root=button.closest('.hc-public-collection'),track=root?.querySelector('.hc-items');if(track){const arr=Array.from(track.querySelectorAll(':scope > .hc-card'));const rect=track.getBoundingClientRect();let i=0,best=1e9;arr.forEach((el,j)=>{const d=Math.abs(el.getBoundingClientRect().right-rect.right);if(d<best){best=d;i=j}});let pageSize=2;const next=Math.max(0,Math.min(arr.length-1,i+(button.hasAttribute('data-hc-next')?pageSize:-pageSize)));arr[next]?.scrollIntoView({behavior:'smooth',block:'nearest',inline:'start'});}
       event.preventDefault();return;
      }
      if(button.hasAttribute('data-ham-view')){
       const panel=button.closest('.ham-panorama-tab-panel');
       if(panel){panel.dataset.hamViewMode=button.dataset.hamView;panel.querySelectorAll('[data-ham-view]').forEach(b=>{const active=b===button;b.classList.toggle('ham-view-active',active);b.setAttribute('aria-pressed',String(active));});
        if(typeof window.hamPublicRefreshCarousels==='function')window.hamPublicRefreshCarousels();}
       event.preventDefault();return;
      }
      if(button.hasAttribute('data-ham-mobile-tab')){
       const tab=button.dataset.hamMobileTab,host=button.closest('.ham-mobile-content');
       host?.querySelectorAll('[data-ham-mobile-tab]').forEach(b=>b.setAttribute('aria-selected',String(b===button)));
       host?.querySelectorAll('[data-ham-mobile-panel]').forEach(p=>p.hidden=p.dataset.hamMobilePanel!==tab);
       event.preventDefault();return;
      }
      if(button.hasAttribute('data-ham-mobile-view')){
       const panel=button.closest('[data-ham-mobile-panel]');if(panel){panel.dataset.displayMode=button.dataset.hamMobileView;panel.querySelectorAll('[data-ham-mobile-view]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));}
       event.preventDefault();return;
      }
      const target=button.getAttribute('data-nav-target')||button.getAttribute('data-menu-item');
      if(button.hasAttribute('data-ham-jump-rewards')){
        const targetTab=document.querySelector('.ham-panorama-tabs [data-ham-panorama-tab="rewards"],.ham-mobile-tabs [data-ham-mobile-tab="rewards"]');
        if(targetTab){targetTab.click();targetTab.closest('.ham-panorama-tabs,.ham-mobile-content')?.scrollIntoView({behavior:'smooth',block:'start'});}
        event.preventDefault();return;
      }
      if(button.hasAttribute('data-ham-panorama-tab')){
        const wrap=button.closest('.ham-panorama-tabs'),id=button.dataset.hamPanoramaTab;
        const story=document.querySelector('.ham-story-article');
        if(story&&story.classList.contains('ham-story-clamped'))story.classList.remove('ham-story-clamped');
        story?.querySelector('[data-ham-story-toggle]')?.setAttribute('aria-expanded','true');
        wrap?.querySelectorAll('[data-ham-panorama-tab]').forEach(b=>{const yes=b.dataset.hamPanoramaTab===id;b.classList.toggle('nav-current',yes);b.setAttribute('aria-selected',String(yes))});
        wrap?.querySelectorAll('[data-ham-panorama-panel]').forEach(p=>p.hidden=p.dataset.hamPanoramaPanel!==id);
        if(story)story.hidden=id!=='story';
        const campaignTitle=document.querySelector('.ham-desktop-story-column > [data-part="title"]');
        if(campaignTitle)campaignTitle.hidden=id!=='story';
        wrap?.scrollIntoView({behavior:'smooth',block:'start'});
        return;
      }
      if(target){
        const wrap=document.querySelector('.ham-panorama-tabs');
        if(wrap&&['story','rewards','donors','ambassadors','comments','updates','sponsors'].includes(target)){
          const targetTab=wrap.querySelector('[data-ham-panorama-tab="'+target+'"]');
          if(targetTab){targetTab.click();event.preventDefault();return;}
        }
        const section=document.querySelector('[data-part="'+target+'"]');if(section){section.scrollIntoView({behavior:'smooth',block:'start'});event.preventDefault();}return;}
      if(button.hasAttribute('data-ham-story-toggle')){const story=button.closest('.ham-story-article');if(story){const nowClamped=story.classList.toggle('ham-story-clamped');const selected=nowClamped?'donors':'story';const wrap=document.querySelector('.ham-panorama-tabs');button.textContent=nowClamped?'המשך לקרוא ↓':'הצג פחות ↑';button.setAttribute('aria-expanded',String(!nowClamped));wrap?.querySelectorAll('[data-ham-panorama-tab]').forEach(b=>{const yes=b.dataset.hamPanoramaTab===selected;b.classList.toggle('nav-current',yes);b.setAttribute('aria-selected',String(yes))});wrap?.querySelectorAll('[data-ham-panorama-panel]').forEach(p=>p.hidden=p.dataset.hamPanoramaPanel!==selected);if(nowClamped)story.scrollIntoView({behavior:'smooth',block:'start'});}return;}
      if(button.hasAttribute('data-donation-choice')){const group=button.closest('.donation-box');group?.querySelectorAll('[data-donation-choice],[data-donation-other]').forEach(b=>{const yes=b===button;b.classList.toggle('is-chosen',yes);b.classList.toggle('donation-selected',yes);b.setAttribute('aria-pressed',String(yes))});group?.querySelector('.donation-custom-entry')?.setAttribute('hidden','');return;}
      if(button.hasAttribute('data-donation-other')){const group=button.closest('.donation-box');group?.querySelectorAll('[data-donation-choice],[data-donation-other]').forEach(b=>{const yes=b===button;b.classList.toggle('is-chosen',yes);b.classList.toggle('donation-selected',yes);b.setAttribute('aria-pressed',String(yes))});const entry=group?.querySelector('.donation-custom-entry');if(entry){entry.hidden=false;entry.querySelector('input')?.focus();}return;}
      if(button.hasAttribute('data-donate')||button.hasAttribute('data-donation-continue')){document.querySelector('[data-part="donationBox"]')?.scrollIntoView({behavior:'smooth',block:'center'});if(button.hasAttribute('data-donation-continue'))alert('תצוגה מקדימה בלבד: התשלום יתבצע באתר הקמפיין לאחר פרסום.');return;}
      if(button.hasAttribute('data-share-copy')||button.hasAttribute('data-copy')){navigator.clipboard?.writeText(location.href).then(()=>alert('הקישור הועתק'));return;}
      if(button.hasAttribute('data-share')){const box=button.closest('.campaign-share');const choices=box?.querySelector('.share-options');if(choices)choices.hidden=!choices.hidden;return;}
      const slide=button.getAttribute('data-ham-slide-nav');const dot=button.getAttribute('data-ham-slide-dot');
      if(slide!==null||dot!==null){const hero=button.closest('.hero');const images=[...(hero?.querySelectorAll('.ham-hero-slide')||[])];if(!images.length)return;let index=images.findIndex(i=>i.classList.contains('is-active'));index=dot!==null?Number(dot):(index+(slide==='next'?1:-1)+images.length)%images.length;images.forEach((img,i)=>img.classList.toggle('is-active',i===index));hero.querySelectorAll('[data-ham-slide-dot]').forEach((b,i)=>b.classList.toggle('is-active',i===index));const count=hero.querySelector('.ham-hero-slide-count');if(count)count.textContent=(index+1)+' / '+images.length;return;}
    });
  })();`;
 }
 // Reliable browser-preview fallback when a sandbox or popup blocker denies a new tab.
 function showInlineCampaignPreview(env:any,previewClone:HTMLElement){
   document.getElementById('hamStandaloneFallback')?.remove();
   const layer=document.createElement('div');layer.id='hamStandaloneFallback';
   layer.style.cssText='position:fixed!important;inset:0!important;z-index:2147483647!important;background:#fdfcf9!important;overflow:auto!important;direction:rtl!important';
   const bar=document.createElement('div');bar.style.cssText='position:sticky;top:0;z-index:10;background:#fff;border-bottom:1px solid #dce6e0;display:flex;align-items:center;justify-content:space-between;padding:10px 20px;gap:16px';
   const label=document.createElement('strong');label.textContent='תצוגת הקמפיין · חלון מלא';
   const close=document.createElement('button');close.type='button';close.textContent='× חזרה לעריכה';close.style.cssText='border:1px solid #dce6e0;background:#fff;padding:9px 14px;border-radius:10px;cursor:pointer;color:#214e43';
   close.addEventListener('click',()=>layer.remove());bar.append(label,close);
   const body=document.createElement('div');body.style.cssText='max-width:1240px;margin:auto;min-height:100vh';
   const view=previewClone.cloneNode(true) as HTMLElement;view.classList.remove('selected');
   for(const [key,val] of Object.entries({width:'100%',maxWidth:'none',height:'auto',minHeight:'100vh',maxHeight:'none',overflow:'visible',margin:'0 auto',transform:'none',zoom:'1',border:'none',boxShadow:'none',borderRadius:'0'}))view.style.setProperty(key.replace(/[A-Z]/g,c=>'-'+c.toLowerCase()),val,'important');
   body.append(view);layer.append(bar,body);document.body.append(env.adopt(layer));
   bindStandaloneStorySections(view);
   bindStandaloneRead(view, isClippedText, rewardCardLayout);
 }
 export function openStandaloneCampaign(env:any,downloadOnly=false){
  const campaignState={get current(){return env.doc();}},collections=env.collections,renderPreview=()=>env.renderPreview();
  // Reserve the new tab immediately inside the user's click. Constructing the
  // full campaign HTML takes long enough to expire popup user activation.
  // Never turn "Open in browser" into an unexpected download.
  let newTab:Window|null=null;
  if(!downloadOnly){
   try{newTab=window.open('','_blank');}
   catch(error){console.warn('Campaign preview popup blocked',error);}
   if(!newTab){console.warn('Popup blocked; using an in-page full-screen campaign preview.');}
   try{
    newTab!.document.title='HAMONYM — תצוגת קמפיין';
    newTab!.document.body.innerHTML='<p style="font:16px Arial;direction:rtl;padding:40px">טוען תצוגת קמפיין...</p>';
   }catch(_){}
  }
  const source=document.getElementById('preview');if(!source){try{newTab?.close();}catch(_){} alert('לא נמצאה תצוגת קמפיין');return;}
  // The new tab should show a real DESKTOP layout, not a 390px editor phone.
  // If the user explicitly selected Mobile, keep that view as-is for inspection.
  const wasDevice=env.device()||'desktop';
  const shouldUseDesktop=wasDevice==='mobile'&&window.innerWidth>=700;
  let savedScroll=source.scrollTop;
  try{if(shouldUseDesktop){env.setDevice('desktop');renderPreview();}}
  catch(error){console.error('Could not render desktop snapshot',error);}
  // Public page: snapshot complete permitted lists, then collapse their extras.
  const previousDonorsExtra=collections.donors.extra;
  try{collections.donors.extra=10000;renderPreview();}
  catch(error){console.warn('Could not prepare public lists',error);}
  const clone=document.getElementById('preview')!.cloneNode(true) as HTMLElement;
  const publicLists:[string,string,string,number,string][]=[
   ['donors','.hc-items','.hc-card',Math.max(1,Number(campaignState.current.content?.donors?.count)||3),'הצגת תורמים נוספים'],
   ['ambassadors','.ambassador-collection','.ambassador-card',Math.max(2,Number(campaignState.current.content?.ambassadors?.count)||4),'הצגת שגרירים נוספים']
  ];
  for(const [name,containerSel,itemSel,limit,label] of publicLists){
   const content=clone.querySelector<HTMLElement>('[data-part="'+name+'"]');
   if(!content)continue;
   const list=content?.querySelector(containerSel);
   if(!list)continue;
   const children=Array.from(list.querySelectorAll<HTMLElement>(':scope > '+itemSel));
   children.forEach((item,i)=>{item.dataset.publicIndex=String(i);if(i>=limit && !(name==='donors'&&content.querySelector('.hc-public-collection[data-hc-mode="carousel"]')))item.style.setProperty('display','none','important');});
   content.querySelectorAll('[data-load],[data-amb-more]').forEach(button=>button.remove());
   if(children.length>limit && !(name==='donors'&&content.querySelector('.hc-public-collection[data-hc-mode="carousel"]'))){
    const more=document.createElement('button');more.type='button';more.className=name==='donors'?'load-more donors-more':'ambassador-more';
    more.dataset.publicMore=name;more.dataset.publicShown=String(limit);
    more.dataset.publicStep=name==='donors'?'3':'4';more.textContent=label;
    list.after(more);
   }
  }
  collections.donors.extra=previousDonorsExtra;
  try{renderPreview();source.scrollTop=savedScroll;}catch(error){console.warn('Could not restore editor preview',error);}
  clone.querySelectorAll('.selected,.is-inspected').forEach((el:Element)=>el.classList.remove('selected','is-inspected'));
  // Editor-only contextual pencil must never appear in the public campaign.
  clone.querySelectorAll('.ham-preview-edit-launcher').forEach((el:Element)=>el.remove());
  clone.querySelectorAll('.editable,.ham-preview-edit-hover').forEach((el:Element)=>el.classList.remove('editable','ham-preview-edit-hover'));
  const embeddedStyles=Array.from(document.querySelectorAll('style')).map(node=>node.outerHTML).join('\n');
  const linkedStyles=Array.from(document.querySelectorAll('link[rel="stylesheet"]')).map(node=>node.outerHTML).join('\n');
  if(shouldUseDesktop){env.setDevice(wasDevice);try{renderPreview();source.scrollTop=savedScroll;}catch(error){console.warn(error);}}
  const title=String(campaignState.current?.content?.hero?.title||'קמפיין המונים');
  const safeTitle=title.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'} as Record<string,string>)[c]);
  const escapeBase=String(document.baseURI||'').replace(/&/g,'&amp;').replace(/"/g,'&quot;');
  const viewCss=`html{scroll-behavior:smooth} body{margin:0!important;background:#fdfcf9!important;min-height:100vh!important;overflow:auto!important;direction:rtl} #preview.preview{width:min(1240px,100%)!important;max-width:none!important;height:auto!important;min-height:100vh!important;max-height:none!important;overflow:visible!important;margin:0 auto!important;box-shadow:none!important;border:0!important;border-radius:0!important;transition:none!important;transform:none!important;zoom:1!important} #preview.preview.mobile{width:390px!important;max-width:100%!important;min-height:700px!important} #preview .donation-box .donation-amount.is-chosen,#preview .donation-box .donation-amount.donation-selected{border-color:var(--db-accent,var(--primary,#246f65))!important;background:color-mix(in srgb,var(--db-accent,var(--primary,#246f65)) 15%,white)!important;box-shadow:inset 0 0 0 1px var(--db-accent,var(--primary,#246f65)),0 0 0 2px rgba(36,111,101,.18)!important} [data-part]{scroll-margin-top:85px}`;
  // Include the identical cart engine and a static copy of campaign data in public HTML.
  // Nothing here can initiate a real charge.
  const cartSeed=JSON.stringify({campaign:campaignState.current,cart:env.cart()}).replace(/</g,'\\u003c');
  const cartScripts='<script type="application/json" id="ham-cart-seed">'+cartSeed+'<'+'/script><script>'+hamCartEngineScript+'<'+'/script>';
    const standaloneCarouselScript="\n(function(){\n if(window.__hamV01110CarouselFixApplied)return;\n window.__hamV01110CarouselFixApplied=true;\n const panelSelector='#preview.preview.desktop.layout-panorama .ham-panorama-tab-panel';\n const listSelector='.donors-items,.ambassador-collection,.ham-comment-grid,.ham-update-grid';\n function itemNodes(track){return Array.from(track.children).filter(el=>el.nodeType===1);}\n function visibleCount(track){\n   const items=itemNodes(track); if(!items.length) return 1;\n   const first=items[0].getBoundingClientRect().width || 1;\n   const gap=parseFloat(getComputedStyle(track).gap||12)||12;\n   return Math.max(1, Math.round((track.clientWidth + gap)/(first + gap)));\n }\n function nearestIndex(track){\n   const items=itemNodes(track); if(!items.length) return 0;\n   const right=track.getBoundingClientRect().right; let best=0,dist=Infinity;\n   items.forEach((el,i)=>{const d=Math.abs(el.getBoundingClientRect().right-right); if(d<dist){dist=d; best=i;}});\n   return best;\n }\n function goTo(wrap, target){\n   const track=wrap.querySelector('.ham-inline-carousel-track'); if(!track) return;\n   const items=itemNodes(track); if(!items.length) return;\n   const max=Math.max(0, items.length - visibleCount(track));\n   const index=Math.max(0, Math.min(max, target));\n   const diff=items[index].getBoundingClientRect().right - track.getBoundingClientRect().right;\n   track.scrollBy({left:diff, behavior:'smooth'});\n   wrap.dataset.hamIndex=String(index);\n   requestAnimationFrame(()=>updateWrap(wrap));\n }\n function updateWrap(wrap){\n   const track=wrap.querySelector('.ham-inline-carousel-track'); if(!track) return;\n   const items=itemNodes(track); const visible=visibleCount(track); const max=Math.max(0, items.length-visible);\n   const idx=Math.max(0, Math.min(max, nearestIndex(track)));\n   wrap.dataset.hamIndex=String(idx);\n   wrap.classList.toggle('no-nav', max<=0);\n   const prev=wrap.querySelector('.ham-inline-arrow.prev'); const next=wrap.querySelector('.ham-inline-arrow.next');\n   if(prev) prev.disabled = idx<=0;\n   if(next) next.disabled = idx>=max;\n }\n function ensureWrap(panel){\n   const track=panel.querySelector(listSelector); if(!track) return;\n   let wrap=track.parentElement;\n   if(!wrap.classList.contains('ham-inline-carousel')){\n     wrap=document.createElement('div'); wrap.className='ham-inline-carousel';\n     track.before(wrap); wrap.appendChild(track);\n     const mk=(cls,label,path)=>{const b=document.createElement('button'); b.type='button'; b.className='ham-inline-arrow '+cls; b.setAttribute('aria-label',label); b.innerHTML='<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"'+path+'\"/></svg>'; wrap.appendChild(b); return b;};\n     const prev=mk('prev','הקודם','m9 18 6-6-6-6');\n     const next=mk('next','הבא','m15 18-6-6 6-6');\n     prev.addEventListener('click',e=>{e.preventDefault(); e.stopPropagation(); goTo(wrap, (Number(wrap.dataset.hamIndex)||0)-1);});\n     next.addEventListener('click',e=>{e.preventDefault(); e.stopPropagation(); goTo(wrap, (Number(wrap.dataset.hamIndex)||0)+1);});\n     track.addEventListener('scroll',()=>requestAnimationFrame(()=>updateWrap(wrap)), {passive:true});\n   }\n   track.classList.add('ham-inline-carousel-track');\n   updateWrap(wrap);\n }\n function refreshAll(){\n   document.querySelectorAll(panelSelector).forEach(panel=>{\n     if(panel.dataset.hamViewMode==='carousel') ensureWrap(panel);\n   });\n }\n window.hamPublicRefreshCarousels=refreshAll;\n window.addEventListener('resize', refreshAll);\n document.addEventListener('click', function(e){\n   if(e.target.closest(panelSelector+' [data-ham-view]')) setTimeout(refreshAll, 0);\n }, true);\n   if(document.readyState==='loading') document.addEventListener('DOMContentLoaded', refreshAll); else refreshAll();\n})();\n";
const extraPublicCarouselScript="(function(){\nif(window.__ham112Core)return;window.__ham112Core=true;\nconst q=(s,r=document)=>r.querySelector(s);\nconst items=t=>Array.from(t.children).filter(el=>el.nodeType===1&&!el.matches('.ham-mini-arrow'));\nfunction count(t){const ar=items(t);if(!ar.length)return 1;const w=ar[0].getBoundingClientRect().width||t.clientWidth;const gap=parseFloat(getComputedStyle(t).gap)||10;return Math.max(1,Math.min(ar.length,Math.round((t.clientWidth+gap)/(w+gap))||1));}\nfunction maxIndex(t){return Math.max(0,items(t).length-count(t));}\nfunction indexOf(t){const right=t.getBoundingClientRect().right;let best=0,dist=Infinity;items(t).forEach((el,i)=>{if(i>maxIndex(t))return;const d=Math.abs(el.getBoundingClientRect().right-right);if(d<dist){dist=d;best=i;}});return best;}\nfunction refresh(w){const t=q('[data-ham-arrow-track]',w);if(!t)return;const idx=indexOf(t),max=maxIndex(t);w.classList.toggle('ham-no-arrows',max===0);const prev=q('[data-mini-prev]',w),next=q('[data-mini-next]',w);if(prev)prev.disabled=idx<=0;if(next)next.disabled=idx>=max;w.dataset.index=String(idx);}\nfunction go(w,dir){const t=q('[data-ham-arrow-track]',w),ar=items(t);if(!ar.length)return;const i=Math.max(0,Math.min(maxIndex(t),Number(w.dataset.index||0)+dir));w.dataset.index=String(i);const offset=ar[i].getBoundingClientRect().right-t.getBoundingClientRect().right;t.scrollBy({left:offset,behavior:'smooth'});q('[data-mini-prev]',w).disabled=i===0;q('[data-mini-next]',w).disabled=i>=maxIndex(t);}\nfunction attach(track){if(!track||track.closest('.ham-mini-carousel'))return;const w=document.createElement('div');w.className='ham-mini-carousel';track.before(w);w.append(track);track.dataset.hamArrowTrack='1';for(const [attr,arrow,dir] of [['data-mini-prev','›',-1],['data-mini-next','‹',1]]){const b=document.createElement('button');b.type='button';b.className='ham-mini-arrow';b.setAttribute(attr,'');b.setAttribute('aria-label',dir===1?'הבא':'הקודם');b.textContent=arrow;b.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();go(w,dir)});w.appendChild(b)}track.addEventListener('scroll',()=>requestAnimationFrame(()=>refresh(w)),{passive:true});refresh(w);}\nfunction install(root=document){\nroot.querySelectorAll('#preview .ham-panorama-tab-panel[data-ham-view-mode=\"carousel\"],#preview .ham-mobile-tab-panel[data-display-mode=\"carousel\"]').forEach(panel=>{const track=q('.donors-items,.ambassador-collection,.ham-comment-grid,.ham-update-grid',panel);if(track)attach(track)});\nroot.querySelectorAll('#preview .ham-carousel-shell').forEach(shell=>{const t=q('.ham-carousel-track',shell);if(t){t.style.setProperty('scrollbar-width','none','important');t.style.setProperty('overflow-x','hidden','important')}});\nroot.querySelectorAll('#preview.preview.mobile .ham-mobile-offers,#preview.preview.mobile [data-part=\"sponsors\"]').forEach(section=>{for(const sel of ['.reward-tiles','.ham-race-grid','.sponsor-grid']){const track=q(sel,section);if(track&&!track.closest('.ham-carousel-stage'))attach(track)}});\n}\nwindow.ham112RefreshCarousels=()=>install(document);\nfunction onViewButton(e){const button=e.target.closest('#preview [data-ham-view],#preview [data-ham-mobile-view]');if(!button)return;const panel=button.closest('.ham-panorama-tab-panel,.ham-mobile-tab-panel');if(!panel)return;const mode=button.dataset.hamView||button.dataset.hamMobileView;if(!mode)return;e.preventDefault();e.stopImmediatePropagation();panel.dataset[panel.classList.contains('ham-mobile-tab-panel')?'displayMode':'hamViewMode']=mode;panel.querySelectorAll('[data-ham-view],[data-ham-mobile-view]').forEach(b=>{const active=(b.dataset.hamView||b.dataset.hamMobileView)===mode;b.classList.toggle('ham-view-active',active);b.setAttribute('aria-pressed',String(active))});if(mode==='carousel')install(panel.ownerDocument);}\ndocument.addEventListener('click',onViewButton,true);\nfunction setup(){install();}\nif(document.readyState==='loading')document.addEventListener('DOMContentLoaded',setup);else setup();\nwindow.addEventListener('resize',()=>{document.querySelectorAll('#preview .ham-mini-carousel').forEach(refresh)});\nconst view=document.getElementById('preview');if(view){let timer;new MutationObserver(()=>{clearTimeout(timer);timer=setTimeout(setup,80)}).observe(view,{childList:true,subtree:true});}\n})();";
  const extraHeaderScript=document.getElementById('ham-v134-header-script')?.textContent||'';
const html='<!DOCTYPE html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+safeTitle+' — המונים</title><base href="'+escapeBase+'">'+linkedStyles+embeddedStyles+'<style>'+viewCss+'</style></head><body>'+clone.outerHTML+'<script>'+publicInteractiveScript()+';('+bindStandaloneStorySections.toString()+')(document);('+bindStandaloneRead.toString()+')(document,('+isClippedText.toString()+'),('+rewardCardLayout.toString()+'));<'+'/script>'+cartScripts+'<script>'+standaloneCarouselScript+';' + extraPublicCarouselScript+'<'+'/script><script>'+extraHeaderScript+'<'+'/script></body></html>';  // Direct document writing keeps the newly opened tab on its about:blank
  // origin. Navigating a file:// caller to blob: was blocked on some browsers.
  if(downloadOnly){
    const url=URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download='HAMONYM-Campaign-Preview.html';
    document.body.appendChild(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
    return;
  }
  try{
    if(newTab){newTab.document.open();newTab.document.write(html);newTab.document.close();newTab.focus();}
    else showInlineCampaignPreview(env,clone);
  }catch(error){
    console.error('Could not render campaign preview in tab',error);
    try{newTab?.close();}catch(_){}
    showInlineCampaignPreview(env,clone);
  }

 }

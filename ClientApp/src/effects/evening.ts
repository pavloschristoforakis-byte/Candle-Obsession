// Optional "evening mode": switches the whole site to a dark palette (see html[data-evening] in site.css).
// The toggle is hidden until JS runs and the choice is remembered in localStorage; wwwroot/js/boot.js
// restores it before first paint so the page never flashes bright.
import { storage } from '../lib/util';

const KEY = 'co.evening';

export function initEvening(): void {
  const html = document.documentElement;
  const toggle = document.querySelector<HTMLButtonElement>('[data-evening-toggle]');
  if (!toggle) return;
  toggle.hidden = false;

  const set = (on: boolean) => {
    html.toggleAttribute('data-evening', on);
    toggle.setAttribute('aria-pressed', String(on));
    toggle.setAttribute('aria-label', on ? 'Turn off evening mode' : 'Turn on evening mode');
    toggle.title = on ? 'Evening mode: on' : 'Evening mode';
    storage.set(KEY, on ? '1' : '0');
  };

  toggle.addEventListener('click', () => set(!html.hasAttribute('data-evening')));
  set(html.hasAttribute('data-evening'));
}

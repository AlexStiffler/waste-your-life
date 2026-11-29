import { configured, rpc } from './api.js';
import { formatDuration } from './timer.js';

export function mountLeaderboard({ section, results, status }) {
  let request = 0;

  async function refresh() {
    if (!configured) {
      status.textContent = 'The leaderboard is offline while global tracking is being set up.';
      return;
    }
    const attempt = ++request;
    try {
      const entries = await rpc('wyl_ranking');
      if (!Array.isArray(entries)) throw new Error('Unexpected ranking response.');
      if (attempt !== request) return;

      const rows = entries.slice(0, 10).filter((entry) => typeof entry.name === 'string' &&
        Number.isSafeInteger(entry.seconds) && entry.seconds > 0);
      results.replaceChildren(...rows.map(({ name, seconds }, index) => {
        const row = document.createElement('li');
        row.className = 'ranking-row grid items-center gap-3 px-4 sm:px-6';
        const place = document.createElement('span');
        place.className = 'ranking-place font-mono';
        place.textContent = String(index + 1).padStart(2, '0');
        place.setAttribute('aria-label', 'Rank ' + (index + 1));
        const alias = document.createElement('bdi');
        alias.className = 'min-w-0 break-words font-semibold';
        alias.textContent = name;
        const duration = document.createElement('span');
        duration.className = 'ranking-duration font-mono tabular-nums';
        duration.textContent = formatDuration(seconds);
        row.append(place, alias, duration);
        return row;
      }));
      status.hidden = rows.length > 0;
      status.textContent = 'No ranked sessions yet. Claim a certificate to enter your verified time.';
    } catch {
      if (attempt === request) {
        status.hidden = false;
        status.textContent = results.children.length
          ? 'Refresh failed. Showing the last available rankings.'
          : 'Rankings are temporarily unavailable.';
      }
    }
  }

  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      void refresh();
    }, { rootMargin: '180px' });
    observer.observe(section);
  } else void refresh();

  return refresh;
}

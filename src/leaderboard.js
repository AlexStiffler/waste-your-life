import { leaderboardEndpoint } from './endpoints.js';
import { formatDuration } from './timer.js';

// Fictional rivals only. Keep certificates and global totals tied to real sessions.
const rivals = [
  ['Gemini-bot', 67, 7, 14],
  ['Claude-bot', 63, 27, 43],
  ['ChatGPT-bot', 61, 46, 19],
  ['DeepSeek-bot', 60, 7, 18],
  ['Copilot-bot', 50, 15, 57],
  ['Perplexity-bot', 43, 54, 30],
  ['Grok-bot', 41, 45, 40],
  ['LeChat-bot', 39, 7, 35],
  ['Qwen-bot', 37, 11, 18],
  ['MetaAI-bot', 34, 38, 23],
].map(([name, h, m, s]) => ({ name, seconds: h * 3600 + m * 60 + s }));

export function mountLeaderboard({ results, status, onTotals }) {
  let request = 0;

  async function refresh() {
    const attempt = ++request;
    try {
      const response = await fetch(leaderboardEndpoint, { signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error('Ranking request failed.');
      const { entries, total, participants } = await response.json();
      if (!Array.isArray(entries) || typeof total !== 'string' || !/^\d+$/.test(total) ||
          !Number.isSafeInteger(participants)) throw new Error('Unexpected ranking response.');
      if (attempt !== request) return;

      onTotals({ total, participants });
      const rows = entries.slice(0, 10).filter((entry) => typeof entry.name === 'string' &&
        Number.isSafeInteger(entry.seconds) && entry.seconds >= 0)
        .concat(rivals).sort((a, b) => b.seconds - a.seconds).slice(0, 10);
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
      status.textContent = 'No entries yet. Claim a certificate to put your lifetime time on the board.';
    } catch {
      if (attempt === request) {
        status.hidden = false;
        status.textContent = results.children.length
          ? 'Refresh failed. Showing the last available rankings.'
          : 'Rankings are temporarily unavailable.';
      }
    }
  }

  void refresh();

  return refresh;
}

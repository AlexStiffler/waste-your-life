import messages from './data/messages.json';
import { VisibleClock, calculateSalary, formatDuration, globalParts, toSeconds } from './timer.js';
import { storageFor, browserIdentity, getJournal, validMilliseconds } from './storage.js';
import { coordinate } from './coordination.js';
import { setupClaim } from './claim.js';
import { mountLeaderboard } from './leaderboard.js';

const byId = (id) => document.getElementById(id);
const local = storageFor(() => localStorage);
const tab = storageFor(() => sessionStorage);
const restoring = performance.getEntriesByType('navigation')[0]?.type === 'reload';
const journal = getJournal(tab, restoring);
const clock = new VisibleClock(journal.elapsed, validMilliseconds(local.get('lifetime')));
let persistent = local.set('probe', 1);
local.remove('probe');
let paused = false;
let owns = false;
let present = true;
let identity;
let lastSavedSession = -1;
let lastSavedLifetime = -1;
let latestGlobal;
let renderedSeconds = -1;
let renderedQuip = '';
let renderedNotice = '';
let renderedWorld = '';
let ticker;
let ownershipWaitStarted = Date.now();

function persist(force = false) {
  const elapsed = Math.floor(clock.session);
  const lifetime = Math.floor(clock.lifetime);
  if (force || toSeconds(elapsed) !== lastSavedSession) {
    tab.set('session', { ...journal, elapsed, savedAt: Date.now() });
    lastSavedSession = toSeconds(elapsed);
  }
  if (owns && (force || toSeconds(lifetime) !== lastSavedLifetime)) {
    persistent = local.set('lifetime', lifetime);
    lastSavedLifetime = toSeconds(lifetime);
  }
}

function renderWorld() {
  const key = latestGlobal?.total + '/' + latestGlobal?.participants;
  if (renderedWorld === key) return;
  renderedWorld = key;
  const parts = latestGlobal ? globalParts(latestGlobal.total) : ['—', '—', '—', '—'];
  for (const [index, id] of ['days', 'hours', 'minutes', 'seconds'].entries()) byId(id).textContent = parts[index];
  byId('world-timer').dataset.long = String(parts[0].length >= 4);
  byId('world-timer').dataset.veryLong = String(parts[0].length >= 10);
  byId('active').textContent = latestGlobal
    ? `${latestGlobal.participants.toLocaleString()} ranked browser${latestGlobal.participants === 1 ? '' : 's'}`
    : 'Waiting for lifetime rankings';
}

function eligible() { return present && !paused && document.visibilityState === 'visible'; }

const coordinator = coordinate(local, (ownership) => {
  if (ownership) {
    owns = true;
    if (persistent) clock.lifetime = validMilliseconds(local.get('lifetime'));
    clock.start();
  } else {
    clock.stop();
    persist(true);
    owns = false;
  }
  render();
});

const milestones = [
  [60, 'Beginner Waster'], [300, 'Certified Procrastinator'], [900, 'Corporate Professional'],
  [1800, 'Master of Nothing'], [3600, 'Legendary Time Waster'], [18000, 'Existential Crisis'],
  [28800, 'Full-Time Procrastinator'], [43200, 'Half-Day Specialist'],
  [64800, 'Clockwork Holdout'], [86400, 'A Whole Day of Nothing'],
];
const { milestones: special, ...categories } = messages;
const regular = Object.values(categories);
const quips = regular[0].flatMap((_, index) => regular.map((category) => category[index]));

function quipAt(seconds) {
  const milestone = special.findLast((item) => item.seconds <= seconds);
  if (Math.abs(seconds - milestone.seconds) < 10 || seconds < 30) return milestone.text;
  return quips[Math.max(0, Math.floor((seconds - 30) / 10)) % quips.length];
}

function renderSalary() {
  const form = byId('salary-form');
  const fields = form.elements;
  const salary = fields.namedItem('salary');
  const value = salary.value && form.checkValidity() ? calculateSalary(
    salary.valueAsNumber, fields.namedItem('days').valueAsNumber,
    fields.namedItem('hours').valueAsNumber, toSeconds(clock.session),
  ) : null;
  byId('money').textContent = value !== null && value !== '' ? new Intl.NumberFormat(undefined, {
    style: 'currency', currency: fields.namedItem('currency').value,
  }).format(value) : '—';
}

function renderMilestones() {
  byId('milestones').replaceChildren(...milestones.map(([seconds, title]) => {
    const item = document.createElement('li');
    const name = document.createElement('strong');
    const status = document.createElement('span');
    name.textContent = title;
    status.textContent = clock.lifetime >= seconds * 1000 ? 'Earned' : formatDuration(seconds);
    item.append(name, status);
    return item;
  }));
}

function render() {
  const seconds = toSeconds(clock.session);
  if (renderedSeconds !== seconds) {
    renderedSeconds = seconds;
    byId('personal-timer').textContent = formatDuration(seconds);
    const quip = quipAt(seconds);
    if (renderedQuip !== quip) {
      renderedQuip = quip;
      byId('quip').textContent = quip;
    }
    if (byId('corporate').open) renderSalary();
  }
  const lifetime = formatDuration(toSeconds(clock.lifetime));
  if (byId('lifetime-value').textContent !== lifetime) {
    byId('lifetime-value').textContent = lifetime;
    if (byId('achievements').open) renderMilestones();
  }
  const notice = [
    !persistent ? 'Browser storage is unavailable. Lifetime time may be lost.' : '',
    paused ? 'Session paused.' : !owns && eligible() && Date.now() - ownershipWaitStarted >= 750
      ? 'Waiting for the timer in another tab.' : '',
  ].filter(Boolean).join(' ');
  if (renderedNotice !== notice) {
    renderedNotice = notice;
    byId('timing-status').textContent = notice;
    byId('timing-status').hidden = !notice;
  }
  renderWorld();
}

function tick() {
  if (coordinator.maySample() && eligible()) {
    clock.sample();
    persist();
  }
  if (eligible()) coordinator.refresh();
  render();
}

function visibility() {
  ownershipWaitStarted = Date.now();
  coordinator.request(eligible());
  if (present && document.visibilityState === 'visible') {
    ticker ??= setInterval(tick, 500);
  } else {
    clearInterval(ticker);
    ticker = undefined;
  }
  render();
}

document.addEventListener('visibilitychange', visibility);
window.addEventListener('pagehide', () => { present = false; visibility(); persist(true); });
window.addEventListener('pageshow', () => { present = true; visibility(); });
window.addEventListener('storage', (event) => {
  if (event.key === 'wyl:lifetime' && !owns) clock.lifetime = validMilliseconds(local.get('lifetime'));
  if (event.key === 'wyl:lifetime-reset') {
    if (owns) clock.sample();
    clock.lifetime = 0;
    persist(true);
  }
  if (event.key === 'wyl:lease') coordinator.refresh();
  render();
});

for (const opener of document.querySelectorAll('[data-open]')) {
  opener.addEventListener('click', () => {
    const id = opener.dataset.open;
    if (id === 'achievements') renderMilestones();
    if (id === 'corporate') renderSalary();
    if (id === 'exit') { paused = true; visibility(); }
    byId(id).showModal();
  });
}
for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => button.closest('dialog').close());
}
byId('resume').addEventListener('click', () => {
  paused = false;
  byId('exit').close();
  visibility();
});
byId('exit').addEventListener('close', () => {
  if (paused) { paused = false; visibility(); }
});
byId('salary-form').addEventListener('input', renderSalary);
byId('salary-form').addEventListener('submit', (event) => event.preventDefault());
byId('corporate').addEventListener('close', () => { byId('salary-form').elements.namedItem('salary').value = ''; });
byId('clear-local').addEventListener('click', () => {
  if (owns) clock.sample();
  clock.lifetime = 0;
  local.remove('lifetime');
  local.set('lifetime-reset', Date.now());
  persist(true);
  render();
  byId('privacy-status').textContent = 'Lifetime time and achievement progress cleared.';
});

const refreshLeaderboard = mountLeaderboard({
  results: byId('ranking-results'), status: byId('ranking-status'),
  onTotals: (data) => { latestGlobal = data; renderWorld(); },
});
setupClaim({
  refreshLeaderboard,
  snapshot: () => {
    if (owns && eligible()) clock.sample();
    return { browser: (identity ??= browserIdentity(local)).id, seconds: toSeconds(clock.lifetime) };
  },
});
for (const button of document.querySelectorAll('[data-claim]')) {
  button.addEventListener('click', () => byId('certificate').showModal());
}
visibility();

const rain = byId('matrix-rain');
void import('./matrix-rain.js').then(({ mountMatrixRain }) => {
  mountMatrixRain(rain, byId('scene-motion'));
});

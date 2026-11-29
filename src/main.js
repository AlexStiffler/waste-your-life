import messages from './data/messages.json';
import { VisibleClock, calculateSalary, formatDuration, globalParts, toSeconds } from './timer.js';
import { storageFor, browserIdentity, getJournal, validMilliseconds } from './storage.js';
import { coordinate } from './coordination.js';
import { configured, rpc } from './api.js';
import { readGlobal, SessionSync } from './sync.js';
import { mountLeaderboard } from './leaderboard.js';

const byId = (id) => document.getElementById(id);
const local = storageFor(() => localStorage);
const tab = storageFor(() => sessionStorage);
const returning = new URLSearchParams(location.search).has('certificate');
const restoring = performance.getEntriesByType('navigation')[0]?.type === 'reload' ||
  (returning && tab.get('oauth') === true);
const journal = getJournal(tab, restoring);
const clock = new VisibleClock(journal.elapsed, validMilliseconds(local.get('lifetime')));
let persistent = local.set('probe', 1);
local.remove('probe');
let paused = false;
let owns = false;
let present = true;
let identity;
let syncLoad;
let lastSavedSession = -1;
let lastSavedLifetime = -1;
let latestGlobal = readGlobal(local.get('global'), local.get('global')?.savedAt);
let globalState = latestGlobal ? 'stale' : 'unavailable';
let renderedSeconds = -1;
let renderedQuip = '';
let renderedNotice = '';
let renderedWorld = '';
let wasOnline = navigator.onLine;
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

function updateGlobal(value, state) {
  if (value && (!latestGlobal || value.savedAt >= latestGlobal.savedAt)) latestGlobal = value;
  globalState = state;
  renderWorld();
}

function renderWorld() {
  const recent = latestGlobal && latestGlobal.savedAt <= Date.now() + 1000 &&
    Date.now() - latestGlobal.savedAt < 180_000;
  const confirmed = globalState === 'online' && wasOnline && recent;
  const status = confirmed ? 'Last confirmed' : globalState === 'paused' ? 'Sync paused · stale' :
    latestGlobal ? 'Last confirmed · stale' : configured ? 'Sync unavailable' : 'Local timing only';
  const key = [latestGlobal?.total, latestGlobal?.active, status].join('/');
  if (renderedWorld === key) return;
  renderedWorld = key;
  const parts = latestGlobal ? globalParts(latestGlobal.total) : ['—', '—', '—', '—'];
  for (const [index, id] of ['days', 'hours', 'minutes', 'seconds'].entries()) byId(id).textContent = parts[index];
  byId('world-timer').dataset.long = String(parts[0].length >= 4);
  byId('world-timer').dataset.veryLong = String(parts[0].length >= 10);
  byId('active').textContent = latestGlobal
    ? `≈ ${latestGlobal.active.toLocaleString()} active session${latestGlobal.active === 1 ? '' : 's'}`
    : 'Active count unavailable';
  byId('sync-status').textContent = status;
  byId('live-dot').dataset.live = String(Boolean(confirmed));
}

function eligible() { return present && !paused && document.visibilityState === 'visible'; }

const sync = configured ? new SessionSync({
  journal, store: local, getSeconds: () => toSeconds(clock.session), getIdentity: () => identity ??= browserIdentity(local),
  isActive: () => owns && eligible(), rpc, update: updateGlobal, persist: () => persist(true),
}) : null;

const coordinator = coordinate(local, (ownership) => {
  if (ownership) {
    owns = true;
    if (persistent) clock.lifetime = validMilliseconds(local.get('lifetime'));
    clock.start();
    void sync?.sync({ urgent: true });
  } else {
    clock.stop();
    persist(true);
    owns = false;
    void sync?.sync({ urgent: true, keepalive: true, allowHidden: true });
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
    void sync?.sync();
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
window.addEventListener('offline', () => { wasOnline = false; renderWorld(); });
window.addEventListener('online', () => {
  wasOnline = true;
  if (sync && sync.failures < 3) sync.next = 0;
  void sync?.sync({ urgent: true });
  renderWorld();
});
window.addEventListener('storage', (event) => {
  if (event.key === 'wyl:lifetime' && !owns) clock.lifetime = validMilliseconds(local.get('lifetime'));
  if (event.key === 'wyl:global') {
    const latest = local.get('global');
    const value = readGlobal(latest, latest?.savedAt);
    if (value && (!latestGlobal || value.savedAt > latestGlobal.savedAt)) updateGlobal(value, 'online');
  }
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
  section: byId('leaderboard'), results: byId('ranking-results'), status: byId('ranking-status'),
});

async function claim() {
  const dialog = byId('certificate');
  if (!dialog.open) dialog.showModal();
  if (!configured) {
    byId('google').hidden = true;
    byId('certificate-status').textContent = 'Personalised claims are unavailable while global tracking and Google sign-in are being set up.';
    return;
  }
  if (!persistent && !returning) {
    byId('google').hidden = true;
    byId('certificate-status').textContent = 'Google sign-in needs browser storage. Your personal timer is still available.';
    return;
  }
  try {
    if (!syncLoad) {
      byId('google').disabled = true;
      syncLoad = import('./claim.js').then(({ setupClaim }) => setupClaim({
        sync, journal, tab, persist: () => persist(true), eligible: () => owns && eligible(), returning, refreshLeaderboard,
      })).catch((error) => { syncLoad = null; throw error; })
        .finally(() => { byId('google').disabled = false; });
    }
    await syncLoad;
  } catch {
    byId('certificate-status').textContent = 'Google sign-in is temporarily unavailable. Try again later.';
  }
}
for (const button of document.querySelectorAll('[data-claim]')) {
  button.addEventListener('click', () => void claim());
}
visibility();
if (sync && !latestGlobal && !eligible()) void sync.readOnly();
if (returning) void claim();

// Load the renderer after the timer, controls and still image are available.
function loadScene() {
  const canvas = byId('hourglass-canvas');
  const context = canvas.getContext('webgl2', {
    alpha: true, antialias: true, powerPreference: 'low-power', failIfMajorPerformanceCaveat: true,
  });
  if (!context || context.isContextLost()) return;
  void import('./hourglass.js').then(({ mountHourglass }) => mountHourglass({
    viewer: byId('scene'), canvas, context, controls: byId('scene-controls'),
    motion: byId('scene-motion'), reset: byId('scene-reset'), label: byId('motion-label'), storage: local,
  })).catch(() => { /* The still artwork remains available. */ });
}

function scheduleScene() {
  if ('requestIdleCallback' in window) window.requestIdleCallback(loadScene, { timeout: 1800 });
  else setTimeout(loadScene, 100);
}

if (document.readyState === 'complete') scheduleScene();
else window.addEventListener('load', scheduleScene, { once: true });

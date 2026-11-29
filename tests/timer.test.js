import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateSalary, elapsedBetween, formatDuration, globalParts, VisibleClock } from '../src/timer.js';
import { browserIdentity, getJournal, storageFor, validMilliseconds } from '../src/storage.js';
import { cleanName, validReceipt } from '../src/receipt.js';
import { SessionSync, readGlobal, retryDelay } from '../src/sync.js';
import { readFile } from 'node:fs/promises';

function memoryStorage() {
  const entries = new Map();
  return storageFor(() => ({
    setItem: (key, value) => entries.set(key, value),
    getItem: (key) => entries.get(key),
    removeItem: (key) => entries.delete(key),
  }));
}

test('starts immediately, pauses and resumes using elapsed visible time', () => {
  let frame = { monotonic: 5, wall: 100 };
  const clock = new VisibleClock(1250, 3000, () => frame);
  clock.start();
  frame = { monotonic: 605, wall: 700 };
  clock.stop();
  frame = { monotonic: 10005, wall: 10100 };
  clock.sample();
  clock.start();
  frame = { monotonic: 11405, wall: 11500 };
  clock.sample();
  assert.equal(clock.session, 3250);
  assert.equal(clock.lifetime, 5000);
});

test('rejects suspension and clock jumps and supports long and bigint durations', () => {
  assert.equal(elapsedBetween({ monotonic: 5, wall: 100 }, { monotonic: 9000, wall: 9095 }), 0);
  assert.equal(elapsedBetween({ monotonic: 5, wall: 100 }, { monotonic: 505, wall: -400 }), 0);
  assert.equal(elapsedBetween({ monotonic: 5, wall: 100 }, { monotonic: 505, wall: 9000 }), 0);
  assert.equal(formatDuration(100 * 3600 + 62), '100:01:02');
  assert.deepEqual(globalParts('111061722'), ['1,285', '10', '28', '42']);
  assert.equal(globalParts('9223372036854775807')[0], '106,751,991,167,300');
});

test('browser identity and refresh or OAuth journal survive storage, corrupt state fails closed', () => {
  const store = memoryStorage();
  assert.deepEqual(browserIdentity(store), browserIdentity(store));
  assert.notEqual(browserIdentity(store).id, browserIdentity(memoryStorage()).id);
  const journal = getJournal(store, false);
  store.set('session', { ...journal, elapsed: 4398, savedAt: Date.now() });
  assert.equal(getJournal(store, true).id, journal.id);
  assert.equal(getJournal(store, true).elapsed, 4398);
  assert.notEqual(getJournal(store, false).id, journal.id);
  assert.equal(validMilliseconds(-1), 0);
  assert.equal(validMilliseconds('50'), 0);
  const offline = storageFor(() => { throw Error('Storage blocked'); });
  assert.equal(offline.set('session', journal), false);
  assert.equal(offline.get('session'), null);
});

test('salary uses configured working seconds and rejects invalid values', () => {
  assert.equal(calculateSalary(180000, 250, 8, 3600), 90);
  assert.equal(calculateSalary(0, 250, 8, 3600), 0);
  assert.equal(calculateSalary(500, 0, 8, 10), null);
  assert.equal(calculateSalary(500, 250, 0, 10), null);
});

test('certificate names retain international characters and receipts require valid server fields', () => {
  assert.equal(cleanName('  Nguyễn　李\nمريم    '), 'Nguyễn 李 مريم');
  assert.equal(cleanName('A\u202E  B'), 'A B');
  assert.equal(Array.from(cleanName('💫'.repeat(200))).length, 160);
  assert.equal(cleanName('<img src=x>'), '<img src=x>');
  const receipt = { id: crypto.randomUUID(), seconds: 8, issuedAt: new Date().toISOString() };
  assert.equal(validReceipt(receipt), true);
  assert.equal(validReceipt({ ...receipt, issuedAt: 'invalid' }), false);
  assert.equal(validReceipt({ ...receipt, seconds: -1 }), false);
});

test('JSON contains more than 100 distinct original quips', async () => {
  const data = JSON.parse(await readFile(new URL('../src/data/messages.json', import.meta.url), 'utf8'));
  const quips = Object.values(data).flat().map((value) => value.text ?? value);
  assert.equal(quips.length, 118);
  assert.equal(new Set(quips).size, quips.length);
});

test('valid cached stats and controlled jittered quota backoff', () => {
  assert.equal(readGlobal({ total: '-1', active: 0 }), null);
  assert.equal(readGlobal({ total: '2', active: -1 }), null);
  assert.deepEqual(readGlobal({ total: '9007199254740995', active: 1 }, 5000),
    { total: '9007199254740995', active: 1, savedAt: 5000 });
  assert.equal(retryDelay(1, true, () => .5), 60_000);
  assert.equal(retryDelay(90, true, () => .5), 900_000);
  assert.equal(retryDelay(2, false, () => .5), 20_000);
});

test('network retries the same payload, bounds pending seconds and never double-acks', async () => {
  let seconds = 2;
  let tries = 0;
  const bodies = [];
  const journal = { id: 'session' };
  const store = memoryStorage();
  const sync = new SessionSync({
    journal, store, getSeconds: () => seconds, getIdentity: () => ({ id: 'browser', token: 'key' }),
    isActive: () => true, update() {}, persist() {},
    async rpc(name, body) {
      if (name === 'wyl_start') return { code: 'ok', sequence: 0, total: '0', active: 1 };
      bodies.push(body);
      if (tries++ === 0) throw Error('Response lost after acceptance');
      return { code: 'duplicate', sequence: 1, total: '135', active: 1 };
    },
  });
  assert.equal(await sync.sync(), true);
  seconds = 200;
  sync.next = 0;
  assert.equal(await sync.sync(), false);
  assert.equal(journal.network.pending.contribution, 135);
  sync.next = 0;
  seconds = 210;
  assert.equal(await sync.sync(), true);
  assert.deepEqual(bodies[0], bodies[1]);
  assert.equal(journal.network.accounted, 200);
  assert.equal(journal.network.pending, null);
});

test('backend configuration rejects secret keys or non-hosted endpoints', async () => {
  const { validBackend } = await import('../src/config-validation.js');
  const jwt = (role) => `x.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.x`;
  assert.equal(validBackend('https://example.supabase.co', 'sb_publishable_anything'), true);
  assert.equal(validBackend('https://example.supabase.co', jwt('anon')), true);
  assert.equal(validBackend('https://example.supabase.co', 'sb_secret_fake'), false);
  assert.equal(validBackend('https://example.supabase.co', jwt('service_role')), false);
  assert.equal(validBackend('https://example.invalid', jwt('anon')), false);
});

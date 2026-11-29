import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';

const connectionString = process.env.TEST_DATABASE_URL;
let db;
let run;
let exec;
const migration = await readFile(new URL('../supabase/migrations/202611290001_core.sql', import.meta.url), 'utf8');
const fixture = `
  do $$ begin create role anon; exception when duplicate_object then null; end $$;
  do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
  create schema auth;
  create table auth.users (
    id uuid primary key, created_at timestamptz default now(),
    last_sign_in_at timestamptz, raw_app_meta_data jsonb
  );
  create function auth.uid() returns uuid language sql stable as
    $$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
  create function auth.jwt() returns jsonb language sql stable as
    $$select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb$$;
`;

before(async () => {
  if (connectionString) {
    db = new pg.Pool({ connectionString, max: 16 });
    run = (sql, data) => db.query(sql, data);
    exec = (sql) => run(sql);
  } else {
    db = new PGlite();
    run = (sql, data) => db.query(sql, data);
    exec = (sql) => db.exec(sql);
  }
  await exec(fixture);
  await exec(migration);
});

after(async () => { await (connectionString ? db?.end() : db?.close()); });

const identity = () => [crypto.randomUUID(), 'a1'.repeat(32), crypto.randomUUID()];
const call = async (name, args = [], query = run) =>
  (await query(`select public.${name}(${args.map((_, i) => '$' + (i + 1)).join(',')}) as result`, args)).rows[0].result;
const offset = (who, seconds, query = run) => query(
  'update wyl_private.visitor_sessions set last_seen = clock_timestamp() - make_interval(secs => $1) where browser_id = $2',
  [seconds, who[0]],
);
const start = (who, visible = true) => call('wyl_start', [...who, visible]);
const beat = (who, sequence, seconds, visible = true) => call('wyl_heartbeat', [...who, sequence, seconds, visible]);

test('database, anonymous validation, privacy and retention', async (suite) => {
  const a = identity();
  const b = identity();
  const expired = identity();
  await suite.test('starts from zero and denies table access and anonymous issuance', async () => {
    assert.deepEqual(await call('wyl_stats'), { code: 'ok', sequence: null, total: '0', active: 0, interval: 60 });
    const client = connectionString ? await db.connect() : db;
    try {
      await client.query('set role anon');
      await assert.rejects(() => client.query('insert into wyl_private.global_stats default values'), /permission denied/i);
      await assert.rejects(() => client.query('select * from wyl_private.visitor_sessions'), /permission denied/i);
      await assert.rejects(() => call('wyl_issue', [...a, crypto.randomUUID()], client.query.bind(client)), /permission denied/i);
      assert.equal((await call('wyl_stats', [], client.query.bind(client))).total, '0');
    } finally {
      await client.query('reset role');
      if (connectionString) client.release();
    }
  });
  await suite.test('registers idempotently and blocks browser overlap and invalid credentials', async () => {
    assert.equal((await start(a)).active, 1);
    assert.equal((await start(a)).sequence, 0);
    assert.equal((await start([a[0], a[1], crypto.randomUUID()])).code, 'conflict');
    assert.equal((await start([a[0], 'b2'.repeat(32), a[2]])).code, 'invalid');
    assert.equal((await beat([a[0], 'a2'.repeat(32), a[2]], 1, 1)).code, 'invalid');
    assert.equal((await start(b)).active, 2);
  });
  await suite.test('rejects suspicious contributions and enforces sequence, rate, and gap bounds', async () => {
    assert.equal((await beat(a, 1, 0)).code, 'rate_limited');
    await offset(a, 12);
    assert.equal((await beat(a, 1, -1)).code, 'invalid');
    assert.equal((await beat(a, 1, 136)).code, 'invalid');
    assert.equal((await beat(a, 1, 60)).code, 'invalid');
    assert.equal((await beat(a, 2, 6)).code, 'sequence');
    assert.equal((await beat(a, 1, 6)).total, '6');
    await offset(a, 10);
    assert.equal((await beat(a, 1, 6)).code, 'duplicate');
    assert.equal((await call('wyl_stats')).total, '6');
    await offset(a, 500);
    assert.equal((await beat(a, 2, 135, false)).total, '141');
    await offset(a, 8);
    assert.equal((await beat(a, 3, 8)).total, '141');
    await offset(a, 9);
    assert.equal((await beat(a, 2, 8)).code, 'sequence');
  });
  await suite.test('atomic global writes from independent sessions', async () => {
    const identities = [b, ...Array.from({ length: 15 }, identity)];
    await Promise.all(identities.slice(1).map((visitor) => start(visitor)));
    await Promise.all(identities.map((visitor) => offset(visitor, 8)));
    const results = await Promise.all(identities.map((visitor) => beat(visitor, 1, 7)));
    assert.ok(results.every((result) => result.code === 'ok'));
    assert.equal((await call('wyl_stats')).total, String(141 + 7 * identities.length));
  });
  await suite.test('anonymous and authenticated API roles can contribute, with bounded registration intake', async () => {
    for (const role of ['anon', 'authenticated']) {
      const visitor = identity();
      const client = connectionString ? await db.connect() : db;
      const query = client.query.bind(client);
      try {
        await query('set role ' + role);
        assert.equal((await call('wyl_start', [...visitor, true], query)).code, 'ok');
        await query('reset role');
        await offset(visitor, 8, query);
        await query('set role ' + role);
        assert.equal((await call('wyl_heartbeat', [...visitor, 1, 1, true], query)).code, 'ok');
      } finally {
        await query('reset role');
        if (connectionString) client.release();
      }
    }
    await run(`insert into wyl_private.registration_budget values (date_trunc('minute', clock_timestamp()), 450)
      on conflict (minute) do update set requests = 450`);
    assert.equal((await start(identity())).code, 'rate_limited');
    await run('delete from wyl_private.registration_budget');
  });
  await suite.test('Google-only issuance is server-derived and idempotent', async () => {
    const owner = crypto.randomUUID();
    const request = crypto.randomUUID();
    const otherTab = [a[0], a[1], crypto.randomUUID()];
    await offset(a, 5);
    assert.equal((await beat(a, 4, 0, false)).code, 'ok');
    await offset(a, 5);
    assert.equal((await start(otherTab)).sequence, 0);
    await offset(otherTab, 5);
    assert.equal((await beat(otherTab, 1, 0, false)).code, 'ok');
    await offset(otherTab, 5);
    assert.equal((await start(a)).sequence, 4);
    await run('insert into auth.users values ($1)', [owner]);
    const client = connectionString ? await db.connect() : db;
    const query = client.query.bind(client);
    try {
      await query('set role authenticated');
      assert.equal((await call('wyl_issue', [...a, request], query)).code, 'unauthenticated');
      await query("select set_config('request.jwt.claim.sub', $1, false)", [owner]);
      await query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ app_metadata: { provider: 'google' } })]);
      const receipt = await call('wyl_issue', [...a, request], query);
      assert.equal(receipt.seconds, 141);
      assert.match(receipt.id, /^[a-f0-9-]{36}$/);
      assert.ok(Number.isFinite(Date.parse(receipt.issuedAt)));
      assert.deepEqual(await call('wyl_issue', [...a, request], query), receipt);
      assert.equal((await call('wyl_issue', [...a, crypto.randomUUID()], query)).code, 'rate_limited');
      await assert.rejects(() => query('select * from wyl_private.certificates'), /permission denied/i);
    } finally {
      await query("select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false)");
      await query('reset role');
      if (connectionString) client.release();
    }
  });
  await suite.test('expires active sessions, purges rows and keeps durable totals during pause', async () => {
    await start(expired);
    await offset(expired, 86402);
    assert.equal((await beat(expired, 1, 1)).code, 'expired');
    const active = (await call('wyl_stats')).active;
    await offset(a, 181);
    assert.equal((await call('wyl_stats')).active, active - 1);
    const inactiveGoogleUser = crypto.randomUUID();
    const inactiveNonGoogleUser = crypto.randomUUID();
    await run(
      `insert into auth.users (id, created_at, raw_app_meta_data) values
        ($1, now() - interval '181 days', '{"provider":"google"}'),
        ($2, now() - interval '181 days', '{"provider":"email"}')`,
      [inactiveGoogleUser, inactiveNonGoogleUser],
    );
    await run("update wyl_private.certificates set issued_at = now() - interval '31 days'");
    await run('select wyl_private.purge()');
    assert.equal((await run('select count(*)::int as n from wyl_private.visitor_sessions where browser_id = $1', [expired[0]])).rows[0].n, 0);
    assert.equal((await run('select count(*)::int as n from wyl_private.certificates')).rows[0].n, 0);
    assert.equal((await run('select id from auth.users where id in ($1, $2)', [inactiveGoogleUser, inactiveNonGoogleUser])).rows[0].id, inactiveNonGoogleUser);
    await run('update wyl_private.global_stats set tracking_enabled = false');
    assert.equal((await start(identity())).code, 'paused');
    const result = await call('wyl_stats');
    assert.equal(result.code, 'paused');
    assert.equal(result.total, '255');
  });
});

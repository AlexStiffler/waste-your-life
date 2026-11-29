export const MAX_PENDING = 135;
export const INITIAL_INTERVAL = 60_000;

export function retryDelay(failures, rateLimited, random = Math.random) {
  return Math.min(900_000, Math.round((rateLimited ? 60_000 : 10_000) * 2 ** Math.min(failures - 1, 7) * (0.8 + random() * 0.4)));
}

export function readGlobal(data, savedAt = Date.now()) {
  if (!/^(0|[1-9]\d{0,18})$/.test(data?.total) ||
      !Number.isSafeInteger(data.active) || data.active < 0 || !Number.isFinite(savedAt)) return null;
  return { total: String(data.total), active: data.active, savedAt };
}

export class SessionSync {
  constructor({ journal, store, getSeconds, getIdentity, isActive, rpc, update, persist }) {
    Object.assign(this, { journal, store, getSeconds, getIdentity, isActive, rpc, update, persist });
    this.next = 0;
    this.lastRequest = 0;
    this.inflight = null;
    this.followup = null;
    this.failures = 0;
    this.interval = INITIAL_INTERVAL;
  }

  async readOnly() {
    if (Date.now() < this.next) return;
    try {
      const result = await this.rpc('wyl_stats');
      this.snapshot(result, result.code === 'paused' ? 'paused' : 'online');
      this.next = Date.now() + this.interval;
      this.failures = 0;
    } catch (error) { this.failed(error); }
  }

  sync({ urgent = false, keepalive = false, allowHidden = false } = {}) {
    if (this.inflight) {
      if (!urgent) return this.inflight;
      this.followup ??= this.inflight.then(() => {
        this.followup = null;
        return this.sync({ urgent, keepalive, allowHidden });
      });
      return this.followup;
    }
    if (!this.isActive() && !allowHidden) return Promise.resolve(false);
    const now = Date.now();
    if (this.failures && now < this.next) return Promise.resolve(false);
    if (!urgent && now < this.next) return Promise.resolve(false);
    if (urgent && now - this.lastRequest < 1100) {
      if (keepalive || !this.isActive()) return Promise.resolve(false);
      return new Promise((resolve) => setTimeout(resolve, 1100 - (now - this.lastRequest))).then(
        () => this.sync({ urgent, allowHidden }),
      );
    }
    this.lastRequest = now;
    this.inflight = this.send(keepalive).finally(() => { this.inflight = null; });
    return this.inflight;
  }

  credentials() {
    const identity = this.getIdentity();
    return { p_browser: identity.id, p_token: identity.token, p_session: this.journal.id };
  }

  async send(keepalive) {
    try {
      const credentials = this.credentials();
      const elapsed = this.getSeconds();
      let network = this.journal.network;
      const active = this.isActive();
      let result;
      if (!Number.isSafeInteger(network?.sequence) || network.sequence < 0 ||
          !Number.isSafeInteger(network?.accounted) || network.accounted < 0 || network.accounted > elapsed) {
        result = await this.rpc('wyl_start', { ...credentials, p_active: active }, { keepalive });
        if (result.code !== 'ok') return this.applyResponse(result, 'start');
        // The server cannot validate elapsed time before it received registration.
        network = { sequence: result.sequence, accounted: elapsed, pending: null };
        this.journal.network = network;
      } else {
        const pending = network.pending ?? {
          sequence: network.sequence + 1,
          contribution: Math.min(MAX_PENDING, elapsed - network.accounted),
          elapsed, active,
        };
        network.pending = pending;
        this.persist();
        result = await this.rpc('wyl_heartbeat', {
          ...credentials, p_sequence: pending.sequence, p_seconds: pending.contribution, p_active: pending.active,
        }, { keepalive });
        if (!['ok', 'duplicate'].includes(result.code)) return this.applyResponse(result, 'heartbeat');
        network.sequence = result.sequence;
        network.accounted = pending.elapsed;
        network.pending = null;
        if (pending.active !== this.isActive()) this.next = Date.now() + 1100;
      }
      this.persist();
      this.failures = 0;
      this.snapshot(result);
      this.next = this.next > Date.now() && this.next <= Date.now() + 1100
        ? this.next : Date.now() + this.interval;
      return true;
    } catch (error) {
      this.failed(error);
      return false;
    }
  }

  applyResponse(result, request) {
    if (['expired', 'conflict', 'sequence'].includes(result.code) ||
        (result.code === 'invalid' && request === 'heartbeat')) {
      this.journal.network = null;
      this.persist();
    }
    this.failed({ status: ['paused', 'rate_limited'].includes(result.code) ? 429 : 409 });
    this.snapshot(result, result.code === 'paused' ? 'paused' : 'stale');
    return false;
  }

  snapshot(result, state = 'online') {
    const value = readGlobal(result);
    if (!value) return;
    this.interval = Math.min(120_000, Math.max(INITIAL_INTERVAL, (result.interval || 60) * 1000));
    const saved = this.store.get('global');
    if (readGlobal(saved, saved?.savedAt) && BigInt(saved.total) > BigInt(value.total)) return;
    this.store.set('global', value);
    this.update(value, state);
  }

  failed(error) {
    this.failures += 1;
    this.next = Date.now() + retryDelay(this.failures, [402, 429, 503, 509].includes(error.status));
    this.update(null, 'stale');
  }
}

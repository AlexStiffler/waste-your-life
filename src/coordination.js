const LOCK = 'wyl-visible-session';
const LEASE_MS = 3500;

export function coordinate(store, onOwnership) {
  const id = crypto.randomUUID();
  let wanted = false;
  let held = false;
  let pending = false;
  let release;
  let webLocks = Boolean(navigator.locks?.request);

  function update(value) {
    if (value === held) return;
    held = value;
    onOwnership(value);
  }

  function refresh() {
    if (!wanted) return;
    if (webLocks) {
      if (pending || held) return;
      pending = true;
      void navigator.locks.request(LOCK, { ifAvailable: true }, async (lock) => {
        if (!lock || !wanted) return;
        await new Promise((resolve) => {
          release = resolve;
          update(true);
        });
      }).catch(() => { webLocks = false; }).finally(() => { pending = false; });
      return;
    }
    const lease = store.get('lease');
    const now = Date.now();
    if (lease?.id !== id && lease?.until > now && lease.until <= now + LEASE_MS) {
      update(false);
      return;
    }
    const persisted = store.set('lease', { id, until: now + LEASE_MS });
    update(!persisted || store.get('lease')?.id === id);
  }

  function request(value) {
    wanted = value;
    if (wanted) {
      refresh();
      return;
    }
    update(false);
    release?.();
    release = undefined;
    if (!webLocks && store.get('lease')?.id === id) store.remove('lease');
  }

  function maySample() {
    if (webLocks) return held;
    const lease = store.get('lease');
    return held && (!lease || lease.id === id);
  }

  return { request, refresh, maySample };
}

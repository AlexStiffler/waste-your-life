export function storageFor(access) {
  let storage;
  try { storage = access(); } catch { /* Browser blocked storage access. */ }
  return {
    get(key) {
      try { return JSON.parse(storage?.getItem('wyl:' + key) ?? 'null'); } catch { return null; }
    },
    set(key, value) {
      try {
        if (!storage) return false;
        storage.setItem('wyl:' + key, JSON.stringify(value));
        return true;
      } catch { return false; }
    },
    remove(key) {
      try { storage?.removeItem('wyl:' + key); } catch { /* Browser blocked deletion. */ }
    },
  };
}

export function validMilliseconds(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

export const validUuid = (value) => typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

export function browserIdentity(store) {
  const saved = store.get('browser');
  if (validUuid(saved?.id) && /^[0-9a-f]{64}$/.test(saved?.token)) return saved;
  const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, '0')).join('');
  const result = { id: crypto.randomUUID(), token };
  store.set('browser', result);
  return result;
}

export function getJournal(store, restore) {
  const saved = restore && store.get('session');
  if (validUuid(saved?.id) && validMilliseconds(saved.savedAt) + 86400000 > Date.now()) {
    return {
      id: saved.id, elapsed: validMilliseconds(saved.elapsed), network: saved.network ?? null,
      issueKey: validUuid(saved.issueKey) ? saved.issueKey : null,
    };
  }
  return { id: crypto.randomUUID(), elapsed: 0, network: null, issueKey: null };
}

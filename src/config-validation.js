export function validBackend(url, key) {
  return /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url ?? '') && validPublicKey(key);
}

function validPublicKey(value) {
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(value ?? '')) return true;
  try {
    const body = value.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(body)).role === 'anon';
  } catch { return false; }
}

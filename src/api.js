import { validBackend } from './config-validation.js';

const url = import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, '');
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const disabled = import.meta.env.VITE_TRACKING_DISABLED === 'true';

export const configured = !disabled && validBackend(url, key);
export const config = { url, key };
export const canonical = 'https://alexstiffler.github.io/waste-your-life/';

export async function rpc(name, data = {}, { keepalive = false, token } = {}) {
  if (!configured) throw new Error('Global tracking has not been configured.');
  const headers = { 'Content-Type': 'application/json', apikey: key };
  if (token || !key.startsWith('sb_publishable_')) headers.Authorization = 'Bearer ' + (token ?? key);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 9000);
  try {
    const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
      method: 'POST', headers, body: JSON.stringify(data), keepalive, signal: controller.signal,
    });
    if (!response.ok) {
      const error = new Error('The service could not complete this request.');
      error.status = response.status;
      throw error;
    }
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

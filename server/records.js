import { cleanName } from '../src/receipt.js';
import { validUuid } from '../src/storage.js';

export const maxBody = 4096;

export function certificateInput(body) {
  const name = cleanName(body?.name);
  if (!name || !validUuid(body?.id) || !validUuid(body?.browser) ||
      !Number.isSafeInteger(body?.seconds) || body.seconds < 0) return null;
  return { id: body.id, browser: body.browser, name, seconds: body.seconds, issuedAt: new Date().toISOString() };
}

export function publicCertificate({ id, name, seconds, issuedAt }) {
  return { id, name, seconds, issuedAt };
}

export function rankings(records) {
  const best = new Map();
  for (const record of records) {
    if (record.seconds >= (best.get(record.browser)?.seconds ?? 0)) best.set(record.browser, record);
  }
  const sorted = [...best.values()].sort((a, b) => b.seconds - a.seconds || a.issuedAt.localeCompare(b.issuedAt));
  return {
    entries: sorted.slice(0, 10).map(({ name, seconds }) => ({ name, seconds })),
    total: sorted.reduce((sum, { seconds }) => sum + BigInt(seconds), 0n).toString(),
    participants: sorted.length,
  };
}


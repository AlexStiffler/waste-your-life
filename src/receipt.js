import { validUuid } from './storage.js';

export function cleanName(value) {
  if (typeof value !== 'string') return '';
  const clean = value.normalize('NFC')
    .replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/gu, ' ')
    .replace(/\s+/gu, ' ').trim();
  return Array.from(clean).slice(0, 160).join('');
}

export function validReceipt(receipt) {
  return validUuid(receipt?.id) && Number.isSafeInteger(receipt.seconds) && receipt.seconds > 0 &&
    typeof receipt.issuedAt === 'string' && Number.isFinite(Date.parse(receipt.issuedAt));
}

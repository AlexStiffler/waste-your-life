import { certificateInput, maxBody, publicCertificate, rankings } from './records.js';
import assets from 'virtual:site-assets';

const base = '/waste-your-life/';
const filename = 'certificates.json';
const allowedOrigins = new Set(['https://alexstiffler.github.io', 'https://akhilsharma.co']);
const json = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

async function readBody(request) {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const buffer = new Uint8Array(maxBody);
  let offset = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (offset + value.length > maxBody) {
      await reader.cancel();
      return null;
    }
    buffer.set(value, offset);
    offset += value.length;
  }
  try { return JSON.parse(new TextDecoder().decode(buffer.subarray(0, offset))); } catch { return null; }
}

async function readRecords(bucket) {
  const object = await bucket.get(filename);
  const records = object ? await object.json() : [];
  if (!Array.isArray(records)) throw new Error('Invalid certificate store.');
  return { object, records };
}

async function saveCertificate(request, bucket) {
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') {
    return json(415, { error: 'Expected JSON.' });
  }
  const input = certificateInput(await readBody(request));
  if (!input) return json(400, { error: 'Enter a name and a valid lifetime duration.' });
  for (let attempt = 0; attempt < 5; attempt++) {
    const { object, records } = await readRecords(bucket);
    const saved = records.find((record) => record.id === input.id);
    if (saved) return saved.browser === input.browser ? json(200, publicCertificate(saved)) :
      json(409, { error: 'Certificate ID already used.' });
    const onlyIf = new Headers(object ? { 'If-Match': object.httpEtag } : { 'If-None-Match': '*' });
    const written = await bucket.put(filename, JSON.stringify([...records, input]), { onlyIf });
    if (written) return json(201, publicCertificate(input));
  }
  return json(503, { error: 'The certificate store is busy. Try again.' });
}

async function apiResponse(request, env, path) {
  const origin = request.headers.get('Origin');
  const allowed = allowedOrigins.has(origin);
  let response;
  try {
    if (request.method === 'OPTIONS' && allowed) {
      response = new Response(null, { status: 204 });
      response.headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      response.headers.set('Access-Control-Allow-Headers', 'Content-Type');
    } else if (path === 'api/leaderboard' && request.method === 'GET') {
      response = json(200, rankings((await readRecords(env.CERTIFICATES)).records));
    } else if (path === 'api/certificates' && request.method === 'POST') {
      response = await saveCertificate(request, env.CERTIFICATES);
    } else {
      response = json(405, { error: 'Method unavailable.' });
    }
  } catch (error) {
    console.error('Certificate API request failed:', error.message);
    response = json(500, { error: 'The site could not complete this request.' });
  }
  response.headers.set('Vary', 'Origin');
  if (allowed) response.headers.set('Access-Control-Allow-Origin', origin);
  return response;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/' || url.pathname === base.slice(0, -1)) {
      return Response.redirect(new URL(base, url), 302);
    }
    if (!url.pathname.startsWith(base)) return new Response('Page unavailable.', { status: 404 });
    const path = url.pathname.slice(base.length);
    try {
      if (path === 'api/leaderboard' || path === 'api/certificates') {
        return apiResponse(request, env, path);
      }
      const asset = Object.hasOwn(assets, path || 'index.html') && assets[path || 'index.html'];
      if (!asset) return new Response('Page unavailable.', { status: 404 });
      if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 });
      const [type, encoded] = asset;
      return new Response(request.method === 'HEAD' ? null : Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0)), {
        headers: { 'Content-Type': type, 'Cache-Control': path.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' },
      });
    } catch (error) {
      console.error('Site request failed:', error.message);
      return json(500, { error: 'The site could not complete this request.' });
    }
  },
};

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { certificateInput, maxBody, publicCertificate, rankings } from './records.js';

const defaultFile = fileURLToPath(new URL('../data/certificates.json', import.meta.url));

function respond(response, status, data) {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(data));
}

function readRecords(file) {
  try {
    const records = JSON.parse(readFileSync(file, 'utf8'));
    if (!Array.isArray(records)) throw new Error('Invalid certificate store.');
    return records;
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

async function readBody(request) {
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size <= maxBody) chunks.push(chunk);
  }
  if (size > maxBody) return null;
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return null; }
}

export function certificateFileApi() {
  const file = resolve(process.env.WYL_CERTIFICATE_FILE || defaultFile);
  function mount(server) {
    const base = server.config.base;
    server.middlewares.use(async (request, response, next) => {
      const path = request.url?.split('?')[0];
      const leaderboard = path === `${base}api/leaderboard`;
      if (!leaderboard && path !== `${base}api/certificates`) return next();
      if (request.method !== (leaderboard ? 'GET' : 'POST')) {
        return respond(response, 405, { error: 'Method unavailable.' });
      }
      try {
        if (leaderboard) return respond(response, 200, rankings(readRecords(file)));
        if (request.headers['content-type']?.split(';')[0] !== 'application/json') {
          return respond(response, 415, { error: 'Expected JSON.' });
        }
        const input = certificateInput(await readBody(request));
        if (!input) return respond(response, 400, { error: 'Enter a name and a valid lifetime duration.' });
        const records = readRecords(file);
        const saved = records.find((record) => record.id === input.id);
        if (saved && saved.browser !== input.browser) return respond(response, 409, { error: 'Certificate ID already used.' });
        const record = saved ?? input;
        if (!saved) {
          mkdirSync(dirname(file), { recursive: true });
          const temporary = `${file}.${process.pid}.tmp`;
          writeFileSync(temporary, JSON.stringify([...records, record], null, 2) + '\n');
          renameSync(temporary, file);
        }
        return respond(response, saved ? 200 : 201, publicCertificate(record));
      } catch (error) {
        console.error('Certificate store request failed:', error.code || error.message);
        return respond(response, 500, { error: 'The certificate store is temporarily unavailable.' });
      }
    });
  }
  return { name: 'certificate-file-api', configureServer: mount, configurePreviewServer: mount };
}

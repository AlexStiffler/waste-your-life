import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { certificateFileApi } from './server/certificates.js';

export default defineConfig({
  base: '/waste-your-life/',
  plugins: [certificateFileApi(), tailwindcss()],
  server: { fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/data/certificates.json*'] } },
  build: { target: ['chrome107', 'edge107', 'firefox104', 'safari16'] },
});

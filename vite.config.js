import { defineConfig, loadEnv } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { validBackend } from './src/config-validation.js';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const url = env.VITE_SUPABASE_URL;
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if ((url || key) && !validBackend(url, key)) {
    throw new Error('Provide a hosted Supabase URL and a public publishable or legacy anon key. Private keys are prohibited.');
  }
  return {
    base: '/waste-your-life/',
    plugins: [tailwindcss()],
    build: { target: ['chrome107', 'edge107', 'firefox104', 'safari16'] },
  };
});

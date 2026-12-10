import { defineConfig } from 'vite';

// COOP/COEP wlaczaja SharedArrayBuffer - potrzebny do czekania w czasie
// rzeczywistym w workerze i do natychmiastowej pauzy/stopu.
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig({
  base: './',
  server: { headers: isolation },
  preview: { headers: isolation },
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});

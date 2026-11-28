import { defineConfig } from 'vite';

// SharedArrayBuffer needs cross-origin isolation (spec section 12). The same headers
// are in public/_headers for Cloudflare Pages.
const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig({
  server: { headers: isolationHeaders },
  preview: { headers: isolationHeaders },
  build: { target: 'es2023' },
});

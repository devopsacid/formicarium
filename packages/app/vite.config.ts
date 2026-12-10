import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, type Plugin } from 'vite';
import { globalHeaders, parseHeadersFile } from './src/headers-file.ts';

// The Cloudflare Pages file is the single source of truth: dev and preview answer with its
// `/*` block, so the end-to-end tests exercise the real isolation headers and CSP.
const headersText = readFileSync(new URL('./public/_headers', import.meta.url), 'utf8');
const pageHeaders = globalHeaders(parseHeadersFile(headersText));
// `vite dev` injects <style> tags and an HMR socket, which the strict CSP forbids by design;
// everything else (isolation, nosniff, referrer, permissions) still applies there.
const devHeaders = Object.fromEntries(
  Object.entries(pageHeaders).filter(([name]) => name !== 'Content-Security-Policy'),
);

/**
 * The static file server of `vite dev` and `vite preview` leaves the isolation headers off its
 * `304 Not Modified` answers. WebKit then refuses to start the (revalidated) worker script
 * under COEP, so a reload or "New world" would leave the page without a simulation. Setting
 * the headers in a middleware in front of it covers every status.
 */
function headersOnEveryResponse(): Plugin {
  const setter =
    (headers: Record<string, string>) =>
    (_req: IncomingMessage, res: ServerResponse, next: () => void): void => {
      for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
      next();
    };
  return {
    name: 'headers-from-_headers-file',
    configureServer: (server) => void server.middlewares.use(setter(devHeaders)),
    configurePreviewServer: (server) => void server.middlewares.use(setter(pageHeaders)),
  };
}

export default defineConfig({
  plugins: [headersOnEveryResponse()],
  server: { headers: devHeaders },
  preview: { headers: pageHeaders },
  // A literal, so that the production build folds `STUBS_ENABLED` to false and drops the stub.
  define: {
    'import.meta.env.VITE_FM_E2E_STUB': JSON.stringify(process.env['VITE_FM_E2E_STUB'] ?? ''),
  },
  build: {
    target: 'es2023',
    // The R3D spike page (ADR-012 6.1) is dev and e2e only: the production build does not emit it.
    rollupOptions: process.env['VITE_FM_E2E_STUB']
      ? {
          input: {
            main: fileURLToPath(new URL('./index.html', import.meta.url)),
            view3dSpike: fileURLToPath(new URL('./view3d-spike.html', import.meta.url)),
          },
        }
      : {},
  },
});

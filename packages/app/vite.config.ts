import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, type Plugin } from 'vite';

// SharedArrayBuffer needs cross-origin isolation (spec section 12). The same headers
// are in public/_headers for Cloudflare Pages.
const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

/**
 * The static file server of `vite dev` and `vite preview` leaves the isolation headers off its
 * `304 Not Modified` answers. WebKit then refuses to start the (revalidated) worker script
 * under COEP, so a reload or "New world" would leave the page without a simulation. Setting
 * the headers in a middleware in front of it covers every status.
 */
function isolationOnEveryResponse(): Plugin {
  const set = (_req: IncomingMessage, res: ServerResponse, next: () => void): void => {
    for (const [name, value] of Object.entries(isolationHeaders)) res.setHeader(name, value);
    next();
  };
  return {
    name: 'isolation-headers-on-every-response',
    configureServer: (server) => void server.middlewares.use(set),
    configurePreviewServer: (server) => void server.middlewares.use(set),
  };
}

export default defineConfig({
  plugins: [isolationOnEveryResponse()],
  server: { headers: isolationHeaders },
  preview: { headers: isolationHeaders },
  build: { target: 'es2023' },
});

// Dev-only entry of view3d-spike.html (ADR-012 section 6.1). Not part of the production bundle.
// The 3D package is a lazy chunk; when WebGL2 is missing (or `?webgl=off` forces it) the page
// goes back to the 2D app. The main thread never imports the sim or its data.
import type { SpikeHandle } from '@formicarium/render3d';

interface SpikeHook {
  state: 'loading' | 'running' | 'fallback' | 'error';
  handle: SpikeHandle | null;
}
const hook: SpikeHook = { state: 'loading', handle: null };
(globalThis as unknown as { __r3d: SpikeHook }).__r3d = hook;
document.documentElement.dataset['r3d'] = 'loading';

function setState(s: SpikeHook['state']): void {
  hook.state = s;
  document.documentElement.dataset['r3d'] = s;
}

async function main(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const mod = await import('@formicarium/render3d');
  if (params.get('webgl') === 'off' || !mod.hasWebGL2()) {
    setState('fallback');
    location.replace('/');
    return;
  }
  const host = document.getElementById('r3d-host') as HTMLElement;
  const ants = Number(params.get('ants') ?? mod.DEFAULT_SPIKE.ants);
  const dpr = Math.min(window.devicePixelRatio || 1, mod.DEFAULT_SPIKE.pixelRatio);
  hook.handle = mod.startSpike(host, {
    ...mod.DEFAULT_SPIKE,
    ants,
    pixelRatio: dpr,
    antShape: params.get('shape') === 'mesh' ? 'mesh' : 'quad',
  });
  setState('running');
}

main().catch(() => {
  // A failed probe or context creation is a clean fallback to the 2D app, never a crash.
  setState('fallback');
  location.replace('/');
});

import type { BridgeMode } from '@formicarium/protocol';

export interface BridgeEnv {
  crossOriginIsolated: boolean;
  hasSharedArrayBuffer: boolean;
  /** `location.search`, for `?bridge=copy`. */
  search: string;
}

/** ADR-004 section 2: shared when isolated and available, unless `?bridge=copy` forces copy. */
export function selectBridgeMode(env: BridgeEnv): BridgeMode {
  const forced = new URLSearchParams(env.search).get('bridge');
  if (forced === 'copy') return 'copy';
  return env.crossOriginIsolated && env.hasSharedArrayBuffer ? 'shared' : 'copy';
}

export function currentBridgeEnv(): BridgeEnv {
  return {
    crossOriginIsolated: globalThis.crossOriginIsolated === true,
    hasSharedArrayBuffer: typeof SharedArrayBuffer === 'function',
    search: globalThis.location?.search ?? '',
  };
}

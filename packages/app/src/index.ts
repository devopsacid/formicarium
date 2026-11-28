export const PACKAGE_NAME = '@formicarium/app';
export { SimClient, DEFAULT_CAPACITY } from './client/sim-client.ts';
export type {
  InspectResult,
  SimClientOptions,
  StatusMessage,
  WorkerLike,
  Unsubscribe,
} from './client/sim-client.ts';
export { selectBridgeMode } from './client/bridge-mode.ts';
export type { BridgeEnv } from './client/bridge-mode.ts';
export type { SimBackend, SimBackendFactory, SimInitOptions } from './worker/backend.ts';
export { buildColonyPanelData } from './client/colony-panel.ts';
export type { ColonyPanelData, PilePanel } from './client/colony-panel.ts';

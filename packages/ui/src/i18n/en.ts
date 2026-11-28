/** English message catalog. Keys are append-only; other languages mirror this key set. */
export const en = {
  'time.group': 'Simulation speed',
  'time.pause': 'Pause',
  'time.speed1': '1×',
  'time.speed3': '3×',
  'time.speed10': '10×',
  'hud.title': 'Debug',
  'hud.bridge': 'Bridge',
  'hud.tick': 'Tick',
  'hud.tickMs': 'Tick ms',
  'hud.entities': 'Entities',
  'hud.fps': 'FPS',
  'hud.lag': 'Lag ticks',
  'hud.bridge.shared': 'shared',
  'hud.bridge.copy': 'copy',
  'hud.bridge.none': '-',
  'app.canvasLabel': 'Simulation view',
  'app.error': 'Simulation error',
} as const;

export type MessageKey = keyof typeof en;

interface CanvasLike {
  getContext(id: string): unknown;
}

/**
 * Whether a WebGL context can be made at all. The renderer is WebGL only (Pixi's WebGPU
 * and canvas paths are not shipped), so without it the page says so instead of drawing half
 * a world. `makeCanvas` is injectable for tests.
 */
export function hasWebGL(
  makeCanvas: () => CanvasLike = () => document.createElement('canvas'),
): boolean {
  try {
    const canvas = makeCanvas();
    return canvas.getContext('webgl2') != null || canvas.getContext('webgl') != null;
  } catch {
    return false;
  }
}

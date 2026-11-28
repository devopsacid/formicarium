/**
 * One camera per view layer (surface 0, nest 2 and up). Leaving a layer stores its camera and
 * coming back restores it, so the surface view is where the user left it. A layer visited for the
 * first time starts fitted (the whole world, or the whole chamber with its margin).
 */
import {
  clampCamera,
  createCamera,
  fitCamera,
  minZoom,
  resizeCamera,
  setWorldSize,
  type CameraState,
} from './camera.ts';

/** A camera with a new world size; a camera that showed the whole world still does. */
export function withWorldSize(cam: CameraState, worldW: number, worldH: number): CameraState {
  if (worldW === cam.worldW && worldH === cam.worldH) return cam;
  const fit = cam.zoom <= minZoom(cam) * 1.0001;
  const next = setWorldSize(cam, worldW, worldH);
  return fit ? clampCamera({ ...next, zoom: minZoom(next) }) : next;
}

export class LayerCameras {
  private readonly saved = new Map<number, CameraState>();

  has(layer: number): boolean {
    return this.saved.has(layer);
  }

  save(layer: number, cam: CameraState): void {
    this.saved.set(layer, cam);
  }

  /**
   * Camera for `layer` in a view of viewW x viewH over a world of worldW x worldH: the saved one
   * (re-clamped to the current view and world), or a fitted new one.
   */
  enter(layer: number, viewW: number, viewH: number, worldW: number, worldH: number): CameraState {
    const old = this.saved.get(layer);
    if (old === undefined) return fitCamera(createCamera(worldW, worldH, viewW, viewH));
    return withWorldSize(resizeCamera(old, viewW, viewH), worldW, worldH);
  }
}

export const PACKAGE_NAME = '@formicarium/render';

// Typecheck-level proof that the renderer dependency resolves; no runtime use yet.
export type RenderApplication = import('pixi.js').Application;

/**
 * Three.js geometry of the props (ADR-012 section 4.4), procedural and unit-sized so the instance
 * matrices of `props.ts` scale them: see `writePropMatrix` for the conventions.
 */
import {
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  IcosahedronGeometry,
  PlaneGeometry,
  Uint16BufferAttribute,
} from 'three';
import type { PropMesh } from './props.ts';

function merge(parts: BufferGeometry[]): BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const idx: number[] = [];
  for (const g of parts) {
    const base = pos.length / 3;
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nrm.push(n.getX(i), n.getY(i), n.getZ(i));
    }
    const ix = g.getIndex();
    if (ix !== null) for (let i = 0; i < ix.count; i++) idx.push(base + ix.getX(i));
    g.dispose();
  }
  const out = new BufferGeometry();
  out.setAttribute('position', new Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new Float32BufferAttribute(nrm, 3));
  out.setIndex(new Uint16BufferAttribute(idx, 1));
  return out;
}

export function buildPropGeometry(mesh: PropMesh): BufferGeometry {
  switch (mesh) {
    case 'stone':
      return new IcosahedronGeometry(1, 1);
    case 'log':
    case 'root': {
      // along +x, unit length, unit radius
      const g = new CylinderGeometry(1, 1, 1, mesh === 'log' ? 9 : 5, 1);
      g.rotateZ(-Math.PI / 2);
      return g;
    }
    case 'trunk': {
      // standing on +z from 0 to 1
      const g = new CylinderGeometry(0.8, 1, 1, 10, 1);
      g.rotateX(Math.PI / 2);
      g.translate(0, 0, 0.5);
      return g;
    }
    case 'cards': {
      const a = new PlaneGeometry(2, 1);
      a.rotateX(Math.PI / 2);
      a.translate(0, 0, 0.5);
      const b = new PlaneGeometry(2, 1);
      b.rotateX(Math.PI / 2);
      b.rotateZ(Math.PI / 2);
      b.translate(0, 0, 0.5);
      return merge([a, b]);
    }
    case 'wall':
      return new BoxGeometry(1, 2, 1);
  }
}

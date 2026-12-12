import { describe, expect, it, vi } from 'vitest';
import type { VNode } from 'preact';
import { CameraButtons, ViewModeToggle } from './view3d-controls.tsx';

const click = { detail: 0, currentTarget: { blur: () => undefined } } as unknown as MouseEvent;

describe('ViewModeToggle', () => {
  it('is absent without a handler and asks for the other view when pressed', () => {
    expect(ViewModeToggle({ state: { view: '2d', view3d: 'ready' }, handlers: {} })).toBeNull();
    const onView = vi.fn();
    const node = ViewModeToggle({
      state: { view: '2d', view3d: 'ready' },
      handlers: { onView },
    }) as VNode<Record<string, unknown>>;
    expect(node.props['id']).toBe('btn-view-3d');
    expect(node.props['aria-pressed']).toBe(false);
    (node.props['onClick'] as (e: MouseEvent) => void)(click);
    expect(onView).toHaveBeenCalledWith('3d');
    const on = ViewModeToggle({
      state: { view: '3d', view3d: 'ready' },
      handlers: { onView },
    }) as VNode<Record<string, unknown>>;
    expect(on.props['aria-pressed']).toBe(true);
    (on.props['onClick'] as (e: MouseEvent) => void)(click);
    expect(onView).toHaveBeenLastCalledWith('2d');
  });
  it('is busy while the chunk loads', () => {
    const node = ViewModeToggle({
      state: { view: '2d', view3d: 'loading' },
      handlers: { onView: () => undefined },
    }) as VNode<Record<string, unknown>>;
    expect(node.props['aria-busy']).toBe(true);
  });
});

describe('CameraButtons', () => {
  const buttons = (view: '2d' | '3d', h = { onRotate: vi.fn(), onTilt: vi.fn() }) => {
    const node = CameraButtons({ state: { view }, handlers: h }) as VNode<{
      children: VNode<Record<string, unknown>>[];
    }> | null;
    return { node, h };
  };
  it('shows only in 3D', () => {
    expect(buttons('2d').node).toBeNull();
    expect(buttons('3d').node).not.toBeNull();
  });
  it('has rotate left and right and tilt up and down, each calling its handler', () => {
    const { node, h } = buttons('3d');
    const list = node?.props.children ?? [];
    expect(list.map((b) => b.props['id'])).toEqual([
      'btn-rotate-left',
      'btn-rotate-right',
      'btn-tilt-up',
      'btn-tilt-down',
    ]);
    for (const b of list) (b.props['onClick'] as (e: MouseEvent) => void)(click);
    expect(h.onRotate.mock.calls).toEqual([[-1], [1]]);
    expect(h.onTilt.mock.calls).toEqual([[1], [-1]]);
  });
});

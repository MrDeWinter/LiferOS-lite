import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

/**
 * Panning and zooming a picture of things laid out in their own units (a relation tree, the world graph): the wheel
 * zooms towards the pointer (in a card's text only with Ctrl, so the page still scrolls), dragging the background
 * moves it. `view` is screen = unit × scale + (tx, ty).
 */
export interface PanView {
  scale: number;
  tx: number;
  ty: number;
}

export function usePanZoom(boxRef: RefObject<HTMLElement | null>, options: { min?: number; max?: number; wheelNeedsCtrl?: boolean } = {}) {
  const min = options.min ?? 0.15;
  const max = options.max ?? 3;
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<PanView>({ scale: 1, tx: 0, ty: 0 });
  const pan = useRef<{ x: number; y: number; tx: number; ty: number; moved: boolean } | null>(null);

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [boxRef]);

  const zoomAt = useCallback(
    (factor: number, sx: number, sy: number) =>
      setView((v) => {
        const scale = Math.min(max, Math.max(min, v.scale * factor));
        const k = scale / v.scale;
        return { scale, tx: sx - (sx - v.tx) * k, ty: sy - (sy - v.ty) * k };
      }),
    [min, max],
  );

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (options.wheelNeedsCtrl && !e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0016)), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [boxRef, zoomAt, options.wheelNeedsCtrl]);

  /** Shows a box of the layout (its own units) in the middle, with a margin. */
  const fit = useCallback(
    (box: { x: number; y: number; w: number; h: number }, margin = 40, most = 1.2) => {
      if (!size.w || !size.h) return;
      const scale = Math.min(most, Math.max(min, Math.min((size.w - margin * 2) / Math.max(1, box.w), (size.h - margin * 2) / Math.max(1, box.h))));
      setView({ scale, tx: size.w / 2 - (box.x + box.w / 2) * scale, ty: size.h / 2 - (box.y + box.h / 2) * scale });
    },
    [size.w, size.h, min],
  );

  const local = (e: { clientX: number; clientY: number }) => {
    const r = boxRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const toUnits = (e: { clientX: number; clientY: number }) => {
    const p = local(e);
    return { x: (p.x - view.tx) / view.scale, y: (p.y - view.ty) / view.scale };
  };

  /** Background dragging: call from the background's pointer handlers. Answers whether it was a click (not moved). */
  const panHandlers = {
    start: (e: React.PointerEvent) => {
      pan.current = { ...local(e), tx: view.tx, ty: view.ty, moved: false };
    },
    move: (e: React.PointerEvent) => {
      const p = pan.current;
      if (!p) return false;
      const at = local(e);
      if (!p.moved && Math.hypot(at.x - p.x, at.y - p.y) < 4) return false;
      p.moved = true;
      setView((v) => ({ ...v, tx: p.tx + at.x - p.x, ty: p.ty + at.y - p.y }));
      return true;
    },
    end: () => {
      const p = pan.current;
      pan.current = null;
      return !p?.moved;
    },
    active: () => !!pan.current,
  };

  return { size, view, setView, zoomAt, fit, local, toUnits, panHandlers };
}

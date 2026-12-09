import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

// Read-only picture of a shared drawing: fitted to the screen on arrival,
// with pan and zoom by mouse wheel, drag, pinch, double-click/tap and buttons.

const MIN_SCALE = 0.1;
const MAX_SCALE = 12;

// Add a margin around Indigo's SVG; its viewBox is tight and can clip curved arrows.
export function padSvg(svgText, pad = 12) {
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  const svg = doc.documentElement;
  const vb = (svg.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
  if (vb.length !== 4 || vb.some(Number.isNaN)) return { svg: svgText, width: 0, height: 0 };
  const [x, y, w, h] = [vb[0] - pad, vb[1] - pad, vb[2] + 2 * pad, vb[3] + 2 * pad];
  svg.setAttribute('viewBox', `${x} ${y} ${w} ${h}`);
  svg.setAttribute('width', w);
  svg.setAttribute('height', h);
  return { svg: new XMLSerializer().serializeToString(doc), width: w, height: h };
}

export default function Viewer({ svgUrl, width, height }) {
  const boxRef = useRef(null);
  const view = useRef({ s: 1, x: 0, y: 0 });
  const pointers = useRef(new Map());
  const gesture = useRef(null);
  const [, setTick] = useState(0);
  const redraw = () => setTick((t) => t + 1);

  const fit = useCallback(() => {
    const box = boxRef.current;
    if (!box || !width || !height) return;
    const cw = box.clientWidth;
    const ch = box.clientHeight;
    // Fill the screen, but don't blow a single small molecule up absurdly.
    const s = Math.min((cw * 0.94) / width, (ch * 0.9) / height, 4);
    view.current = { s, x: (cw - width * s) / 2, y: (ch - height * s) / 2 };
    redraw();
  }, [width, height]);

  useLayoutEffect(fit, [fit, svgUrl]);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const ro = new ResizeObserver(() => fit());
    ro.observe(box);
    return () => ro.disconnect();
  }, [fit]);

  // Zoom by factor k keeping the screen point (px, py) still.
  const zoomAt = (k, px, py) => {
    const v = view.current;
    const s = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.s * k));
    const r = s / v.s;
    view.current = { s, x: px - (px - v.x) * r, y: py - (py - v.y) * r };
    redraw();
  };
  const center = () => {
    const b = boxRef.current;
    return [b.clientWidth / 2, b.clientHeight / 2];
  };
  const local = (e) => {
    const r = boxRef.current.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  // Wheel must be non-passive to stop the page from scrolling.
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const onWheel = (e) => {
      e.preventDefault();
      const [px, py] = local(e);
      zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), px, py);
    };
    box.addEventListener('wheel', onWheel, { passive: false });
    return () => box.removeEventListener('wheel', onWheel);
  }, []);

  const startGesture = () => {
    const pts = [...pointers.current.values()];
    const v = { ...view.current };
    if (pts.length === 1) {
      gesture.current = { kind: 'pan', start: pts[0], v };
    } else if (pts.length >= 2) {
      const [a, b] = pts;
      gesture.current = {
        kind: 'pinch',
        dist: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1,
        mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
        v,
      };
    } else {
      gesture.current = null;
    }
  };

  const onPointerDown = (e) => {
    if (e.target.closest('button')) return;
    boxRef.current.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, local(e));
    startGesture();
  };
  const onPointerMove = (e) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, local(e));
    const g = gesture.current;
    if (!g) return;
    const pts = [...pointers.current.values()];
    if (g.kind === 'pan' && pts.length === 1) {
      view.current = { s: g.v.s, x: g.v.x + pts[0][0] - g.start[0], y: g.v.y + pts[0][1] - g.start[1] };
    } else if (g.kind === 'pinch' && pts.length >= 2) {
      const [a, b] = pts;
      const dist = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const s = Math.min(MAX_SCALE, Math.max(MIN_SCALE, (g.v.s * dist) / g.dist));
      const r = s / g.v.s;
      view.current = {
        s,
        x: mid[0] - (g.mid[0] - g.v.x) * r,
        y: mid[1] - (g.mid[1] - g.v.y) * r,
      };
    }
    redraw();
  };
  const onPointerUp = (e) => {
    pointers.current.delete(e.pointerId);
    startGesture();
  };

  // Double-click / double-tap: zoom in 2x there, or back to fit when already zoomed in.
  const lastTap = useRef(0);
  const fitScale = () => {
    const box = boxRef.current;
    return Math.min((box.clientWidth * 0.94) / width, (box.clientHeight * 0.9) / height, 4);
  };
  const onDoubleAt = (px, py) => {
    if (view.current.s > fitScale() * 1.3) fit();
    else zoomAt(2, px, py);
  };
  const onClick = (e) => {
    if (e.target.closest('button')) return;
    const now = Date.now();
    if (now - lastTap.current < 300) {
      const [px, py] = local(e);
      onDoubleAt(px, py);
      lastTap.current = 0;
    } else {
      lastTap.current = now;
    }
  };

  const { s, x, y } = view.current;
  return (
    <div
      className="viewer"
      ref={boxRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onClick={onClick}
    >
      {svgUrl ? (
        <img
          className="viewer-img"
          src={svgUrl}
          alt="Shared chemical drawing"
          draggable={false}
          style={{ width, height, transform: `translate(${x}px, ${y}px) scale(${s})` }}
        />
      ) : (
        <div className="viewer-loading">Loading drawing…</div>
      )}
      {svgUrl && (
        <div className="viewer-controls">
          <button onClick={() => zoomAt(1.4, ...center())} aria-label="Zoom in">+</button>
          <button onClick={() => zoomAt(1 / 1.4, ...center())} aria-label="Zoom out">−</button>
          <button onClick={fit} aria-label="Fit drawing to screen">Fit</button>
        </div>
      )}
    </div>
  );
}

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { AnimatePresence, animate, motion, useMotionValue } from 'motion/react';

const HOLD_MS = 180;
const FLICK = 36;
const DEAD_ZONE = 24;
const DISC = 116;
const RING = 80;
const HUB = 32;
const LEAN = 7;
const TRAIL_MS = 260;
const EASE_OUT = [0.23, 1, 0.32, 1];

const MOVE_KEYS = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
};

const round = (n) => Math.round(n * 100) / 100;

function pick(dx, dy, count) {
  if (Math.hypot(dx, dy) < DEAD_ZONE) return -1;
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
  const step = 360 / count;
  return Math.round((((angle % 360) + 360) % 360) / step) % count;
}

function sectorPath(span) {
  const half = ((span / 2 - 1.5) * Math.PI) / 180;
  const inner = HUB + 5;
  const outer = DISC - 5;
  const point = (r, a) => `${round(r * Math.sin(a))} ${round(-r * Math.cos(a))}`;
  return [
    `M${point(inner, -half)}`,
    `L${point(outer, -half)}`,
    `A${outer} ${outer} 0 0 1 ${point(outer, half)}`,
    `L${point(inner, half)}`,
    `A${inner} ${inner} 0 0 0 ${point(inner, -half)}`,
    'Z',
  ].join(' ');
}

function haptic() {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    navigator.vibrate(4);
  }
}

export default function MarkingMenu({ items = [], onSelect, children, triggerRef: externalTriggerRef }) {
  const list = items.slice(0, 8);
  const count = list.length;
  const step = 360 / count;
  const menuId = useId();

  const surfaceRef = useRef(null);
  const internalTriggerRef = useRef(null);
  const triggerRef = externalTriggerRef || internalTriggerRef;
  const menuRef = useRef(null);
  const aimRef = useRef(null);
  const trailRef = useRef(null);
  const gestureRef = useRef(null);
  const trailPoints = useRef([]);
  const trailFrame = useRef(0);

  const [open, setOpen] = useState(null);
  const [selected, setSelected] = useState(-1);
  const [flash, setFlash] = useState(null);

  const openRef = useRef(open);
  openRef.current = open;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  const wedge = useMotionValue(0);

  useEffect(() => {
    if (selected < 0) return;
    const from = wedge.get();
    const to = selected * step;
    const delta = ((((to - from) % 360) + 540) % 360) - 180;
    const controls = animate(wedge, from + delta, { type: 'spring', stiffness: 520, damping: 36 });
    return () => controls.stop();
  }, [selected, step, wedge]);

  const local = useCallback((event) => {
    const rect = surfaceRef.current?.getBoundingClientRect();
    return {
      x: event.clientX - (rect?.left ?? 0),
      y: event.clientY - (rect?.top ?? 0),
    };
  }, []);

  const place = useCallback((x, y) => {
    const rect = surfaceRef.current?.getBoundingClientRect();
    const w = rect?.width ?? window.innerWidth;
    const h = rect?.height ?? window.innerHeight;
    const pad = DISC + 12;
    return {
      x: w > pad * 2 ? Math.min(Math.max(x, pad), w - pad) : w / 2,
      y: h > pad * 2 ? Math.min(Math.max(y, pad), h - pad) : h / 2,
    };
  }, []);

  const select = useCallback((index) => {
    if (index !== selectedRef.current) {
      selectedRef.current = index;
      setSelected(index);
      if (index >= 0) haptic();
    }
  }, []);

  const aim = useCallback((x, y) => {
    const menu = openRef.current;
    if (!menu) return;
    const dx = x - menu.x;
    const dy = y - menu.y;
    const tick = aimRef.current;
    if (tick) {
      const away = Math.hypot(dx, dy) >= DEAD_ZONE;
      tick.style.opacity = away ? '1' : '0';
      tick.style.transform = `rotate(${Math.atan2(dy, dx) + Math.PI / 2}rad)`;
    }
    select(pick(dx, dy, count));
  }, [count, select]);

  const close = useCallback(() => {
    const menu = openRef.current;
    openRef.current = null;
    setOpen(null);
    select(-1);
    if (menu?.fromKeyboard) triggerRef.current?.focus();
  }, [select, triggerRef]);

  const commit = useCallback((index, at, originEl) => {
    const item = list[index];
    if (item) {
      onSelect?.(item, originEl || triggerRef.current || surfaceRef.current);
      if (at) setFlash({ item, ...at, key: performance.now() });
    }
    close();
  }, [list, onSelect, close, triggerRef]);

  const show = useCallback((x, y, mode, fromKeyboard = false) => {
    const at = place(x, y);
    const menu = { ...at, mode, fromKeyboard };
    openRef.current = menu;
    setOpen(menu);
    select(fromKeyboard ? 0 : -1);
  }, [place, select]);

  const drawTrail = useCallback(() => {
    trailFrame.current = 0;
    const now = performance.now();
    const points = trailPoints.current;
    while (points.length > 0 && now - points[0].t > TRAIL_MS) points.shift();
    const path = trailRef.current;
    if (path) {
      path.setAttribute('d', points.map((p, i) => `${i === 0 ? 'M' : 'L'}${round(p.x)} ${round(p.y)}`).join(''));
    }
    if (points.length > 0) trailFrame.current = requestAnimationFrame(drawTrail);
  }, []);

  const addTrail = useCallback((x, y) => {
    trailPoints.current.push({ x, y, t: performance.now() });
    if (!trailFrame.current) trailFrame.current = requestAnimationFrame(drawTrail);
  }, [drawTrail]);

  useEffect(() => () => {
    cancelAnimationFrame(trailFrame.current);
    window.clearTimeout(gestureRef.current?.timer);
  }, []);

  const onPointerDown = (event) => {
    if (event.button !== 0) return;
    if (openRef.current?.mode === 'sticky' && !event.target.closest('[data-marking-trigger], .marking-disc-wrap')) {
      close();
    }
  };

  const onPointerMove = (event) => {
    if (openRef.current?.mode === 'sticky') {
      const p = local(event);
      aim(p.x, p.y);
    }
  };

  const onPointerUp = () => {};
  const onPointerCancel = () => {};

  const onContextMenu = undefined;

  const openFromButton = useCallback((anchorEl) => {
    if (openRef.current) { close(); return; }
    const rect = surfaceRef.current?.getBoundingClientRect();
    if (anchorEl && rect) {
      const a = anchorEl.getBoundingClientRect();
      show(a.left - rect.left + a.width / 2, a.bottom - rect.top + DISC + 12, 'sticky', true);
    } else {
      show((rect?.width ?? window.innerWidth) / 2, 220, 'sticky', true);
    }
  }, [close, show]);

  useEffect(() => {
    if (open?.fromKeyboard) menuRef.current?.focus();
  }, [open]);

  const onMenuKeyDown = (event) => {
    const index = selectedRef.current;
    const move = MOVE_KEYS[event.key];
    const digit = Number.parseInt(event.key, 10);
    if (move) {
      event.preventDefault();
      let from = index;
      if (index < 0) from = move > 0 ? -1 : 1;
      select((from + move + count) % count);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      commit(index);
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      close();
    } else if (digit >= 1 && digit <= count) {
      event.preventDefault();
      commit(digit - 1);
    }
  };

  const active = selected >= 0 ? list[selected] : undefined;

  return (
    <div
      ref={surfaceRef}
      className="marking-surface"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      {typeof children === 'function' ? children({ openMenu: openFromButton, menuOpen: Boolean(open), menuId }) : children}

      <svg aria-hidden="true" className="marking-trail">
        <path ref={trailRef} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} />
      </svg>

      <AnimatePresence>
        {open ? (
          <motion.div
            key="menu"
            ref={menuRef}
            id={menuId}
            role="menu"
            tabIndex={-1}
            aria-label="Navigation menu"
            aria-activedescendant={active ? `${menuId}-${active.id}` : undefined}
            className="marking-disc-wrap"
            style={{ left: open.x - DISC, top: open.y - DISC, width: DISC * 2, height: DISC * 2 }}
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.12 } }}
            transition={{ duration: 0.16, ease: EASE_OUT }}
            onKeyDown={onMenuKeyDown}
          >
            <div className="marking-disc" />
            <motion.div
              aria-hidden="true"
              className="marking-wedge"
              initial={{ opacity: 0 }}
              animate={{ opacity: selected >= 0 ? 1 : 0 }}
              style={{ rotate: wedge }}
              transition={{ duration: 0.12 }}
            >
              <svg aria-hidden="true" width={DISC * 2} height={DISC * 2} viewBox={`${-DISC} ${-DISC} ${DISC * 2} ${DISC * 2}`} style={{ overflow: 'visible' }}>
                <path className="marking-sector" d={sectorPath(step)} />
              </svg>
            </motion.div>

            {list.map((item, index) => {
              const angle = ((index * step - 90) * Math.PI) / 180;
              const cos = Math.cos(angle);
              const sin = Math.sin(angle);
              const isSelected = index === selected;
              const IconComp = item.icon;
              return (
                <motion.div
                  key={item.id}
                  id={`${menuId}-${item.id}`}
                  role="menuitem"
                  aria-label={item.label}
                  className={`marking-item ${isSelected ? 'selected' : ''}`}
                  initial={{ opacity: 0, x: round(cos * RING * 0.55), y: round(sin * RING * 0.55) }}
                  animate={{ opacity: 1, x: round(cos * (RING + (isSelected ? LEAN : 0))), y: round(sin * (RING + (isSelected ? LEAN : 0))) }}
                  transition={{ type: 'spring', stiffness: 600, damping: 34, delay: open.mode === 'press' ? index * 0.015 : 0 }}
                  onClick={(e) => { e.stopPropagation(); commit(index, undefined, e.currentTarget); }}
                >
                  <IconComp size={18} strokeWidth={1.75} />
                </motion.div>
              );
            })}

            <div
              className="marking-hub"
              style={{ width: HUB * 2, height: HUB * 2, marginLeft: -HUB, marginTop: -HUB }}
            >
              <div ref={aimRef} className="marking-aim">
                <span className="marking-aim-dot" />
              </div>
              <AnimatePresence initial={false} mode="popLayout">
                <motion.span
                  key={active?.id ?? 'none'}
                  className="marking-hub-label"
                  initial={{ opacity: 0, filter: 'blur(2px)' }}
                  animate={{ opacity: 1, filter: 'blur(0px)' }}
                  exit={{ opacity: 0, filter: 'blur(2px)' }}
                  transition={{ duration: 0.12, ease: EASE_OUT }}
                >
                  {active?.label ?? ''}
                </motion.span>
              </AnimatePresence>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <AnimatePresence>
        {flash ? (
          <motion.div
            key={flash.key}
            className="marking-flash"
            style={{ left: flash.x + 12, top: flash.y - 32 }}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: [0, 1, 1, 0], y: [4, 0, 0, -4] }}
            transition={{ duration: 0.9, times: [0, 0.15, 0.7, 1] }}
            onAnimationComplete={() => setFlash(null)}
          >
            <flash.item.icon size={14} strokeWidth={1.75} />
            <span>{flash.item.label}</span>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

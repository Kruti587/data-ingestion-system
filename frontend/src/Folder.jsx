import React, { useState } from 'react';

export default function Folder({
  label = 'Folder',
  items = [],
  onItemClick,
  mode = 'book',
  variant = 'glass',
  color = '#7aa7ff',
  theme = 'light',
}) {
  const [open, setOpen] = useState(false);
  const [hoveredIdx, setHoveredIdx] = useState(null);

  const isLight = theme === 'light';
  const textPrimary = isLight ? '#111827' : '#fafafa';
  const textMuted = isLight ? '#52525b' : '#a1a1aa';
  const cardBg = isLight ? 'rgba(255, 255, 255, 0.96)' : 'rgba(24, 24, 27, 0.92)';
  const lineBg = isLight ? '#e4e4e7' : '#3f3f46';

  const visibleItems = items.slice(0, 3);

  // Convert hex color to rgba for frosted glass pocket
  const hexToRgba = (hex, alpha) => {
    const clean = hex.replace('#', '');
    if (clean.length !== 6) return hex;
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  };

  const frontBg = variant === 'glass' ? hexToRgba(color, 0.42) : color;
  const backBg = variant === 'glass' ? hexToRgba(color, 0.78) : color;

  return (
    <div
      style={{
        display: 'inline-flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 10,
        paddingTop: 64,
        userSelect: 'none',
      }}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => { setOpen(false); setHoveredIdx(null); }}
    >
      <div
        role="button"
        tabIndex={0}
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen((v) => !v); }
        }}
        style={{
          position: 'relative',
          width: 164,
          height: 118,
          cursor: 'pointer',
          perspective: 800,
          outline: 'none',
        }}
      >
        {/* Unified SVG back plate + tab (no overlapping opacity seam) */}
        <svg
          width="164"
          height="118"
          viewBox="0 0 164 118"
          style={{ position: 'absolute', inset: 0, zIndex: 1, overflow: 'visible' }}
          aria-hidden="true"
        >
          <path
            d="M 16 0 L 58 0 C 64 0 67 4 71 10 L 148 10 C 156.8 10 164 17.2 164 26 L 164 102 C 164 110.8 156.8 118 148 118 L 16 118 C 7.2 118 0 110.8 0 102 L 0 16 C 0 7.2 7.2 0 16 0 Z"
            fill={backBg}
          />
        </svg>

        {/* Fanning paper sheets */}
        {visibleItems.map((item, idx) => {
          const layouts = [
            { x: -78, y: -52, r: -10 },
            { x: 0, y: -74, r: 0 },
            { x: 78, y: -52, r: 10 },
          ];
          const pos = layouts[idx] || { x: 0, y: -54, r: 0 };
          const isHovered = hoveredIdx === idx;
          const liftY = isHovered ? -8 : 0;

          return (
            <button
              key={item.title || idx}
              type="button"
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              onClick={(e) => {
                e.stopPropagation();
                if (onItemClick) onItemClick(item, idx);
              }}
              style={{
                position: 'absolute',
                left: 12,
                right: 12,
                top: 18,
                height: 86,
                border: 'none',
                borderRadius: 12,
                background: cardBg,
                boxShadow: isHovered
                  ? '0 10px 22px rgba(17, 24, 39, 0.16)'
                  : '0 4px 12px rgba(17, 24, 39, 0.10)',
                padding: '10px 11px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'flex-start',
                gap: 8,
                textAlign: 'left',
                color: textPrimary,
                fontFamily: 'inherit',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
                transform: open
                  ? `translate(${pos.x}px, ${pos.y + liftY}px) rotate(${pos.r}deg) scale(${isHovered ? 1.05 : 1})`
                  : `translate(0px, ${-idx * 3}px) rotate(0deg) scale(${1 - (2 - idx) * 0.02})`,
                transition: 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 200ms ease',
                zIndex: isHovered ? 9 : 2 + idx,
              }}
            >
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', width: '100%' }}>
                {item.title}
              </span>
              {item.image ? (
                <img
                  src={item.image}
                  alt={item.title || ''}
                  style={{ width: '100%', height: 38, objectFit: 'cover', borderRadius: 7 }}
                />
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5, width: '100%' }}>
                  <div style={{ height: 4, width: '76%', borderRadius: 2, background: lineBg }} />
                  <div style={{ height: 4, width: '52%', borderRadius: 2, background: lineBg }} />
                </div>
              )}
            </button>
          );
        })}

        {/* Frosted glass front pocket (book mode) */}
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 22,
            bottom: 0,
            borderRadius: 16,
            background: frontBg,
            backdropFilter: variant === 'glass' ? 'blur(14px)' : undefined,
            WebkitBackdropFilter: variant === 'glass' ? 'blur(14px)' : undefined,
            boxShadow: variant === 'glass'
              ? 'inset 0 1px 0 rgba(255, 255, 255, 0.65), 0 8px 20px rgba(17, 24, 39, 0.12)'
              : '0 8px 20px rgba(17, 24, 39, 0.12)',
            transformOrigin: mode === 'book' ? 'bottom center' : 'center',
            transform: open
              ? mode === 'book'
                ? 'rotateX(-34deg) translateY(6px)'
                : 'translateY(6px)'
              : 'rotateX(0deg)',
            transition: 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)',
            zIndex: 10,
            pointerEvents: 'none',
          }}
        />
      </div>

      <div style={{ textAlign: 'center' }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: textPrimary }}>{label}</div>
        <div className="tnum" style={{ fontSize: 12, color: textMuted }}>{items.length} presets</div>
      </div>
    </div>
  );
}

import React, { useEffect, useRef, useState } from 'react';

export default function MagicBento({
  items = [],
  columns = 4,
  rowHeight = 200,
  gap = 12,
  radius = 20,
  enableBorderGlow = true,
  enableSpotlight = true,
  spotlightRadius = 300,
  clickEffect = true,
  theme = 'light',
}) {
  const gridRef = useRef(null);
  const [mouse, setMouse] = useState({ x: -9999, y: -9999, inside: false });
  const [ripple, setRipple] = useState(null);

  useEffect(() => {
    if (!enableSpotlight && !enableBorderGlow) return;
    const el = gridRef.current;
    if (!el) return;

    const onMove = (e) => {
      const rect = el.getBoundingClientRect();
      setMouse({
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
        inside: true,
      });
    };
    const onLeave = () => setMouse((m) => ({ ...m, inside: false }));

    el.addEventListener('mousemove', onMove, { passive: true });
    el.addEventListener('mouseleave', onLeave);
    return () => {
      el.removeEventListener('mousemove', onMove);
      el.removeEventListener('mouseleave', onLeave);
    };
  }, [enableSpotlight, enableBorderGlow]);

  const isLight = theme === 'light';
  const cardBg = isLight ? '#ffffff' : '#18181b';
  const outerBg = isLight ? '#e4e4e7' : '#27272a';
  const textPrimary = isLight ? '#111827' : '#fafafa';
  const textMuted = isLight ? '#52525b' : '#a1a1aa';

  const handleCardClick = (e, item) => {
    if (clickEffect) {
      const rect = e.currentTarget.getBoundingClientRect();
      setRipple({
        id: item.id,
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
        key: Date.now(),
      });
    }
    if (item.onClick) item.onClick();
  };

  return (
    <div
      ref={gridRef}
      className="bento-grid"
      style={{
        '--bento-cols': columns,
        gridAutoRows: `${rowHeight}px`,
        gap: `${gap}px`,
      }}
    >
      {items.map((item) => {
        const span = item.span || 1;
        return (
          <div
            key={item.id}
            className={span > 1 ? 'bento-card bento-span-2' : 'bento-card'}
            onClick={(e) => handleCardClick(e, item)}
            style={{
              position: 'relative',
              borderRadius: radius,
              padding: 1.25,
              background: enableBorderGlow && mouse.inside
                ? `radial-gradient(${spotlightRadius}px circle at ${mouse.x}px ${mouse.y}px, rgba(24, 24, 27, 0.22), ${outerBg} 70%)`
                : outerBg,
              overflow: 'hidden',
              cursor: item.onClick ? 'pointer' : 'default',
              transition: 'transform 160ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
            onMouseDown={(e) => { if (clickEffect) e.currentTarget.style.transform = 'scale(0.99)'; }}
            onMouseUp={(e) => { e.currentTarget.style.transform = 'scale(1)'; }}
            onMouseLeave={(e) => { e.currentTarget.style.transform = 'scale(1)'; }}
          >
            <div
              style={{
                position: 'relative',
                height: '100%',
                width: '100%',
                borderRadius: Math.max(0, radius - 1.25),
                background: cardBg,
                padding: '14px 18px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                overflow: 'hidden',
              }}
            >
              {enableSpotlight && mouse.inside && (
                <div
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    inset: 0,
                    background: `radial-gradient(${spotlightRadius}px circle at ${mouse.x}px ${mouse.y}px, rgba(24, 24, 27, 0.045), transparent 70%)`,
                    pointerEvents: 'none',
                  }}
                />
              )}

              {clickEffect && ripple && ripple.id === item.id && (
                <span
                  key={ripple.key}
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    left: ripple.x,
                    top: ripple.y,
                    width: 12,
                    height: 12,
                    borderRadius: '50%',
                    background: 'rgba(24, 24, 27, 0.12)',
                    transform: 'translate(-50%, -50%) scale(1)',
                    animation: 'bentoRipple 480ms ease-out forwards',
                    pointerEvents: 'none',
                  }}
                />
              )}

              <div style={{ position: 'relative', zIndex: 1, fontSize: 14, fontWeight: 500, color: textMuted }}>
                {item.label}
              </div>

              <div style={{ position: 'relative', zIndex: 1 }}>
                {item.loading ? (
                  <div className="skeleton" style={{ height: 30, width: '50%' }} />
                ) : (
                  <div className="tnum" style={{ fontSize: 28, fontWeight: 650, lineHeight: 1.1, color: textPrimary }}>
                    {item.value}
                  </div>
                )}
                {item.detail && (
                  <div className="tnum" style={{ marginTop: 4, fontSize: 12.5, color: textMuted }}>
                    {item.detail}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

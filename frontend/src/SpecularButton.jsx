import React, { useEffect, useRef, useState } from 'react';

const SIZE_STYLES = {
  sm: { padding: '8px 14px', fontSize: 13, minHeight: 36 },
  md: { padding: '10px 18px', fontSize: 14, minHeight: 42 },
  lg: { padding: '13px 24px', fontSize: 15, minHeight: 48 },
};

export default function SpecularButton({
  children,
  size = 'lg',
  radius = 18,
  tint = '#18181b',
  tintOpacity = 1,
  textColor = '#fafafa',
  lineColor = '#ffffff',
  baseColor = '#3f3f46',
  intensity = 1,
  idleIntensity = 0.35,
  shineSize = 10,
  shineFade = 34,
  thickness = 1.2,
  glow = 1,
  followMouse = true,
  proximity = 250,
  disabled = false,
  type = 'button',
  onClick,
  className = '',
  style = {},
}) {
  const btnRef = useRef(null);
  const [pointer, setPointer] = useState({ x: 50, y: 0, active: false, strength: idleIntensity });

  useEffect(() => {
    if (!followMouse || disabled) return;

    const onMove = (e) => {
      const el = btnRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cx = Math.max(rect.left, Math.min(e.clientX, rect.right));
      const cy = Math.max(rect.top, Math.min(e.clientY, rect.bottom));
      const dist = Math.hypot(e.clientX - cx, e.clientY - cy);

      if (dist > proximity) {
        setPointer((p) => (p.active ? { ...p, active: false, strength: idleIntensity } : p));
        return;
      }

      const factor = Math.max(0, 1 - dist / proximity);
      const strength = idleIntensity + (intensity - idleIntensity) * factor;
      const x = ((e.clientX - rect.left) / rect.width) * 100;
      const y = ((e.clientY - rect.top) / rect.height) * 100;
      setPointer({ x, y, active: true, strength });
    };

    window.addEventListener('mousemove', onMove, { passive: true });
    return () => window.removeEventListener('mousemove', onMove);
  }, [followMouse, disabled, proximity, intensity, idleIntensity]);

  const sz = SIZE_STYLES[size] || SIZE_STYLES.lg;
  const spotRadius = `${shineSize * 10 + shineFade * 2}px`;

  return (
    <button
      ref={btnRef}
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={`hit ${className}`}
      style={{
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        border: 'none',
        borderRadius: radius,
        background: baseColor,
        color: textColor,
        fontFamily: 'inherit',
        fontWeight: 600,
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.5 : 1,
        overflow: 'hidden',
        isolation: 'isolate',
        transition: 'transform 140ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms ease',
        ...sz,
        ...style,
      }}
      onMouseDown={(e) => { if (!disabled) e.currentTarget.style.transform = 'scale(0.985)'; }}
      onMouseUp={(e) => { e.currentTarget.style.transform = 'scale(1)'; }}
      onMouseLeave={(e) => { e.currentTarget.style.transform = 'scale(1)'; }}
    >
      {/* Specular perimeter highlight */}
      <span
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          borderRadius: radius,
          background: `radial-gradient(${spotRadius} circle at ${pointer.x}% ${pointer.y}%, ${lineColor}, transparent ${shineFade + 30}%)`,
          opacity: pointer.strength,
          transition: pointer.active ? 'opacity 120ms ease' : 'opacity 320ms ease',
          pointerEvents: 'none',
          zIndex: 0,
        }}
      />
      {/* Inner tinted surface */}
      <span
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: thickness,
          borderRadius: Math.max(0, radius - thickness),
          background: tint,
          opacity: tintOpacity,
          pointerEvents: 'none',
          zIndex: 1,
        }}
      />
      {/* Subtle inner glow */}
      {glow > 0 && (
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: thickness,
            borderRadius: Math.max(0, radius - thickness),
            background: `radial-gradient(${spotRadius} circle at ${pointer.x}% ${pointer.y}%, rgba(255,255,255,${0.14 * glow * pointer.strength}), transparent 65%)`,
            pointerEvents: 'none',
            zIndex: 2,
          }}
        />
      )}
      <span style={{ position: 'relative', zIndex: 3, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
        {children}
      </span>
    </button>
  );
}

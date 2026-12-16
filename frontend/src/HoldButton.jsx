import React, { useEffect, useRef, useState } from 'react';
import { Archive, Ban, LogOut, Send, Trash2 } from 'lucide-react';
import { AnimatePresence, MotionConfig, animate, motion, useMotionValue, useReducedMotion, useTransform } from 'motion/react';

const VARIANT_DEFAULTS = {
  red: { icon: Trash2, label: 'Hold to delete', completeLabel: 'Deleted' },
  green: { icon: Archive, label: 'Hold to archive', completeLabel: 'Archived' },
  blue: { icon: Send, label: 'Hold to send', completeLabel: 'Sent' },
  orange: { icon: LogOut, label: 'Hold to sign out', completeLabel: 'Signed out' },
  grey: { icon: Ban, label: 'Hold to block', completeLabel: 'Blocked' },
};

const HOLD_KEYS = new Set([' ', 'Enter']);
const EASE_OUT = [0.23, 1, 0.32, 1];
const LABEL_TRANSITION = { duration: 0.2, ease: EASE_OUT };
const DRAIN_MS = 300;
const LABEL_DELAY_MS = 150;

function DrawnCheck() {
  return (
    <svg aria-hidden="true" width="16" height="16" fill="none" viewBox="0 0 16 16">
      <motion.path
        animate={{ pathLength: 1 }}
        d="M3.5 8.5 6.5 11.5 12.5 4.5"
        initial={{ pathLength: 0 }}
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
        transition={{ duration: 0.3, delay: 0.1, ease: EASE_OUT }}
      />
    </svg>
  );
}

export default function HoldButton({
  className = '',
  variant = 'red',
  holdDuration = 1200,
  holdingLabel = 'Keep holding',
  completeLabel,
  resetAfter = 1800,
  onHoldComplete,
  children,
  type = 'button',
  disabled,
  onPointerDown,
  onPointerUp,
  onPointerLeave,
  onPointerCancel,
  onKeyDown,
  onKeyUp,
  onBlur,
  ...props
}) {
  const [phase, setPhase] = useState('idle');
  const [showHoldingLabel, setShowHoldingLabel] = useState(false);
  const labelTimerRef = useRef(null);
  const phaseRef = useRef('idle');
  const progress = useMotionValue(0);
  const animationRef = useRef(null);
  const resetRef = useRef(null);
  const onHoldCompleteRef = useRef(onHoldComplete);
  const shouldReduceMotion = useReducedMotion();
  const clipPath = useTransform(progress, (p) => `inset(0 ${(1 - p) * 100}% 0 0)`);

  const defaults = VARIANT_DEFAULTS[variant] || VARIANT_DEFAULTS.red;
  const Icon = defaults.icon;

  useEffect(() => {
    onHoldCompleteRef.current = onHoldComplete;
  }, [onHoldComplete]);

  useEffect(() => () => {
    animationRef.current?.stop();
    if (labelTimerRef.current) clearTimeout(labelTimerRef.current);
    if (resetRef.current) clearTimeout(resetRef.current);
  }, []);

  const updatePhase = (next) => {
    phaseRef.current = next;
    setPhase(next);
    if (labelTimerRef.current) {
      clearTimeout(labelTimerRef.current);
      labelTimerRef.current = null;
    }
    if (next === 'holding') {
      labelTimerRef.current = setTimeout(() => setShowHoldingLabel(true), LABEL_DELAY_MS);
    } else {
      setShowHoldingLabel(false);
    }
  };

  const complete = () => {
    updatePhase('complete');
    onHoldCompleteRef.current?.();
    if (resetAfter > 0) {
      resetRef.current = setTimeout(() => {
        resetRef.current = null;
        progress.set(0);
        updatePhase('idle');
      }, resetAfter);
    }
  };

  const startHold = () => {
    if (phaseRef.current !== 'idle' || disabled) return;
    updatePhase('holding');
    animationRef.current?.stop();
    const remaining = (1 - progress.get()) * holdDuration;
    animationRef.current = animate(progress, 1, {
      duration: remaining / 1000,
      ease: 'linear',
      onComplete: () => {
        if (phaseRef.current === 'holding') complete();
      },
    });
  };

  const endHold = () => {
    if (phaseRef.current !== 'holding') return;
    updatePhase('idle');
    animationRef.current?.stop();
    animationRef.current = animate(progress, 0, {
      duration: shouldReduceMotion ? 0 : (progress.get() * DRAIN_MS) / 1000,
      ease: EASE_OUT,
    });
  };

  const handlePointerDown = (e) => {
    onPointerDown?.(e);
    if (e.button !== 0) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    startHold();
  };

  const handleKeyDown = (e) => {
    onKeyDown?.(e);
    if (HOLD_KEYS.has(e.key)) {
      e.preventDefault();
      if (!e.repeat) startHold();
    }
  };

  const handleKeyUp = (e) => {
    onKeyUp?.(e);
    if (HOLD_KEYS.has(e.key)) endHold();
  };

  let label = children ?? defaults.label;
  if (phase === 'holding' && showHoldingLabel) label = holdingLabel;
  else if (phase === 'complete') label = completeLabel ?? defaults.completeLabel;

  const labelKey = phase === 'holding' && !showHoldingLabel ? 'idle' : phase;

  return (
    <MotionConfig reducedMotion="user">
      <button
        {...props}
        type={type}
        disabled={disabled}
        aria-disabled={phase === 'complete' || undefined}
        data-complete={phase === 'complete' ? 'true' : undefined}
        data-holding={phase === 'holding' ? 'true' : undefined}
        className={`hold-btn hold-${variant} ${className}`}
        onBlur={(e) => { onBlur?.(e); endHold(); }}
        onKeyDown={handleKeyDown}
        onKeyUp={handleKeyUp}
        onPointerCancel={(e) => { onPointerCancel?.(e); endHold(); }}
        onPointerDown={handlePointerDown}
        onPointerLeave={(e) => { onPointerLeave?.(e); endHold(); }}
        onPointerUp={(e) => { onPointerUp?.(e); endHold(); }}
      >
        <motion.span
          aria-hidden="true"
          className="hold-fill"
          style={{ clipPath }}
        />
        <span className="hold-label-wrap">
          <AnimatePresence initial={false} mode="popLayout">
            <motion.span
              key={labelKey}
              className="hold-label"
              initial={{ opacity: 0, y: 10, filter: 'blur(2px)' }}
              animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
              exit={{ opacity: 0, y: -10, filter: 'blur(2px)' }}
              transition={LABEL_TRANSITION}
            >
              {labelKey === 'complete' ? <DrawnCheck /> : <Icon aria-hidden="true" size={16} strokeWidth={1.75} />}
              <span>{label}</span>
            </motion.span>
          </AnimatePresence>
        </span>
      </button>
    </MotionConfig>
  );
}

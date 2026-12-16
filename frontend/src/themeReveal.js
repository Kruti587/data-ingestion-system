import { flushSync } from 'react-dom';

const EASE_REVEAL = 'cubic-bezier(0.4, 0, 0.2, 1)';
const REVEAL_ATTR = 'data-theme-reveal';
const REVEAL_STYLE_ID = 'kokonut-theme-reveal';
const REVEAL_CSS = `html[${REVEAL_ATTR}]::view-transition-old(root),html[${REVEAL_ATTR}]::view-transition-new(root){animation:none;mix-blend-mode:normal}`;

let revealRunning = false;

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function ensureRevealStyle() {
  if (document.getElementById(REVEAL_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = REVEAL_STYLE_ID;
  style.textContent = REVEAL_CSS;
  document.head.appendChild(style);
}

export function applyThemeToggle(originEl, currentTheme, onThemeChange) {
  const next = currentTheme === 'dark' ? 'light' : 'dark';
  const root = document.documentElement;

  const apply = () => {
    root.classList.toggle('dark', next === 'dark');
    root.style.colorScheme = next;
    localStorage.setItem('dis-theme', next);
    onThemeChange?.(next);
  };

  if (typeof document.startViewTransition !== 'function' || prefersReducedMotion() || revealRunning || !originEl) {
    apply();
    return;
  }

  const rect = originEl.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));

  ensureRevealStyle();
  root.setAttribute(REVEAL_ATTR, '');
  revealRunning = true;

  let transition;
  try {
    transition = document.startViewTransition(() => flushSync(apply));
  } catch {
    root.removeAttribute(REVEAL_ATTR);
    revealRunning = false;
    apply();
    return;
  }

  transition.ready
    .then(() => {
      root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 500, easing: EASE_REVEAL, pseudoElement: '::view-transition-new(root)' }
      );
    })
    .catch(() => {});

  transition.finished
    .catch(() => {})
    .finally(() => {
      root.removeAttribute(REVEAL_ATTR);
      revealRunning = false;
    });
}

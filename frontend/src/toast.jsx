import React, { useEffect, useState } from 'react';

let nextId = 1;
let items = [];
const listeners = new Set();

function emit() {
  const snapshot = [...items];
  listeners.forEach((fn) => fn(snapshot));
}

export const toast = {
  add({ title, description, actionProps, duration = 0 }) {
    const id = nextId++;
    const entry = { id, title, description, actionProps };
    items = [...items, entry];
    emit();
    if (duration > 0) {
      setTimeout(() => toast.close(id), duration);
    }
    return id;
  },
  update(id, patch) {
    items = items.map((t) => (t.id === id ? { ...t, ...patch } : t));
    emit();
  },
  close(id) {
    items = items.filter((t) => t.id !== id);
    emit();
  },
};

export function ToastViewport() {
  const [list, setList] = useState(items);

  useEffect(() => {
    listeners.add(setList);
    return () => listeners.delete(setList);
  }, []);

  if (list.length === 0) return null;

  return (
    <div className="toast-stack" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className="toast-card">
          <div className="toast-body">
            {t.title && <div className="toast-title">{t.title}</div>}
            {t.description && <div className="toast-desc tnum">{t.description}</div>}
          </div>
          <div className="toast-actions">
            {t.actionProps && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={t.actionProps.onClick}
              >
                {t.actionProps.children}
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => toast.close(t.id)}
              aria-label="Close notification"
            >
              Dismiss
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

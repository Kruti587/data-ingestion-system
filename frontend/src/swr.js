import { useCallback, useEffect, useState } from 'react';

const cache = new Map();

export async function apiFetch(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (options.method && options.method !== 'GET' && !headers.has('Idempotency-Key')) {
    const key = typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    headers.set('Idempotency-Key', key);
  }
  const res = await fetch(path, { ...options, headers });
  let body = null;
  try { body = await res.json(); } catch { /* non-JSON response */ }
  if (res.status === 401 && !path.startsWith('/api/auth/')) {
    window.dispatchEvent(new Event('auth:expired'));
  }
  if (!res.ok) throw new Error((body && body.error) || `Request failed (${res.status})`);
  return body;
}

export function prefetch(path) {
  if (!path) return;
  apiFetch(path).then((data) => cache.set(path, data)).catch(() => {});
}

export function useSWR(path, pollMs = 0) {
  const [data, setData] = useState(() => (path ? cache.get(path) ?? null : null));
  const [loading, setLoading] = useState(() => (path ? !cache.has(path) : false));
  const [error, setError] = useState('');

  const revalidate = useCallback(async () => {
    if (!path) return;
    try {
      const fresh = await apiFetch(path);
      cache.set(path, fresh);
      setData(fresh);
      setError('');
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    if (!path) return;
    if (cache.has(path)) setData(cache.get(path));
    else setLoading(true);
    revalidate();
    if (pollMs <= 0) return;
    const id = setInterval(revalidate, pollMs);
    return () => clearInterval(id);
  }, [path, pollMs, revalidate]);

  return { data, setData, loading, error, revalidate };
}

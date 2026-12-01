// Each model gets its own slots; two different models can work simultaneously.
export function createModelQueue(limit = 2) {
  const pools = new Map();
  return async function acquire(key, signal) {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    let pool = pools.get(key);
    if (!pool) { pool = { running: 0, pending: [] }; pools.set(key, pool); }
    if (pool.running >= limit) await new Promise((resolve, reject) => {
      const next = () => { signal.removeEventListener('abort', abort); pool.running++; resolve(); };
      const abort = () => {
        const index = pool.pending.indexOf(next);
        if (index >= 0) pool.pending.splice(index, 1);
        reject(new DOMException('Aborted', 'AbortError'));
      };
      pool.pending.push(next); signal.addEventListener('abort', abort, { once: true });
    });
    else pool.running++;
    let released = false;
    const release = () => {
      if (released) return;
      released = true; pool.running--; pool.pending.shift()?.();
      if (!pool.running && !pool.pending.length) pools.delete(key);
    };
    if (signal.aborted) { release(); throw new DOMException('Aborted', 'AbortError'); }
    return release;
  };
}

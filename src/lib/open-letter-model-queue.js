// Each model gets its own slots; two different models can work simultaneously.
export function createModelQueue(limit = 2, capacity = Infinity) {
  const pools = new Map();
  return async function acquire(key, signal, weight = 1) {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    let pool = pools.get(key);
    if (!pool) { pool = { running: 0, used: 0, pending: [], limit: typeof limit === 'function' ? limit(key) : limit, capacity: typeof capacity === 'function' ? capacity(key) : capacity }; pools.set(key, pool); }
    weight = Math.min(weight, pool.capacity);
    const drain = () => {
      while (pool.pending.length && pool.running < pool.limit && pool.used + pool.pending[0].weight <= pool.capacity) pool.pending.shift()();
    };
    if (pool.running >= pool.limit || pool.used + weight > pool.capacity || pool.pending.length) await new Promise((resolve, reject) => {
      const next = () => { signal.removeEventListener('abort', abort); pool.running++; pool.used += weight; resolve(); };
      next.weight = weight;
      const abort = () => {
        const index = pool.pending.indexOf(next);
        if (index >= 0) pool.pending.splice(index, 1);
        drain();
        reject(new DOMException('Aborted', 'AbortError'));
      };
      pool.pending.push(next); signal.addEventListener('abort', abort, { once: true });
    });
    else { pool.running++; pool.used += weight; }
    let released = false;
    const release = () => {
      if (released) return;
      released = true; pool.running--; pool.used -= weight; drain();
      if (!pool.running && !pool.pending.length) pools.delete(key);
    };
    if (signal.aborted) { release(); throw new DOMException('Aborted', 'AbortError'); }
    return release;
  };
}

export function planCompletion(messages, maxTokens, context = 8192) {
  const promptTokens = 64 + messages.reduce((total, message) => total + Array.from(message.content).reduce((count, character) => count + (character.codePointAt(0) > 127 ? 1.5 : 1 / 3), 12), 0);
  const outputRoom = Math.floor(context - promptTokens - 256);
  if (outputRoom < 64) throw new Error('This passage exceeds the local model’s context window. Split it into shorter sentences or choose a model with a larger context.');
  const capacity = Math.floor(context * .75);
  return { outputRoom, capacity, weight: Math.min(capacity, Math.ceil(promptTokens + Math.min(maxTokens * 2, outputRoom))) };
}

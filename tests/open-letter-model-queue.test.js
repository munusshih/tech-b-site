import test from 'node:test';
import assert from 'node:assert/strict';
import { createModelQueue } from '../src/lib/open-letter-model-queue.js';

test('a busy translation model does not block the definition model', async () => {
  const acquire = createModelQueue(2), signal = new AbortController().signal;
  const first = await acquire('translation', signal), second = await acquire('translation', signal);
  let started = false;
  const waiting = acquire('translation', signal).then(release => { started = true; return release; });
  const definition = await acquire('definition', signal);
  assert.equal(started, false);
  first(); const third = await waiting; assert.equal(started, true);
  second(); third(); definition();
});

test('cancelled passage requests leave no queued work or occupied slots', async () => {
  const acquire = createModelQueue(1), signal = new AbortController().signal;
  const first = await acquire('same-model', signal);
  const controller = new AbortController();
  const waiting = acquire('same-model', controller.signal);
  controller.abort(); await assert.rejects(waiting, { name: 'AbortError' });
  first(); first(); // Releasing twice cannot create extra capacity.
  const next = await acquire('same-model', signal); next();
  await assert.rejects(acquire('same-model', controller.signal), { name: 'AbortError' });
});

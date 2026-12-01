import test from 'node:test';
import assert from 'node:assert/strict';
import { createModelQueue, planCompletion } from '../src/lib/open-letter-model-queue.js';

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

test('all five translations can start together while a different model stays bounded', async () => {
  const acquire = createModelQueue(key => key === 'translation' ? 5 : 2);
  const signal = new AbortController().signal;
  const translations = await Promise.all(Array.from({ length: 5 }, () => acquire('translation', signal)));
  let extraStarted = false;
  const extra = acquire('translation', signal).then(release => { extraStarted = true; return release; });
  const definitions = await Promise.all([acquire('definition', signal), acquire('definition', signal)]);
  assert.equal(extraStarted, false);
  translations[0](); const releaseExtra = await extra;
  assert.equal(extraStarted, true);
  translations.forEach(release => release()); definitions.forEach(release => release()); releaseExtra();
});

test('long requests wait for context budget even when request slots are free', async () => {
  const acquire = createModelQueue(5, 100), signal = new AbortController().signal;
  const first = await acquire('model', signal, 70);
  let started = false;
  const waiting = acquire('model', signal, 60).then(release => { started = true; return release; });
  await Promise.resolve(); assert.equal(started, false);
  first(); const second = await waiting; assert.equal(started, true); second();
});

test('context planning reserves retry space and rejects an oversized prompt', () => {
  const short = planCompletion([{content:'Translate a short sentence.'}], 400, 8192);
  const long = planCompletion([{content:'word '.repeat(600)}], 1600, 8192);
  assert(short.weight < long.weight);
  assert(short.weight * 5 < short.capacity);
  assert(long.weight * 5 > long.capacity);
  assert(long.outputRoom < 8192);
  assert.throws(() => planCompletion([{content:'word '.repeat(1000)}], 400, 1024), /context window/);
});

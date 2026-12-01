import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createLetterScore, selectDefinitionWord } from '../src/lib/open-letter-score.js';

test('performance cues preserve the full authored letter and token spacing', () => {
  const text = readFileSync(new URL('../src/content/letters/open-letter.md', import.meta.url), 'utf8').replace(/^---\n[\s\S]*?\n---\n/, '').trim();
  const score = createLetterScore(text);
  assert.equal(score.map(cue => cue.text).join(' '), text.replace(/\*\*([^*]+)\*\*|\*([^*]+)\*/g, (_, strong, italic) => strong || italic).replace(/\s+/g, ' ').trim());
  for (const cue of score) assert.equal(cue.words.map(word => word.before + word.text).join(''), cue.text);
  assert.equal(score[0].text, 'Hi everyone,');
  assert.equal(score.at(-1).text, 'Munus');
  assert(score.some(cue => cue.words.some(word => word.emphasis === 'strong')));
  assert(score.some(cue => cue.words.some(word => word.emphasis === 'italic')));
  assert(score.every(cue => !('translation' in cue)));
});

test('punctuation stays attached and RiTa supplies verb tags', () => {
  const [cue] = createLetterScore('We learn, make, and share.');
  assert(cue.words.some(word => word.kind === 'verb'));
  assert(!cue.words.some(word => /^[,.;!?]$/.test(word.text)));
});

 test('RiTa returns named classes and raw tags for annotation', () => {
  const [cue] = createLetterScore('The curious students carefully make things.');
  assert(cue.words.some(word => word.kind === 'adjective'));
  assert(cue.words.some(word => word.kind === 'adverb'));
  assert(cue.words.some(word => word.kind === 'noun'));
  assert(cue.words.every(word => typeof word.tag === 'string' && word.tag.length > 0));
});

test('definition selection prefers a meaningful noun and skips the greeting', () => {
  assert.equal(selectDefinitionWord(createLetterScore('Hi everyone,')[0]), null);
  assert.equal(selectDefinitionWord(createLetterScore('I studied artificial intelligence.')[0]).toLowerCase(), 'artificial intelligence');
});

test('multiple definition candidates are distinct and bounded', async () => {
  const { selectDefinitionWords } = await import('../src/lib/open-letter-keywords.js');
  const cue = createLetterScore('Intelligence and intelligence shape creative research.')[0];
  const words = selectDefinitionWords(cue, 3);
  assert(words.length <= 3);
  assert.equal(new Set(words.map(word => word.toLowerCase())).size, words.length);
});

test('long sentences remain intact instead of splitting at a word limit', () => {
  const sentence = 'When we began exploring these technologies together, we wanted to understand how they worked and imagine the many different relationships we could build with them.';
  const score = createLetterScore(sentence);
  assert.equal(score.length, 1);
  assert.equal(score[0].text, sentence);
});

test('image planning alternates quiet passages with one or two images', async () => {
  const { imageBudget } = await import('../src/lib/open-letter-images.js');
  const options = Array.from({ length: 30 }, (_, i) => imageBudget(`A passage about research number ${i}.`));
  assert.equal(imageBudget('Hi everyone,'), 0);
  assert.deepEqual([...new Set(options)].sort(), [0, 1, 2]);
});

 test('image relevance rejects abstract or unrelated illustrations', async () => {
  const { isImageTopic, imageRelevance, invertPassage } = await import('../src/lib/open-letter-images.js');
  assert.equal(isImageTopic('knowledge', createLetterScore('Knowledge matters.')[0]), false);
  assert.equal(imageRelevance('A sculpture representing knowledge', 'Nvidia', 'Nvidia GPUs'), 0);
  assert(imageRelevance('Nvidia graphics processing card', 'Nvidia', 'Nvidia GPUs') > 0);
  const states = Array.from({length: 7}, (_,i) => invertPassage('A sentence.',i+1));
  assert(states.includes(true) && states.includes(false));
});

test('technical phrases are grouped and selected as complete concepts', async () => {
  const { selectDefinitionWords } = await import('../src/lib/open-letter-keywords.js');
  const [cue] = createLetterScore('Artificial Intelligence and machine learning changed our research lab.');
  const terms = selectDefinitionWords(cue);
  assert(terms.includes('Artificial Intelligence'));
  assert(terms.includes('machine learning'));
  assert(!terms.includes('Artificial') && !terms.includes('Intelligence'));
  assert.equal(cue.words.map(word=>word.before+word.text).join(''),cue.text);
});
test('noun compounds stay together without crossing punctuation', () => {
  const [cue] = createLetterScore('Computer systems, algorithms, and data.');
  assert(cue.words.some(word=>word.phrase && word.text === 'Computer systems,'));
  assert(!cue.words.some(word=>word.text.includes('systems, algorithms')));
});

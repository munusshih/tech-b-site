import { normalizeTerm } from './open-letter-phrases.js';
export function selectDefinitionWord(cue) {
  const common = new Set(['everyone', 'something', 'anything', 'things', 'thing', 'myself', 'yourself', 'semester']);
  const candidates = cue.words.map(word => ({ ...word, clean: normalizeTerm(word.text) }))
    .filter(word => word.clean.length >= 5 && !common.has(word.clean.toLowerCase()) && ['noun', 'verb', 'adjective'].includes(word.kind));
  candidates.sort((a, b) => ((b.phrase ? 20 : 0) + (b.kind === 'noun' ? 5 : 0) + b.clean.length) - ((a.phrase ? 20 : 0) + (a.kind === 'noun' ? 5 : 0) + a.clean.length));
  return candidates[0]?.clean || null;
}

export function selectDefinitionWords(cue, limit = 3) {
  const result = [];
  const remaining = { ...cue, words: [...cue.words] };
  while (result.length < limit) {
    const word = selectDefinitionWord(remaining);
    if (!word) break;
    result.push(word);
    remaining.words = remaining.words.filter(item => normalizeTerm(item.text).toLowerCase() !== word.toLowerCase());
  }
  return result;
}

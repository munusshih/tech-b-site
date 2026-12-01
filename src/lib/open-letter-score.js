import { RiTa } from 'rita';
import { groupConcepts } from './open-letter-phrases.js';

const partOfSpeech = tag => /^nn/.test(tag) ? 'noun' : /^vb/.test(tag) ? 'verb' : /^jj/.test(tag) ? 'adjective' : /^rb/.test(tag) ? 'adverb' : /^(prp|wp)/.test(tag) ? 'pronoun' : /^(dt|wdt|pdt)$/.test(tag) ? 'determiner' : tag === 'in' ? 'preposition' : tag === 'cc' ? 'conjunction' : tag === 'cd' ? 'number' : tag === 'uh' ? 'interjection' : 'other';

export function createLetterScore(text) {
  const emphasis = [...text.matchAll(/\*\*([^*]+)\*\*|\*([^*]+)\*/g)].map(match => ({ text: match[1] || match[2], strong: Boolean(match[1]) }));
  const plain = text.replace(/\*\*([^*]+)\*\*|\*([^*]+)\*/g, (_, strong, italic) => strong || italic);
  const sentences = plain.trim().split(/\n\s*\n/).flatMap(paragraph =>
    [...new Intl.Segmenter('en', { granularity: 'sentence' }).segment(paragraph.replace(/\s+/g, ' '))].map(item => item.segment.trim())
  );
  const lines = sentences;
  let lineOffset = 0;
  const normalized = plain.replace(/\s+/g, ' ');
  const ranges = emphasis.map(part => ({ start: normalized.indexOf(part.text), end: normalized.indexOf(part.text) + part.text.length, strong: part.strong }));
  return lines.map((line) => {
    const offset = normalized.indexOf(line, lineOffset);
    lineOffset = offset + line.length;
    const tokens = RiTa.tokenize(line);
    const tags = RiTa.pos(line);
    let cursor = 0;
    const words = tokens.map((token, i) => {
      const at = line.indexOf(token, cursor);
      const before = line.slice(cursor, at);
      cursor = at + token.length;
      const emphasis = ranges.find(range => offset + at >= range.start && offset + at < range.end);
      return { text: token, before, kind: partOfSpeech(tags[i]), tag: tags[i], emphasis: emphasis ? emphasis.strong ? 'strong' : 'italic' : '' };
    });
    // Preserve the authored sentence even if a tokenizer normalizes a token.
    const faithful = words.map(word => word.before + word.text).join('') === line;
    const grouped = [];
    for (const word of words) {
      if (!word.before && /^[,.;:!?)]$/.test(word.text) && grouped.length) grouped[grouped.length - 1].text += word.text;
      else grouped.push({ ...word });
    }
    return { text: line, words: faithful ? groupConcepts(grouped) : [{ text: line, before: '', kind: 'other', tag: 'unknown' }] };
  });
}

export { selectDefinitionWord } from './open-letter-keywords.js';

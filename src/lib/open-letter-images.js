import { normalizeTerm } from './open-letter-phrases.js';
export function passageHash(text) {
  return Array.from(text).reduce((value, character) => (Math.imul(value, 31) + character.charCodeAt(0)) >>> 0, 0);
}
export function passageTreatment(text) {
  if (text.length < 30) return { images: 0, shapes: 0 };
  // Alternate quiet, image-led, ASCII-led, and occasional mixed passages.
  const treatments = [
    { images: 0, shapes: 0 }, { images: 1, shapes: 0 },
    { images: 0, shapes: 1 }, { images: 0, shapes: 2 },
    { images: 1, shapes: 1 }, { images: 2, shapes: 0 },
    { images: 0, shapes: 1 },
  ];
  return treatments[passageHash(text) % treatments.length];
}
export function imageBudget(text) { return passageTreatment(text).images; }

const abstractTopics = new Set(['intelligence', 'artificial', 'knowledge', 'research', 'relationship', 'relationships', 'question', 'questions', 'technology', 'technologies', 'system', 'systems', 'model', 'models', 'learning', 'making', 'possibilities', 'things', 'semester', 'meaning', 'future']);
export function isImageTopic(word, cue) {
  const clean = word.toLowerCase();
  return !abstractTopics.has(clean) && cue.words.some(item => item.kind === 'noun' && normalizeTerm(item.text).toLowerCase() === clean);
}
export function imageRelevance(description, topic, sentence) {
  const clean = description.toLowerCase().replace(/[_-]/g, ' ');
  const stem = topic.toLowerCase().replace(/s$/, '');
  if (!clean.includes(stem)) return 0;
  const terms = [...new Set(sentence.toLowerCase().match(/[a-z]{4,}/g) || [])];
  return 3 + terms.filter(term => clean.includes(term.replace(/s$/, ''))).length;
}
export function invertPassage(text, appearance = 1) {
  return (passageHash(text) + appearance - 1) % 7 >= 5;
}

export function isImportantPassage(cue) {
  return cue.words.some(word => word.emphasis === 'strong') ||
    (/\?$/.test(cue.text) && /\b(intelligence|intelligent|designers|technologies|systems|power|alternatives)\b/i.test(cue.text));
}

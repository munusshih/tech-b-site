// Match concepts inside compound phrases as well as standalone words.
export const keywordMotifs = [
  { name: 'technology', pattern: /\btechnolog(?:y|ies)\b/i, shape: 'grid' },
  { name: 'questions', pattern: /\bquestion(?:s|ing)?\b/i, shape: 'ripple' },
  { name: 'AI', pattern: /\bAI\b|\bartificial intelligence\b/i, shape: 'orbit' },
  { name: 'making', pattern: /\bmak(?:e|es|ing)\b/i, shape: 'loop' },
  { name: 'design', pattern: /\bdesign(?:er|ers)?\b/i, shape: 'frame' },
];

export function motifFor(text) {
  return keywordMotifs.find(motif => motif.pattern.test(text));
}

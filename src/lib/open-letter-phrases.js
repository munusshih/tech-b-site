export function normalizeTerm(text) {
  return text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').replace(/\s+/g, ' ').trim();
}
const terms = [
  'artificial intelligence', 'machine learning', 'language models', 'language model',
  'large language models', 'large language model', 'local language models', 'local language model',
  'neural networks', 'neural network', 'training data', 'research through making',
  'computer vision', 'generative AI', 'AI research', 'AI designer', 'AI and art',
  'open source', 'open-source software', 'data science', 'research lab', 'NVIDIA GPUs',
].map(term => term.toLowerCase().split(' ')).sort((a,b) => b.length-a.length);

export function groupConcepts(words) {
  const result = [];
  for (let i = 0; i < words.length;) {
    const connected = end => words.slice(i, end).every((word, n) => n === 0 || (/^\s+$/.test(word.before) && !/[.,;:!?)]$/.test(words[i+n-1].text)));
    const match = terms.find(term => i+term.length <= words.length && connected(i+term.length) && term.every((part,n) => normalizeTerm(words[i+n].text).toLowerCase() === part));
    let length = match?.length || 1;
    // RiTa's consecutive nouns also identify compounds and names not in the term list.
    if (!match && words[i].kind === 'noun' && !/^(hi|hello|hey|everyone|something|anything)$/i.test(normalizeTerm(words[i].text))) {
      while (length < 4 && words[i+length]?.kind === 'noun' && connected(i+length+1) && words[i+length].emphasis === words[i].emphasis) length++;
    }
    if (length === 1) { result.push(words[i]); i++; continue; }
    const parts = words.slice(i,i+length);
    result.push({ ...parts[0], text: parts.map((part,n) => (n ? part.before : '')+part.text).join(''), kind: 'noun', tag: 'NP', phrase: true, parts });
    i += length;
  }
  return result;
}

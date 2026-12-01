import { retrieveArchiveImages } from '../lib/open-letter-archives';
import type { WikiImage } from '../lib/open-letter-wikipedia';
import { motifFor } from '../lib/open-letter-motifs.js';
import { normalizeTerm } from '../lib/open-letter-phrases.js';
import { gsap } from 'gsap';
import { defineWord, translateLine, translationLanguages, modelDiagnostics, connectLocalModel, chooseLocalModels, discoverLocalServers } from '../lib/open-letter-model';
import { imageBudget, passageTreatment, passageHash, isImageTopic, isImportantPassage } from '../lib/open-letter-images.js';
import { retrieveContext, retrieveImages } from '../lib/open-letter-wikipedia';
import { selectDefinitionWord, selectDefinitionWords } from '../lib/open-letter-keywords.js';
type Cue = { text: string; words: { text: string; before: string; kind: string; tag: string; emphasis?: string }[] };
type PassageStats = { appearances: number; translations: number; languages: Record<string, number> };
let aiEnabled = false;
const connectionDialog = document.querySelector<HTMLDialogElement>('#ai-connection')!;
async function chooseConnection(): Promise<void> {
  const form = document.querySelector<HTMLFormElement>('#ai-connection-form')!;
  const endpoint = document.querySelector<HTMLInputElement>('#ai-endpoint')!;
  const connect = document.querySelector<HTMLButtonElement>('#ai-connect')!;
  const skip = document.querySelector<HTMLButtonElement>('#ai-skip')!;
  const search = document.querySelector<HTMLButtonElement>('#ai-search')!;
  const models = document.querySelector<HTMLSelectElement>('#ai-model')!;
  const definitions = document.querySelector<HTMLSelectElement>('#ai-definition-model')!;
  const status = document.querySelector<HTMLElement>('#ai-connection-status')!;
  connectionDialog.showModal();
  return new Promise(resolve => {
    let finished = false, ready = false, searching = false, revision = 0;
    const finish = (enabled: boolean) => {
      finished = true; aiEnabled = enabled;
      connectionDialog.close(); resolve();
    };
    const reset = () => {
      revision++; ready = false; models.disabled = true; definitions.disabled = true;
      connect.textContent = 'Connect local AI';
    };
    async function loadModels(address: string) {
      const current = revision;
      const result = await connectLocalModel(address);
      if (finished || current !== revision) return;
      for (const select of [models, definitions]) {
        select.replaceChildren(...result.models.map(model => {
          const option = document.createElement('option'); option.value = model.id;
          option.textContent = model.id.split('/').at(-1)!.replace('-GGUF', '') + (model.status?.value === 'loaded' ? ' — loaded' : ' — available');
          return option;
        }));
        select.disabled = false; select.value = select === definitions ? result.definition : result.suggested;
      }
      ready = true; connect.textContent = 'Begin with local AI';
      status.textContent = '';
    }
    async function scan() {
      if (searching || finished) return;
      searching = true; search.disabled = true; connect.disabled = true;
      status.textContent = 'Looking for a local AI server…';
      try {
        const current = revision;
        const found = await discoverLocalServers();
        if (finished || current !== revision) return;
        document.querySelector('#ai-servers')!.replaceChildren(...found.map(address => {
          const option = document.createElement('option'); option.value = address; return option;
        }));
        if (found.length) {
          const address = found.includes(endpoint.value) ? endpoint.value : found[0];
          endpoint.value = address; await loadModels(address);
        } else {
          reset(); status.textContent = 'No local server found. Check connection settings, or continue without AI.';
        }
      } catch (error) { if (!finished) status.textContent = `Could not connect: ${error instanceof Error ? error.message : error}`; }
      finally { searching = false; search.disabled = false; connect.disabled = false; }
    }
    endpoint.addEventListener('input', () => { reset(); status.textContent = ''; });
    search.addEventListener('click', () => { reset(); void scan(); });
    skip.addEventListener('click', () => finish(false), { once: true });
    connectionDialog.addEventListener('cancel', event => { event.preventDefault(); finish(false); });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (connect.disabled || finished) return;
      if (ready) { chooseLocalModels(models.value, definitions.value); finish(true); return; }
      connect.disabled = true; status.textContent = 'Connecting…';
      try { await loadModels(endpoint.value); }
      catch (error) {
        if (!finished) status.textContent = `Could not connect: ${error instanceof Error ? error.message : error}. Check that the server is running and allows ${location.origin}, or continue without AI.`;
      } finally { connect.disabled = false; }
    });
    void scan();
  });
}
const statsKey = 'open-letter-performance-counts-v1';
const wordStatsKey = 'open-letter-word-counts-v1';
let wordCounts: Record<string, number> = {};
// A refresh starts a new performance, even though sessionStorage normally survives it.
try { sessionStorage.removeItem(wordStatsKey); sessionStorage.removeItem(statsKey); } catch { /* In-memory counts still work. */ }
let stats: Record<string, PassageStats> = {};
function saveStats() { try { sessionStorage.setItem(statsKey, JSON.stringify(stats)); } catch { /* Counts remain available in this session. */ } }
const modelFailures = new Map<string, string>();
const debugPanel = document.createElement('details');
debugPanel.className = 'model-debug'; debugPanel.hidden = true;
const debugSummary = document.createElement('summary');
debugSummary.textContent = 'Local model unavailable — details';
const debugHelp = document.createElement('p');
debugHelp.textContent = `Keep Llama App running. For this website, allow ${location.origin} in the server's allowed origins (--cors-origins). Also check your browser's local-network permission. Timeouts or incomplete translations can be retried by revisiting the passage.`;
const debugOutput = document.createElement('pre');
debugPanel.append(debugSummary, debugHelp, debugOutput); document.body.append(debugPanel);
function reportModelFailure(task: string, error: unknown) {
  const diagnostic = modelDiagnostics(error);
  modelFailures.set(task, diagnostic);
  debugOutput.textContent = [...modelFailures].map(([task, detail]) => `${task}\n${detail}`).join('\n\n');
  debugPanel.hidden = false;
  console.warn(`[Open letter] ${task}\n${diagnostic}`);
}
function clearModelFailure(task: string) {
  modelFailures.delete(task);
  debugPanel.hidden = modelFailures.size === 0;
  debugOutput.textContent = [...modelFailures].map(([task, detail]) => `${task}\n${detail}`).join('\n\n');
}
type Passage = { element: HTMLDivElement; animation?: gsap.core.Timeline };
const score: Cue[] = JSON.parse(document.querySelector('#letter-score')!.textContent!);
const stage = document.querySelector<HTMLElement>('#stage')!;
const spoken = document.querySelector<HTMLElement>('#spoken')!;
type ArchivedImage = { source: string; title: string; page: string; credit: string; passage: string };
const archiveKey = 'open-letter-image-archive-v1';
const archiveView = document.querySelector<HTMLElement>('#image-archive')!;
const progress = document.querySelector<HTMLElement>('#passage-progress')!;
const progressArc = document.querySelector<SVGPathElement>('#progress-arc')!;
const progressNumber = document.querySelector<HTMLElement>('#progress-number')!;
let archivedImages: ArchivedImage[] = [];
// A refresh starts a fresh image archive for this performance.
try { sessionStorage.removeItem(archiveKey); } catch { /* Keep the archive in memory. */ }
function renderArchive() {
  archiveView.replaceChildren();
  for (const item of archivedImages) {
    const link = document.createElement('a'); link.href = item.page; link.target = '_blank'; link.rel = 'noopener noreferrer';
    link.setAttribute('aria-label', `${item.title}. ${item.credit}`);
    const image = document.createElement('img'); image.src = item.source; image.alt = item.title; image.loading = 'lazy';
    link.append(image); archiveView.append(link);
  }
}
function archiveImage(item: Omit<ArchivedImage, 'passage'>, passage: string) {
  if (archivedImages.some(existing => existing.page === item.page)) return;
  archivedImages.push({ ...item, passage });
  try { sessionStorage.setItem(archiveKey, JSON.stringify(archivedImages)); } catch { /* Keep the complete archive in memory for this session. */ }
  renderArchive();
  archiveView.scrollLeft = archiveView.scrollWidth;
}
renderArchive();
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let active = -1;
let generation = 0;
let passages: Passage[] = [];
let current: Passage | undefined;
let translation: AbortController | undefined;
let definitionRequest: AbortController | undefined;
let definitionElement: HTMLElement | undefined;
let selectedWord: string | null = null;
const posNames: Record<string, string> = { noun: '(n.)', verb: '(v.)', adjective: '(adj.)', adverb: '(adv.)', pronoun: '(pron.)', determiner: '(det.)', preposition: '(prep.)', conjunction: '(conj.)', number: '(num.)', interjection: '(int.)', other: '(—)' };
let translationField: HTMLDivElement | undefined;
const corpusCounts = new Map<string, number>();
for (const cue of score) for (const word of cue.words) {
  const key = word.text.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');
  corpusCounts.set(key, (corpusCounts.get(key) || 0) + 1);
}

function remove(passage: Passage) {
  passage.animation?.kill();
  passage.element.remove();
}
function release() {
  passages.forEach(remove);
  passages = [];
  current = undefined;
}
function fitPassage(element: HTMLElement) {
  element.classList.add('is-fitting');
  let low = 18, high = Math.min(innerWidth * .32, 460);
  for (let i = 0; i < 14; i++) {
    const mid = (low + high) / 2;
    element.style.fontSize = `${mid}px`;
    if (element.scrollHeight <= innerHeight * .76 && element.scrollWidth <= element.clientWidth + 1) low = mid;
    else high = mid;
  }
  element.style.fontSize = `${low}px`;
  element.classList.remove('is-fitting');
}
let shapeVariation = Math.floor(Math.random() * 6);
function addGenerativeShapes(element: HTMLElement, timeline: gsap.core.Timeline, cue: Cue) {
  // Adapt the homepage's ant-trail vocabulary: wandering paths, hollow nodes,
  // and small square agents. Each keyword grows a new local colony.
  const treatment = passageTreatment(cue.text);
  if (!treatment.shapes) return;
  const ns = 'http://www.w3.org/2000/svg';
  const overlay = document.createElementNS(ns, 'svg');
  overlay.classList.add('keyword-motifs'); overlay.setAttribute('aria-hidden', 'true');
  const bounds = element.getBoundingClientRect();
  overlay.setAttribute('viewBox', `0 0 ${bounds.width} ${bounds.height}`);
  element.append(overlay);
  let characters = 0, drawn = 0;
  element.querySelectorAll<HTMLElement>('.word').forEach((word, index) => {
    const text = cue.words[index].text;
    const start = (characters + Array.from(text).length * .55) * .025;
    characters += Array.from(text).length;
    const motif = motifFor(text);
    if (!motif || drawn++ >= treatment.shapes) return;
    const rect = word.getBoundingClientRect();
    const anchor = document.createElementNS(ns, 'g');
    const placement = (passageHash(cue.text) + index) % 3;
    const anchorX = placement === 0 ? rect.left - bounds.left + rect.width * .75 : bounds.width * (placement === 1 ? .2 : .8);
    const anchorY = placement === 0 ? rect.top - bounds.top + rect.height * .2 : bounds.height * (placement === 1 ? .2 : .8);
    anchor.setAttribute('transform', `translate(${anchorX} ${anchorY}) scale(${.8 + Math.random() * .4})`);
    const colony = document.createElementNS(ns, 'g');
    const variation = shapeVariation++ % 6;
    colony.dataset.keyword = motif.name;
    colony.dataset.sketch = ['ant-trails', 'ascii-swarm', 'cellular-field', 'ascii-branches', 'ascii-terrain', 'ascii-rain'][variation];
    colony.style.opacity = '0';
    anchor.append(colony); overlay.append(anchor);
    const markers: SVGElement[] = [];
    const trails: SVGPathElement[] = [];
    const glyphs: SVGTextElement[] = [];
    function glyph(character: string, x: number, y: number) {
      const node = document.createElementNS(ns, 'text');
      node.textContent = character;
      node.setAttribute('x', String(x)); node.setAttribute('y', String(y));
      node.setAttribute('fill', 'currentColor'); node.setAttribute('font-family', 'monospace');
      node.setAttribute('font-size', '10'); node.setAttribute('text-anchor', 'middle');
      colony.append(node); markers.push(node); glyphs.push(node);
    }
    if (variation === 1) {
      // A small colony exploring a discrete lattice, leaving typed traces.
      const visited = new Set<string>();
      for (let walker = 0; walker < 4; walker++) {
        let x = 0, y = 0;
        for (let step = 0; step < 24; step++) {
          const horizontal = Math.random() > .45;
          if (horizontal) x += Math.random() > .4 ? 1 : -1;
          else y += Math.random() > .5 ? 1 : -1;
          const key = `${x},${y}`;
          if (!visited.has(key)) {
            visited.add(key); glyph(['+', ':', '*', '#', 'o'][Math.floor(Math.random() * 5)], x * 11, y * 11);
          }
        }
      }
    } else if (variation === 2) {
      // Elementary cellular automata; the chosen rule and seed change each time.
      const rule = [90, 105, 150][Math.floor(Math.random() * 3)];
      colony.dataset.rule = String(rule);
      let cells = Array.from({ length: 25 }, (_, i) => i === 12 || Math.random() < .04 ? 1 : 0);
      for (let row = 0; row < 14; row++) {
        cells.forEach((cell, col) => { if (cell) glyph(Math.random() > .3 ? '+' : ':', (col - 12) * 7, (row - 7) * 8); });
        cells = cells.map((_, i) => (rule >> (((cells[i - 1] || 0) << 2) | (cells[i] << 1) | (cells[i + 1] || 0))) & 1);
      }
    } else if (variation === 3) {
      // Recursive ASCII branches rather than a prepared symbol or illustration.
      function branch(x: number, y: number, direction: number, depth: number) {
        if (!depth) { glyph(['[ ]', '{ }', '< >'][Math.floor(Math.random() * 3)], x, y); return; }
        const length = 2 + Math.floor(Math.random() * 3);
        for (let i = 0; i < length; i++) { x += direction * 9; glyph('-', x, y); }
        glyph('+', x + direction * 9, y); x += direction * 9;
        const reach = 12 + Math.random() * 14;
        glyph('|', x, y - reach / 2); glyph('|', x, y + reach / 2);
        branch(x, y - reach, direction, depth - 1);
        branch(x, y + reach, direction, depth - 1);
      }
      branch(-45, 0, 1, 3);
    }
    if (variation === 4) {
      // A stippled landscape made from a changing density of typed characters.
      const phase = Math.random() * 6;
      for (let row = 0; row < 12; row++) for (let col = 0; col < 31; col++) {
        const ridge = 5 + Math.sin(col * .22 + phase) * 3 + Math.sin(col * .53) * 1.5;
        if (row < ridge || Math.random() < .3) continue;
        glyph(row - ridge > 3 ? ':' : ['.', '+', '*'][Math.floor(Math.random() * 3)], (col - 15) * 7, (row - 6) * 8);
      }
    } else if (variation === 5) {
      for (let col = 0; col < 9; col++) {
        const depth = 3 + Math.floor(Math.random() * 10);
        for (let row = 0; row < depth; row++) glyph(['0', '1', ':', '+', '|'][Math.floor(Math.random() * 5)], (col - 4) * 13, (row - depth / 2) * 10);
      }
      timeline.to(glyphs, { y: '+=14', duration: 2.5, stagger: .015, repeat: 3, yoyo: true, ease: 'sine.inOut' }, start);
    }
    if (variation === 0) for (let branch = 0; branch < 3; branch++) {
      let x = 0, y = 0;
      let heading = Math.random() * Math.PI * 2;
      const points = [{ x, y }];
      for (let step = 0; step < 12; step++) {
        heading += (Math.random() - .5) * .95;
        const stride = 8 + Math.random() * 6;
        x += Math.cos(heading) * stride; y += Math.sin(heading) * stride;
        points.push({ x, y });
      }
      const trail = document.createElementNS(ns, 'path');
      trail.setAttribute('d', points.map((p, i) => `${i ? 'L' : 'M'}${p.x},${p.y}`).join(' '));
      trail.setAttribute('fill', 'none'); trail.setAttribute('stroke', 'currentColor');
      trail.setAttribute('stroke-width', '.7'); trail.setAttribute('stroke-opacity', '.3');
      trail.setAttribute('pathLength', '100'); colony.append(trail); trails.push(trail);
      points.forEach((point, step) => {
        if (step % 2) return;
        const hollow = (step + branch) % 3 !== 0;
        const marker = document.createElementNS(ns, hollow ? 'circle' : 'rect');
        if (hollow) {
          marker.setAttribute('cx', String(point.x)); marker.setAttribute('cy', String(point.y));
          marker.setAttribute('r', String(2.8 + Math.random() * 1.4));
          marker.setAttribute('fill', 'var(--paper)'); marker.setAttribute('stroke', 'currentColor');
          marker.setAttribute('stroke-width', '1');
        } else {
          marker.setAttribute('x', String(point.x - 2.2)); marker.setAttribute('y', String(point.y - 2.2));
          marker.setAttribute('width', '4.4'); marker.setAttribute('height', '4.4'); marker.setAttribute('fill', 'currentColor');
        }
        colony.append(marker); markers.push(marker);
        // Sparse ink flecks give the trails the sketch's stippled texture.
        for (let grain = 0; grain < 3; grain++) {
          const dot = document.createElementNS(ns, 'circle');
          dot.setAttribute('cx', String(point.x + (Math.random() - .5) * 20));
          dot.setAttribute('cy', String(point.y + (Math.random() - .5) * 20));
          dot.setAttribute('r', '.55'); dot.setAttribute('fill', 'currentColor'); dot.setAttribute('opacity', '.25');
          colony.append(dot); markers.push(dot);
        }
      });
      const ant = document.createElementNS(ns, 'rect');
      ant.setAttribute('x', '-2'); ant.setAttribute('y', '-2');
      ant.setAttribute('width', '4'); ant.setAttribute('height', '4'); ant.setAttribute('fill', 'currentColor');
      colony.append(ant);
      timeline.to(ant, { keyframes: points.map(point => ({ x: point.x, y: point.y, duration: .15 })), ease: 'none', repeat: 6, yoyo: true }, start + branch * .18);
    }
    timeline.set(colony, { opacity: 1 }, start);
    if (trails.length) timeline.fromTo(trails, { strokeDasharray: 100, strokeDashoffset: 100 }, { strokeDashoffset: 0, duration: 1.8, stagger: .12, ease: 'none' }, start);
    timeline.fromTo(markers, { opacity: 0 }, { opacity: 1, duration: .15, stagger: .012, ease: 'none' }, start);
    if (variation === 1) {
      for (let tick = 1; tick <= 6; tick++) timeline.call(() => {
        glyphs.forEach(node => { if (Math.random() < .2) node.textContent = ['+', ':', '*', '#', 'o'][Math.floor(Math.random() * 5)]; });
      }, [], start + tick * 2);
    }
    // Let the formation linger while the letter is being read.
    timeline.to(colony, { opacity: 0, duration: 3 }, start + 14);
  });
}
function makePassage(cue: Cue) {
  const text = cue.text;
  const element = document.createElement('div');
  element.className = 'passage measuring';
  element.setAttribute('aria-hidden', 'true');
  const paragraph = document.createElement('p');
  paragraph.dataset.wrap = 'balance';
  const annotated = new Set(selectDefinitionWords(cue, 3).map(word => word.toLowerCase()));
  cue.words.forEach((word) => {
    paragraph.append(word.before);
    const span = document.createElement('span');
    span.className = `word pos-${word.kind} tag-${word.tag} emphasis-${word.emphasis || "none"}`;
    span.dataset.pos = word.kind;
    span.dataset.tag = word.tag;
    const label = document.createElement('span');
    label.className = 'pos-label';
    const wordKey = word.text.toLocaleLowerCase().replace(/[^\p{L}\p{N}']/gu, '');
    wordCounts[wordKey] = (wordCounts[wordKey] || 0) + 1;
    label.textContent = `${posNames[word.kind] || '(—)'} ${wordCounts[wordKey]}×`;
    label.setAttribute('aria-label', `${posNames[word.kind] || '(—)'}, shown ${wordCounts[wordKey]} times`);
    span.tabIndex = 0;
    span.style.setProperty('--grain', `${4 + Math.min(8, wordCounts[wordKey])}px`);
    if (annotated.has(normalizeTerm(word.text).toLowerCase())) {
      span.classList.add('is-annotated');
      span.append(label);
    }
    const glyph = document.createElement('span');
    glyph.className = 'word-glyph';
    for (const character of Array.from(word.text)) {
      const letter = document.createElement('span');
      letter.className = 'character';
      letter.textContent = character;
      glyph.append(letter);
    }
    span.append(glyph);
    span.addEventListener('click', () => { if (wordKey.length > 2) openDefinition(normalizeTerm(word.text), score[active], generation, true); });
    span.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); span.click(); } });
    paragraph.append(span);
  });
  try { sessionStorage.setItem(wordStatsKey, JSON.stringify(wordCounts)); } catch { /* Session counts still work. */ }
  // Keep a short closing pair together so the last line cannot strand one word.
  const words = [...paragraph.querySelectorAll<HTMLElement>('.word')];
  if (words.length >= 4 && cue.words.slice(-2).map(word => word.text).join(' ').length <= 40) {
    const tail = document.createElement('span');
    tail.className = 'passage-tail';
    paragraph.insertBefore(tail, words.at(-2)!);
    while (tail.nextSibling) tail.append(tail.nextSibling);
  }
  element.append(paragraph);
  stage.append(element);
  fitPassage(element);
  element.classList.remove('measuring');
  element.style.left = '50%';
  element.style.top = '50%';
  element.style.transform = 'translate(-50%, -50%)';
  const passage: Passage = { element };
  if (!reduced.matches) {
    element.classList.add('writing');
    const annotatedWords = element.querySelectorAll('.word.is-annotated');
    if (annotatedWords.length) gsap.set(annotatedWords, { '--reveal': '0%' });
    passage.animation = gsap.timeline()
      .fromTo(element.querySelectorAll('.character'), { opacity: 0 }, { opacity: 1, duration: .001, stagger: .025, ease: 'none' })
      .call(() => element.classList.remove('writing'), [], '+=0.45');
    if (annotatedWords.length) {
      passage.animation.to(annotatedWords, { '--reveal': '100%', duration: .8, stagger: .16, ease: 'power2.inOut' })
        .fromTo(element.querySelectorAll('.pos-label'), { opacity: 0 }, { opacity: 1, duration: .25, stagger: .16 }, '<');
    }
    addGenerativeShapes(element, passage.animation, cue);
  }
  return passage;
}
function openDefinition(word: string, cue: Cue, id: number, append = false) {
  const existing = append && definitionElement?.isConnected;
  if (!existing) {
    definitionRequest?.abort(); definitionElement?.remove();
    stage.querySelectorAll('.context-image').forEach(image => { gsap.killTweensOf(image); image.remove(); });
    definitionRequest = new AbortController();
    definitionElement = document.createElement('aside'); definitionElement.className = 'definition';
    definitionElement.setAttribute('aria-label', 'Live definitions and Wikipedia sources');
    stage.append(definitionElement);
  }
  const panel = definitionElement!;
  const controller = definitionRequest!;
  const shown = new Set([...panel.querySelectorAll('.definition-term')].map(item => item.textContent!.toLowerCase()));
  const candidates = append ? [word] : [word, ...selectDefinitionWords(cue, 3).filter(item => item.toLowerCase() !== word.toLowerCase())].slice(0, 3);
  const words = candidates.filter(term => !shown.has(term.toLowerCase()));
  if (!words.length) return;
  const cards = words.map(term => {
    const card = document.createElement('section'); card.className = 'definition-card';
    const header = document.createElement('div'); header.className = 'definition-heading';
    const title = document.createElement('h2'); title.className = 'definition-term'; title.textContent = term;
    const tag = document.createElement('span'); tag.className = 'definition-tag';
    const analysis = cue.words.find(item => normalizeTerm(item.text).toLowerCase() === term.toLowerCase());
    const countKey = term.toLocaleLowerCase().replace(/[^\p{L}\p{N}']/gu, '');
    tag.textContent = `${posNames[analysis?.kind || 'other']} ${wordCounts[countKey] || 0}×`;
    header.append(title, tag);
    const content = document.createElement('p'); content.className = 'definition-text';
    const state = document.createElement('span'); state.className = 'definition-state'; state.textContent = 'retrieving…';
    card.append(header, content, state); panel.append(card);
    return { term, card, content, state };
  });
  if (existing) panel.scrollTop = panel.scrollHeight;
  const allTerms = [...shown, ...words.map(term => term.toLowerCase())];
  stage.querySelectorAll('.word').forEach(element => element.classList.toggle('selected-word', allTerms.some(term => normalizeTerm(element.querySelector('.word-glyph')?.textContent || '').toLowerCase() === term.toLowerCase())));
  const budget = imageBudget(cue.text);
  let imagesAdded = stage.querySelectorAll('.context-image').length;
  let archivesPending = !existing && Boolean(budget);
  const wikiQueue: WikiImage[] = [];
  function displayImages(images: WikiImage[]) {
    if (id !== generation || controller.signal.aborted) return;
            for (const item of images) {
              imagesAdded = stage.querySelectorAll('.context-image').length;
              if (imagesAdded >= budget) break;
              const slot = imagesAdded++;
              const figure = document.createElement('figure'); figure.className = 'context-image';
              const image = document.createElement('img'); image.alt = item.title;
              image.addEventListener('load', () => { if (id === generation && figure.isConnected) archiveImage(item, cue.text); }, { once: true });
              image.addEventListener('error', () => figure.remove());
              image.src = item.source;
              const link = document.createElement('a'); link.href = item.page; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.setAttribute('aria-label', `${item.title}. ${item.credit}`);
              link.append(image); figure.append(link); stage.append(figure);
              const side = (slot + passageHash(cue.text)) % 2;
              const centerX = innerWidth * (side ? .93 : .07) - figure.offsetWidth / 2;
              const centerY = innerHeight * (slot ? .32 : .58);
              const radiusX = innerWidth * .085;
              const radiusY = innerHeight * .18;
              const phase = Math.random() * Math.PI * 2;
              const motion = { angle: phase };
              const drawOrbit = () => gsap.set(figure, {
                x: centerX + Math.cos(motion.angle) * radiusX,
                y: centerY + Math.sin(motion.angle) * radiusY - figure.offsetHeight / 2,
                rotation: Math.sin(motion.angle) * 12,
              });
              drawOrbit();
              if (!reduced.matches) {
                gsap.fromTo(figure, { opacity: 0 }, { opacity: 1, duration: .9 });
                // The tween targets the figure so existing passage cleanup kills it.
                gsap.to(figure, { duration: 22 + slot * 5, repeat: -1, ease: 'none', onUpdate() {
                  motion.angle = phase + this.progress() * Math.PI * 2 * (side ? 1 : -1);
                  drawOrbit();
                } });
              }
            }
  }
  if (budget && !existing) void retrieveArchiveImages(cue.text, budget, controller.signal, (stats[cue.text]?.appearances || 1) - 1).then(images => {
    // Reserve room for both archival photos and Wikipedia's article images.
    displayImages(images.slice(0, Math.max(1, budget - 1)));
    archivesPending = false;
    displayImages(wikiQueue);
  });

  for (const {term, card, content, state} of cards) {
    void (async () => {
      const source = await retrieveContext(term, controller.signal);
      if (id !== generation || controller.signal.aborted) return;
      if (source) {
        const link = document.createElement('a'); link.className = 'definition-source'; link.href = source.url; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.textContent = `Wikipedia — ${source.title}`;
        card.append(link);
        if (budget > imagesAdded && isImageTopic(term, cue)) {
          void retrieveImages(source, budget, controller.signal, passageHash(cue.text) + (stats[cue.text]?.appearances || 0), cue.text).then(images => {
            if (id !== generation || controller.signal.aborted) return;
            if (archivesPending) wikiQueue.push(...images);
            else displayImages(images);
          });
        }
      }
      if (!aiEnabled) {
        content.textContent = source?.extract.match(/[^.!?]+[.!?]/)?.[0] || '';
        state.textContent = source ? 'Wikipedia excerpt' : '';
        return;
      }
      state.textContent = 'writing…';
      let full = '';
      try {
        await defineWord(term, cue.text, (token, reset) => {
          if (id !== generation || controller.signal.aborted) return;
          full = reset ? token : full + token; content.textContent = full;
        }, AbortSignal.any([controller.signal, AbortSignal.timeout(120000)]), source?.extract || '');
        state.textContent = '';
        clearModelFailure(`Definition: ${term}`);
      } catch (error) {
        if (id !== generation || controller.signal.aborted) return;
        reportModelFailure(`Definition: ${term}`, error);
        if (source) { content.textContent = source.extract.match(/[^.!?]+[.!?]/)?.[0] || source.extract.slice(0, 220); state.textContent = 'Wikipedia excerpt'; }
        else { content.textContent = ''; state.textContent = 'Could not generate this definition.'; }
      }
    })();
  }
}
function writeTranslations(text: string, id: number) {
  translation = new AbortController();
  const controller = translation;
  const field = document.createElement('div');
  field.className = 'translations';
  field.setAttribute('aria-hidden', 'true');
  translationField = field;
  stage.append(field);
  if (!aiEnabled) { stage.dataset.translation = 'disabled'; return; }
  const outputs = translationLanguages.map(language => {
    const column = document.createElement('div');
    column.className = 'translation-voice';
    const label = document.createElement('span');
    label.className = 'translation-label generating';
    label.dataset.lang = language.lang;
    label.textContent = language.name;
    const element = document.createElement('p');
    element.lang = language.lang;
    column.append(label, element);
    field.append(column);
    return { language, element, label };
  });
  let completed = 0;
  void Promise.allSettled(outputs.map(async ({language, element, label}) => {
    let full = '';
    try {
      await translateLine(text, language.name, (token, reset) => {
        if (id !== generation || controller.signal.aborted) return;
        full = reset ? token : full + token;
        element.textContent = full;
        stage.dataset.translation = 'streaming';
      }, AbortSignal.any([controller.signal, AbortSignal.timeout(120000)]));
      if (full && id === generation && !controller.signal.aborted) {
        clearModelFailure(language.name);
        completed++;
        const count = stats[text];
        count.translations++;
        count.languages[language.lang] = (count.languages[language.lang] || 0) + 1;
        label.classList.remove('generating');
        label.textContent = language.name;
        saveStats();
      }
    } catch (error) {
      if (id === generation && !controller.signal.aborted) { element.textContent = ''; label.textContent = `${language.name} unavailable`; label.classList.remove('generating'); reportModelFailure(language.name, error); }
    }
  })).then(() => {
    if (id === generation) stage.dataset.translation = completed === outputs.length ? 'complete' : completed ? 'partial' : 'unavailable';
  });
}
function show(index: number) {
  if (index === active) return;
  translation?.abort(); translationField?.remove();
  definitionRequest?.abort(); definitionElement?.remove();
  stage.querySelectorAll('.context-image').forEach(image => { gsap.killTweensOf(image); image.remove(); });
  selectedWord = selectDefinitionWord(score[index]);
  stage.classList.toggle('has-definition', Boolean(selectedWord));
  modelFailures.clear(); debugPanel.hidden = true;
  generation++; active = index;
  document.documentElement.dataset.inverted = String(isImportantPassage(score[index]));
  const completion = score.length > 1 ? active / (score.length - 1) * 100 : 100;
  progress.setAttribute('aria-valuenow', String(Math.round(completion)));
  const fraction = (active + 1) / score.length;
  const angle = fraction * Math.PI * 2;
  const x = 20 + 17 * Math.sin(angle), y = 20 - 17 * Math.cos(angle);
  progressArc.setAttribute('d', fraction >= 1
    ? 'M20 3 A17 17 0 1 1 20 37 A17 17 0 1 1 20 3 Z'
    : `M20 20 L20 3 A17 17 0 ${fraction > .5 ? 1 : 0} 1 ${x} ${y} Z`);
  progressNumber.textContent = String(active + 1);
  progress.setAttribute('aria-valuetext', `Passage ${active + 1} of ${score.length}`);
  stage.dataset.cue = String(active); stage.dataset.translation = 'connecting';
  const key = score[active].text;
  stats[key] ||= { appearances: 0, translations: 0, languages: {} };
  stats[key].appearances++; saveStats();
  release();
  if (reduced.matches) { passages.forEach(remove); passages = []; }
  spoken.textContent = score[active].text;
  current = makePassage(score[active]);
  passages.push(current);
  if (selectedWord) openDefinition(selectedWord, score[active], generation);
  writeTranslations(score[active].text, generation);
}
document.addEventListener('keydown', event => {
  if (connectionDialog.open || active < 0) return;
  if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
  if (['ArrowUp', 'ArrowDown'].includes(event.key) || event.key.toLowerCase() === 'i') { event.preventDefault(); document.documentElement.dataset.inverted = String(document.documentElement.dataset.inverted !== 'true'); return; }
  if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const step = event.key === 'ArrowLeft' ? -1 : 1;
  show(event.key === 'Home' ? 0 : event.key === 'End' ? score.length - 1 : Math.max(0, Math.min(score.length - 1, active + step)));
});
let resizeTimer: ReturnType<typeof setTimeout>;
window.addEventListener('resize', () => {
  if (active < 0) return;
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    passages.forEach(remove); passages = []; current = undefined;
    const index = active; active = -1; show(index);
  }, 180);
});
window.addEventListener('pagehide', () => { translation?.abort(); definitionRequest?.abort(); });
async function start() {
  await chooseConnection();
  await document.fonts.ready;
  stage.querySelector('.opening')?.remove();
  show(0);
}
void start();

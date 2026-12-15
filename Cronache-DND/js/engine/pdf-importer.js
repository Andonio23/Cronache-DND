/* =====================================================================================
   CRONACHE — js/engine/pdf-importer.js
   Caricamento completo di un libro d'avventura (Fase 9): PDF, TXT o MD scelto dal Master nella Taverna.
   - PDF: PDF.js 3.11 (vendor/pdf.min.js + vendor/pdf.worker.min.js, Apache-2.0) caricato SOLO al primo uso con un
     <script> relativo (niente import(), niente CDN). Il «worker» gira sul thread principale (globalThis.pdfjsWorker),
     così funziona anche da file:// dove i Web Worker sono vietati; eval disattivato (isEvalSupported: false), nessuna
     fetch: i byte arrivano da File.arrayBuffer().
   - Ripiego in puro JS (parseSimplePdf) per PDF semplici quando PDF.js non è disponibile o fallisce: oggetti con
     flussi non compressi o FlateDecode (DecompressionStream), operatori di testo Tj / TJ / ' / ".
   - TXT / MD: testo letto in UTF-8 (o Windows-1252), pagine separate dal salto pagina (\f).
   - splitBook(lines): divide il testo in Capitoli / Scene riconoscendo i titoli («Capitolo», «Chapter», «Atto»,
     «Act», «Scena», «Scene», «Parte», «Episodio», intestazioni numerate, «# …», righe in corpo grande); gli
     indici con i puntini («Capitolo 1 ...... 3») non contano. Senza titoli (o con uno solo) ripiega su blocchi
     da ~3.500 caratteri che finiscono a fine paragrafo. Ogni capitolo conserva pageStart–pageEnd.
   - bookModule(book): il libro diventa un modulo per game.scriptCampaign (js/ai/script.js): un capitolo = una
     scena, con il testo integrale in scene.text e l'introduzione (inizio del capitolo) in readAloud.
   Il libro resta sul dispositivo del Master: game.scriptCampaign non parte mai verso i dispositivi (js/net/sync.js).
   Nessun import/export: pubblica in window.Cronache.Engine.
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, Data, Engine } = C;

const LIM = Data.SCRIPT_LIMITS;
const VENDOR_LIB = 'vendor/pdf.min.js',
  VENDOR_WORKER = 'vendor/pdf.worker.min.js';

/* ================= PDF.js, caricato solo quando serve ================= */
let libPromise = null;
function loadScript(src) {
  return new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = src;
    el.onload = () => resolve();
    el.onerror = () => {
      el.remove();
      reject(new Error('impossibile caricare ' + src));
    };
    document.head.appendChild(el);
  });
}
function loadPdfLib() {
  if (window.pdfjsLib && window.pdfjsWorker) return Promise.resolve(window.pdfjsLib);
  if (!libPromise)
    libPromise = loadScript(VENDOR_WORKER)
      .then(() => (window.pdfjsLib ? null : loadScript(VENDOR_LIB)))
      .then(() => {
        const lib = window.pdfjsLib;
        if (!lib || !window.pdfjsWorker) throw new Error('PDF.js non disponibile');
        lib.GlobalWorkerOptions.workerSrc = VENDOR_WORKER;
        return lib;
      })
      .catch(err => {
        libPromise = null;
        throw err;
      });
  return libPromise;
}

/* ================= righe di testo ================= */
/* una riga: { text, size (corpo in punti, 0 se ignoto), page, gap (riga vuota / spazio verticale prima) } */
const tidy = text =>
  String(text || '')
    .replace(/[\u0000-\u0008\u000b\u000e-\u001f­]/g, '')
    .replace(/[ \t ]+/g, ' ')
    .trim();
/* elementi di PDF.js → righe, raggruppati per linea di base */
function itemsToLines(items, page) {
  const lines = [];
  let current = null,
    lastY = null,
    lastSize = 0;
  for (const item of items) {
    if (typeof item.str !== 'string') continue;
    const t = item.transform || [1, 0, 0, 1, 0, 0],
      size = Math.round(Math.hypot(t[2], t[3]) * 10) / 10 || item.height || 0,
      x = t[4],
      y = t[5];
    const sameLine = current && lastY !== null && Math.abs(y - lastY) <= Math.max(2, Math.min(size, current.size || size) * 0.45);
    if (!sameLine) {
      if (!item.str.trim()) continue;
      const gap = lastY !== null && Math.abs(lastY - y) > Math.max(size, lastSize) * 1.75;
      current = { text: '', size, page, gap: gap || lastY === null, x: x, end: x };
      lines.push(current);
      lastY = y;
    }
    if (item.str) {
      const spaced = current.text && !/\s$/.test(current.text) && !/^\s/.test(item.str) && x - current.end > Math.max(1, size * 0.15);
      current.text += (spaced ? ' ' : '') + item.str;
      current.end = x + (item.width || 0);
      if (item.str.trim()) current.size = Math.max(current.size, size);
    }
    if (item.hasEOL) lastY = y;
    lastSize = size;
  }
  return lines.map(line => ({ text: tidy(line.text), size: line.size, page: line.page, gap: line.gap })).filter(line => line.text);
}
async function pdfWithLib(bytes, onProgress) {
  const lib = await loadPdfLib();
  const doc = await lib.getDocument({ data: bytes, isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0, stopAtErrors: false }).promise;
  try {
    const total = Math.min(doc.numPages, LIM.PAGES_MAX),
      lines = [];
    for (let n = 1; n <= total; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      for (const line of itemsToLines(content.items, n)) lines.push(line);
      page.cleanup();
      if (onProgress) onProgress(n, total);
    }
    return { lines, pages: total, parser: 'pdf.js' };
  } finally {
    doc.destroy();
  }
}

/* ================= ripiego: PDF semplici in puro JS ================= */
const latin = new TextDecoder('windows-1252');
async function inflate(data) {
  if (typeof DecompressionStream !== 'function') throw new Error('decompressione non disponibile');
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
function pdfObjects(bytes) {
  const src = latin.decode(bytes),
    objects = new Map(),
    re = /(\d+)\s+(\d+)\s+obj\b/g;
  let match;
  while ((match = re.exec(src))) {
    const start = re.lastIndex,
      end = src.indexOf('endobj', start);
    if (end < 0) break;
    const body = src.slice(start, end),
      at = body.search(/\bstream\r?\n/);
    const object = { dict: at >= 0 ? body.slice(0, at) : body, data: null };
    if (at >= 0) {
      const from = start + at + body.slice(at).match(/^stream\r?\n/)[0].length,
        length = /\/Length\s+(\d+)\b(?!\s+\d+\s+R)/.exec(object.dict),
        stop = src.indexOf('endstream', from);
      object.data = bytes.subarray(from, length ? Math.min(from + +length[1], stop < 0 ? bytes.length : stop) : stop < 0 ? bytes.length : stop);
    }
    objects.set(+match[1], object);
    re.lastIndex = end + 6;
  }
  return objects;
}
const refsOf = (dict, key) => {
  const match = new RegExp('/' + key + '\\s*(\\[[^\\]]*\\]|\\d+\\s+\\d+\\s+R)').exec(dict || '');
  return match ? [...match[1].matchAll(/(\d+)\s+\d+\s+R/g)].map(ref => +ref[1]) : [];
};
function pageOrder(objects) {
  const out = [],
    seen = new Set();
  const walk = id => {
    const object = objects.get(id);
    if (!object || seen.has(id)) return;
    seen.add(id);
    if (/\/Type\s*\/Pages\b/.test(object.dict)) refsOf(object.dict, 'Kids').forEach(walk);
    else if (/\/Type\s*\/Page\b/.test(object.dict)) out.push(object);
  };
  for (const object of objects.values()) if (/\/Type\s*\/Catalog\b/.test(object.dict)) refsOf(object.dict, 'Pages').forEach(walk);
  if (!out.length) for (const object of objects.values()) if (/\/Type\s*\/Page\b/.test(object.dict)) out.push(object);
  return out;
}
/* stringa letterale (…) o esadecimale <…> → testo */
function pdfText(token) {
  const bytes = [];
  if (token[0] === '<') {
    const hex = token.slice(1, -1).replace(/\s+/g, '');
    for (let i = 0; i < hex.length; i += 2) bytes.push(parseInt((hex.slice(i, i + 2) + '0').slice(0, 2), 16) || 0);
  } else {
    const body = token.slice(1, -1);
    for (let i = 0; i < body.length; i++) {
      let ch = body.charCodeAt(i);
      if (ch === 92) {
        const next = body[++i];
        const map = { n: 10, r: 13, t: 9, b: 8, f: 12, '(': 40, ')': 41, '\\': 92 };
        if (next in map) ch = map[next];
        else if (/[0-7]/.test(next)) {
          let octal = next;
          while (octal.length < 3 && /[0-7]/.test(body[i + 1])) octal += body[++i];
          ch = parseInt(octal, 8) & 255;
        } else if (next === '\r' || next === '\n') continue;
        else ch = next ? next.charCodeAt(0) : 92;
      }
      bytes.push(ch & 255);
    }
  }
  if (bytes.filter(b => b === 0).length > bytes.length / 3) return '';
  return latin.decode(new Uint8Array(bytes));
}
const TOKEN_RE = /\((?:\\[\s\S]|[^\\)])*\)|<[0-9A-Fa-f\s]*>|\[(?:\((?:\\[\s\S]|[^\\)])*\)|<[0-9A-Fa-f\s]*>|[^\]])*\]|\/[^\s/[\]()<>]+|-?\d*\.?\d+|[A-Za-z'"*]+/g;
function contentLines(content, page) {
  const lines = [];
  let line = null,
    stack = [],
    size = 12,
    scale = 1,
    y = null,
    lastY = null;
  const start = gapY => {
    if (line && line.text.trim()) lines.push(line);
    const gap = lastY !== null && gapY !== null && Math.abs(lastY - gapY) > size * scale * 1.75;
    line = { text: '', size: Math.round(size * scale * 10) / 10, page, gap: gap || lastY === null };
    if (gapY !== null) lastY = gapY;
  };
  const show = text => {
    if (!line) start(y);
    line.text += text;
    line.size = Math.max(line.size, Math.round(size * scale * 10) / 10);
  };
  for (const token of content.match(TOKEN_RE) || []) {
    if (/^[([<]|^\/|^-?\d|^-?\./.test(token) && !/^[A-Za-z'"*]+$/.test(token)) {
      stack.push(token);
      continue;
    }
    const args = stack;
    stack = [];
    if (token === 'Tf') size = Math.abs(+args[1]) || size;
    else if (token === 'Tm') {
      scale = Math.abs(+args[3]) || Math.abs(+args[0]) || 1;
      const nextY = +args[5];
      if (y === null || Math.abs(nextY - y) > 1) start(nextY);
      y = nextY;
    } else if (token === 'Td' || token === 'TD') {
      const dy = +args[1];
      if (dy) {
        y = (y || 0) + dy;
        start(y);
      } else if (line && line.text && +args[0] > 0) line.text += ' ';
    } else if (token === 'T*') start(y);
    else if (token === 'BT') y = null;
    else if (token === 'Tj' || token === "'" || token === '"') {
      if (token !== 'Tj') start(y);
      const str = args.filter(arg => arg[0] === '(' || arg[0] === '<').pop();
      if (str) show(pdfText(str));
    } else if (token === 'TJ') {
      const array = args.find(arg => arg[0] === '[');
      if (array)
        show(
          (array.slice(1, -1).match(/\((?:\\[\s\S]|[^\\)])*\)|<[0-9A-Fa-f\s]*>|-?\d*\.?\d+/g) || [])
            .map(part => (part[0] === '(' || part[0] === '<' ? pdfText(part) : +part < -250 ? ' ' : ''))
            .join('')
        );
    }
  }
  if (line && line.text.trim()) lines.push(line);
  return lines.map(item => ({ ...item, text: tidy(item.text) })).filter(item => item.text);
}
async function parseSimplePdf(bytes, onProgress) {
  bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const objects = pdfObjects(bytes),
    pages = pageOrder(objects).slice(0, LIM.PAGES_MAX),
    lines = [];
  for (let n = 0; n < pages.length; n++) {
    let content = '';
    for (const id of refsOf(pages[n].dict, 'Contents')) {
      const object = objects.get(id);
      if (!object || !object.data) continue;
      let data = object.data;
      if (/\/FlateDecode/.test(object.dict)) {
        try {
          data = await inflate(data);
        } catch (err) {
          continue;
        }
      } else if (/\/Filter/.test(object.dict)) continue;
      content += latin.decode(data) + '\n';
    }
    for (const line of contentLines(content, n + 1)) lines.push(line);
    if (onProgress) onProgress(n + 1, pages.length);
  }
  return { lines, pages: pages.length, parser: 'interno' };
}

/* ================= testo semplice (.txt / .md) ================= */
function textLines(text) {
  const lines = [];
  let gap = true;
  String(text || '')
    .replace(/\r\n?/g, '\n')
    .split('\f')
    .forEach((pageText, p) => {
      for (const raw of pageText.split('\n')) {
        const clean = tidy(raw);
        if (!clean) {
          gap = true;
          continue;
        }
        lines.push({ text: clean, size: 0, page: p + 1, gap, md: /^#{1,4}\s/.test(raw.trim()) });
        gap = false;
      }
      gap = true;
    });
  return lines;
}
async function decodeText(buffer) {
  const utf = new TextDecoder('utf-8').decode(buffer);
  return (utf.match(/�/g) || []).length > 3 ? latin.decode(buffer) : utf;
}

/* ================= capitoli ================= */
const ROMAN = '[ivxlcdm]{1,6}';
const WORD_NUM = 'prim[oa]|second[oa]|terz[oa]|quart[oa]|quint[oa]|sest[oa]|settim[oa]|ottav[oa]|non[oa]|decim[oa]|finale|iniziale|unic[oa]|one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|final';
const KEYWORD_RE = new RegExp(
  `^(?:capitolo|cap\\.|chapter|atto|act|scena|scene|parte|part|episodio|episode|libro|book|sezione|section|spedizione|appendice|appendix)\\s+(?:\\d{1,3}|${ROMAN}|${WORD_NUM})\\b\\s*(?:[:.)\\-–—]\\s*\\S.{0,100})?$|^(?:prologo|prologue|epilogo|epilogue|introduzione|introduction|conclusione|conclusion)\\b.{0,80}$`,
  'i'
);
const NUMBERED_RE = /^\d{1,2}(?:\.\d{1,2})?[.)]?\s+[A-ZÀ-Ý«"'][^.!?]{1,70}$/;
const TOC_RE = /(?:\.\s?){3,}\s*\d{1,4}\s*$|\s{2,}\d{1,4}\s*$|…+\s*\d{1,4}\s*$/;
const capsLine = text => {
  const letters = text.replace(/[^A-Za-zÀ-ÿ]/g, '');
  return letters.length >= 4 && letters === letters.toUpperCase() && /\s/.test(text) && text.length <= 60;
};
/* corpo del testo: la dimensione più frequente tra le righe lunghe */
function bodySize(lines) {
  const counts = new Map();
  for (const line of lines) if (line.size && line.text.length > 30) counts.set(line.size, (counts.get(line.size) || 0) + line.text.length);
  let best = 0,
    most = -1;
  for (const [size, n] of counts) if (n > most) [best, most] = [size, n];
  return best;
}
function isHeading(line, body) {
  const text = line.text;
  if (text.length < 2 || text.length > 110 || TOC_RE.test(text) || !/[A-Za-zÀ-ÿ]/.test(text)) return false;
  if (line.md) return true;
  if (KEYWORD_RE.test(text)) return true;
  const big = body && line.size >= body * 1.3;
  if (NUMBERED_RE.test(text) && (big || !body || line.gap)) return true;
  if (big && text.length <= 90 && !/[.,;]$/.test(text)) return true;
  return !body && line.gap && capsLine(text);
}
const stripTitle = text =>
  text
    .replace(/^#{1,4}\s*/, '')
    .replace(/\*\*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, LIM.TITLE_MAX);
/* righe → paragrafi: un a capo dove c'è spazio verticale, una riga vuota o un titolo; sillabazione ricomposta */
function joinLines(lines) {
  const paragraphs = [];
  let current = '';
  for (const line of lines) {
    if (current && (line.gap || line.size === 0)) {
      if (line.gap) {
        paragraphs.push(current);
        current = '';
      }
    }
    if (!current) current = line.text;
    else if (line.size === 0) current += '\n' + line.text;
    else if (/[A-Za-zÀ-ÿ]-$/.test(current) && /^[a-zà-ÿ]/.test(line.text)) current = current.slice(0, -1) + line.text;
    else current += ' ' + line.text;
  }
  if (current) paragraphs.push(current);
  return paragraphs.join('\n\n');
}
const pagesOf = lines => ({ pageStart: lines.length ? lines[0].page : 0, pageEnd: lines.length ? lines[lines.length - 1].page : 0 });
/* un capitolo troppo lungo diventa più parti, tagliate a fine paragrafo */
function splitLong(chapter, max) {
  if (chapter.text.length <= max) return [chapter];
  const parts = [],
    paragraphs = chapter.text.split('\n\n');
  let buf = '';
  for (let p of paragraphs) {
    while (p.length > max) {
      const cut = Math.max(p.lastIndexOf('. ', max), max / 2);
      if (buf) {
        parts.push(buf);
        buf = '';
      }
      parts.push(p.slice(0, cut + 1).trim());
      p = p.slice(cut + 1).trim();
    }
    if (buf && buf.length + p.length + 2 > max) {
      parts.push(buf);
      buf = '';
    }
    buf = buf ? buf + '\n\n' + p : p;
  }
  if (buf) parts.push(buf);
  return parts.map((text, i) => ({ ...chapter, title: i ? `${chapter.title} (parte ${i + 1})`.slice(0, LIM.TITLE_MAX) : chapter.title, text }));
}
/* blocchi da ~CHUNK_CHARS a fine paragrafo, con le loro pagine */
function chunkLines(lines, size) {
  const chunks = [];
  let group = [],
    length = 0;
  const flush = () => {
    if (!group.length) return;
    const text = joinLines(group);
    const first = text.replace(/\s+/g, ' ').split(/(?<=[.!?])\s/)[0];
    chunks.push({ title: `Parte ${chunks.length + 1}: ${first.split(' ').slice(0, 7).join(' ').replace(/[,;:.]$/, '')}${first.split(' ').length > 7 ? '…' : ''}`.slice(0, LIM.TITLE_MAX), text, ...pagesOf(group) });
    group = [];
    length = 0;
  };
  for (const line of lines) {
    if (length >= size && line.gap) flush();
    else if (length >= size * 1.6 && /[.!?»"]$/.test(group.length ? group[group.length - 1].text : '')) flush();
    group.push(line);
    length += line.text.length + 1;
  }
  flush();
  return chunks;
}
function splitBook(lines) {
  /* le righe di un indice con i puntini («Capitolo 1 ........ 3») non sono testo dell'avventura */
  lines = (Array.isArray(lines) ? lines : []).filter(line => line && line.text && !TOC_RE.test(line.text));
  const body = bodySize(lines),
    marks = [];
  lines.forEach((line, i) => {
    if (isHeading(line, body)) marks.push(i);
  });
  /* titoli consecutivi («Capitolo 3» + «La torre») si fondono in uno */
  const heads = [];
  for (const i of marks) {
    const prev = heads[heads.length - 1];
    if (prev && prev.end === i - 1 && prev.parts < 2) {
      prev.title += ' — ' + stripTitle(lines[i].text);
      prev.end = i;
      prev.parts++;
    } else heads.push({ start: i, end: i, title: stripTitle(lines[i].text), parts: 1 });
  }
  let chapters = [],
    lead = '';
  if (heads.length >= 2) {
    const leadLines = lines.slice(0, heads[0].start);
    lead = joinLines(leadLines);
    heads.forEach((head, h) => {
      const content = lines.slice(head.end + 1, h + 1 < heads.length ? heads[h + 1].start : lines.length);
      chapters.push({ title: head.title, text: joinLines(content.map((line, k) => (k ? line : { ...line, gap: true }))), pageStart: lines[head.start].page, pageEnd: content.length ? content[content.length - 1].page : lines[head.start].page });
    });
    /* capitoli senza testo (titoli di sezione, indici): si uniscono al successivo */
    const merged = [];
    for (let i = 0; i < chapters.length; i++) {
      const chapter = chapters[i];
      if (chapter.text.length < 80 && i + 1 < chapters.length) {
        /* il frontespizio o un titolo di sezione: le poche parole restano solo se sono vere frasi */
        const next = chapters[i + 1],
          keep = /[.!?…»]/.test(chapter.text);
        chapters[i + 1] = { ...next, text: (keep ? chapter.text + '\n\n' : '') + next.text, pageStart: keep ? Math.min(chapter.pageStart || next.pageStart, next.pageStart) : next.pageStart };
        continue;
      }
      merged.push(chapter);
    }
    chapters = merged;
    if (lead.length >= 200) chapters.unshift({ title: 'Introduzione', text: lead, ...pagesOf(lines.slice(0, heads[0].start)) });
  }
  const headed = chapters.length >= 2;
  if (!headed) chapters = chunkLines(lines, LIM.CHUNK_CHARS);
  chapters = chapters.flatMap(chapter => splitLong(chapter, LIM.CHAPTER_TEXT_MAX)).filter(chapter => chapter.text.trim());
  return { chapters: chapters.slice(0, LIM.CHAPTERS_MAX), mode: headed ? 'titoli' : 'blocchi', truncated: chapters.length > LIM.CHAPTERS_MAX };
}

/* ================= file → libro ================= */
const kindOf = name => {
  const ext = String(name || '')
    .toLowerCase()
    .split('.')
    .pop();
  return ext === 'pdf' ? 'pdf' : ext === 'md' || ext === 'markdown' ? 'md' : 'txt';
};
async function readBook(file, opts = {}) {
  if (!file) throw new Error('nessun file scelto');
  if (file.size > LIM.FILE_MB_MAX * 1024 * 1024) throw new Error(`il file supera ${LIM.FILE_MB_MAX} MB`);
  const buffer = await file.arrayBuffer(),
    head = new Uint8Array(buffer.slice(0, 5)),
    isPdf = latin.decode(head) === '%PDF-' || (kindOf(file.name) === 'pdf' && buffer.byteLength > 0);
  let raw;
  if (isPdf) {
    try {
      raw = await pdfWithLib(new Uint8Array(buffer.slice(0)), opts.onProgress);
    } catch (err) {
      raw = await parseSimplePdf(new Uint8Array(buffer), opts.onProgress);
    }
    if (!raw.lines.length) {
      const scanned = await parseSimplePdf(new Uint8Array(buffer), opts.onProgress).catch(() => null);
      if (scanned && scanned.lines.length) raw = scanned;
    }
  } else {
    const lines = textLines(await decodeText(buffer));
    raw = { lines, pages: lines.length ? lines[lines.length - 1].page : 0, parser: 'testo' };
    if (opts.onProgress) opts.onProgress(1, 1);
  }
  if (!raw.lines.length) throw new Error('nel file non c’è testo leggibile (un PDF scansionato come immagine non si può leggere)');
  const total = raw.lines.reduce((sum, line) => sum + line.text.length, 0);
  if (total > LIM.BOOK_TEXT_MAX) {
    let left = LIM.BOOK_TEXT_MAX;
    raw.lines = raw.lines.filter(line => (left -= line.text.length) > 0);
  }
  const split = splitBook(raw.lines);
  return {
    name: String(file.name || 'libro').slice(0, 160),
    kind: isPdf ? 'pdf' : kindOf(file.name),
    pages: raw.pages,
    parser: raw.parser,
    mode: split.mode,
    truncated: split.truncated || total > LIM.BOOK_TEXT_MAX,
    chapters: split.chapters
  };
}
/* introduzione pubblicabile di un capitolo: i primi paragrafi fino a INTRO_MAX caratteri */
function chapterIntro(text, max = LIM.INTRO_MAX) {
  const paragraphs = String(text || '').split('\n\n');
  let out = '';
  for (const p of paragraphs) {
    if (out && out.length + p.length + 2 > max) break;
    out = out ? out + '\n\n' + p : p;
  }
  if (out.length > max) {
    const cut = out.lastIndexOf('. ', max);
    out = out.slice(0, cut > max / 3 ? cut + 1 : max).trim() + (cut > max / 3 ? '' : '…');
  }
  return out;
}
const pageLabel = scene => (scene && scene.pageStart ? (scene.pageEnd > scene.pageStart ? `Pag. ${scene.pageStart}-${scene.pageEnd}` : `Pag. ${scene.pageStart}`) : '');
function bookModule(book, title) {
  const name = String(title || '').trim() || String(book.name || '').replace(/\.[a-z0-9]{1,8}$/i, '').replace(/[_-]+/g, ' ').trim() || 'Il mio Libro';
  const scenes = book.chapters.map((chapter, i) => ({
    id: 'cap' + (i + 1),
    title: chapter.title || `Capitolo ${i + 1}`,
    readAloud: chapterIntro(chapter.text),
    dmNotes: '',
    npcs: [],
    advanceCondition: '',
    nextSceneId: '',
    encounter: null,
    quickActions: [],
    text: chapter.text,
    pageStart: chapter.pageStart,
    pageEnd: chapter.pageEnd
  }));
  return Core.cleanScriptModule({
    id: 'libro',
    custom: true,
    title: name,
    subtitle: book.kind === 'pdf' ? `PDF di ${book.pages} pagine` : 'Libro di testo',
    tone: 'Dal libro',
    category: 'Libro / PDF',
    synopsis: `Libro «${name}»: ${scenes.length} capitoli${book.pages && book.kind === 'pdf' ? `, ${book.pages} pagine` : ''}.`,
    book: { name: book.name, kind: book.kind, pages: book.pages, parser: book.parser },
    scenes
  });
}

/* ----- esportazione nel namespace ----- */
Object.assign(Engine, { loadPdfLib, readBook, parseSimplePdf, textLines, splitBook, bookModule, chapterIntro, pageLabel });
})(window.Cronache);

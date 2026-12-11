// Confronto 1:1 delle dichiarazioni e istruzioni top-level tra originale e moduli.
// uso: node compare_js.js <orig.js> <projectDir> <index.html>  → JSON report
const fs = require('fs'), path = require('path');
const acorn = require('acorn');
const { extract } = require('./jsdecl');

const [origFile, projDir, indexFile] = process.argv.slice(2);
const LAYERS = new Set(['Core', 'Data', 'Engine', 'Media', 'AI', 'UI', 'Events', 'C', 'Cronache']);

function tokens(src) {
  const out = [];
  try {
    for (const t of acorn.tokenizer(src, { ecmaVersion: 'latest', allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true })) {
      if (t.type.label === 'eof') break;
      let v = t.value !== undefined && t.value !== null ? String(t.value) : t.type.label;
      if (t.type.label === 'template') v = 'T:' + t.value;
      else if (t.type.label === 'string') v = 'S:' + t.value;
      else if (t.type.label === 'regexp') v = 'R:' + t.value.pattern + '/' + t.value.flags;
      out.push(v);
    }
  } catch (e) { out.push('<<TOKENIZE_ERROR ' + e.message + '>>'); }
  return out;
}
// rimuove i qualificatori di namespace: Layer . name  → name ; window . Cronache . Layer . name → name
function stripNs(tok) {
  const out = [];
  for (let i = 0; i < tok.length; i++) {
    if (tok[i] === 'window' && tok[i + 1] === '.' && tok[i + 2] === 'Cronache') { i += 2; if (tok[i + 1] === '.') i++; continue; }
    if (LAYERS.has(tok[i]) && tok[i + 1] === '.' && out[out.length - 1] !== '.') { i++; continue; }
    out.push(tok[i]);
  }
  return out;
}
// trasformazione dichiarata: AppBus (EventTarget) → Cronache.Events
function busNorm(tok) {
  const t = tok.join(' ')
    .replace(/AppBus \. dispatchEvent \( new Event \( (S:\w+) \) \)/g, 'emit ( $1 )')
    .replace(/AppBus \. addEventListener \(/g, 'on (');
  return t;
}
const norm = src => busNorm(stripNs(tokens(src)));

// file del progetto nell'ordine di index.html
const html = fs.readFileSync(indexFile, 'utf8');
const scripts = [...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map(m => m[1]).filter(s => !/^https?:/.test(s));
const proj = { decls: new Map(), stmts: [], perFile: {} };
for (const rel of scripts) {
  const code = fs.readFileSync(path.join(projDir, rel), 'utf8');
  const { decls, others } = extract(code, true);
  proj.perFile[rel] = { decls: decls.length, others: others.length };
  for (const d of decls) {
    if (d.destructFrom) continue; // import dal namespace
    if (!proj.decls.has(d.name)) proj.decls.set(d.name, []);
    proj.decls.get(d.name).push({ ...d, file: rel });
  }
  for (const o of others) {
    if (/^Object\.(assign|defineProperty)\s*\(\s*(Core|Data|Engine|Media|AI|UI)\b/.test(o.src)) continue; // export
    if (o.src.trim() === "'use strict';") continue;
    proj.stmts.push({ ...o, file: rel, n: norm(o.src) });
  }
}

const origCode = fs.readFileSync(origFile, 'utf8');
const orig = extract(origCode, false);

function firstDiff(a, b) {
  const A = a.split(' '), B = b.split(' ');
  let i = 0; while (i < A.length && i < B.length && A[i] === B[i]) i++;
  return { at: i, orig: A.slice(Math.max(0, i - 8), i + 12).join(' '), proj: B.slice(Math.max(0, i - 8), i + 12).join(' '), lenOrig: A.length, lenProj: B.length };
}

const report = { missing: [], different: [], duplicates: [], identical: 0, stmtMissing: [], stmtIdentical: 0, extraProjDecls: [], placeholders: [] };
const origNames = new Set();
const seenSrc = new Set();
for (const d of orig.decls) {
  origNames.add(d.name);
  const p = proj.decls.get(d.name);
  if (!p) { report.missing.push({ name: d.name, kind: d.kind, line: d.line }); continue; }
  if (p.length > 1) report.duplicates.push({ name: d.name, files: p.map(x => x.file) });
  const no = norm(d.src), np = norm(p[0].src);
  if (no === np) report.identical++;
  else report.different.push({ name: d.name, kind: d.kind, origLine: d.line, file: p[0].file, projLine: p[0].line, diff: firstDiff(no, np) });
}
for (const [name, arr] of proj.decls) if (!origNames.has(name)) report.extraProjDecls.push({ name, file: arr[0].file, line: arr[0].line, kind: arr[0].kind, src: arr[0].src.slice(0, 200) });

// istruzioni top-level: confronto per testo normalizzato (multiinsieme)
const pool = new Map();
for (const s of proj.stmts) pool.set(s.n, (pool.get(s.n) || 0) + 1);
for (const o of orig.others) {
  const n = norm(o.src);
  if (o.src.trim() === "'use strict';") continue;
  if (pool.get(n) > 0) { pool.set(n, pool.get(n) - 1); report.stmtIdentical++; }
  else report.stmtMissing.push({ line: o.line, src: o.src.slice(0, 160).replace(/\s+/g, ' '), n });
}
report.stmtExtraProj = proj.stmts.filter(s => { if (pool.get(s.n) > 0) { pool.set(s.n, pool.get(s.n) - 1); return true; } return false; })
  .map(s => ({ file: s.file, line: s.line, src: s.src.slice(0, 160).replace(/\s+/g, ' ') }));

// segnaposto / corpi vuoti
for (const rel of scripts) {
  const code = fs.readFileSync(path.join(projDir, rel), 'utf8');
  code.split('\n').forEach((l0, i) => {
    const l = l0.replace(/placeholder\s*=|\.placeholder\b/gi, '');
    if (/\b(TODO|FIXME|XXX|PLACEHOLDER|segnaposto)\b|\/\/\s*\.\.\.|\/\*\s*\.\.\.\s*\*\/|resto (del|invariato)|come nell'originale|omess[oi]/i.test(l))
      report.placeholders.push({ file: rel, line: i + 1, text: l.trim().slice(0, 140) });
  });
}
for (const [name, arr] of proj.decls) for (const d of arr) {
  if (/(=>|\))\s*\{\s*\}\s*;?$/.test(d.src.replace(/\s+/g, ' ')) && /fn|function/.test(d.kind)) {
    const o = orig.decls.find(x => x.name === name);
    if (!o || norm(o.src) !== norm(d.src)) report.placeholders.push({ file: d.file, line: d.line, text: 'corpo vuoto: ' + name });
  }
}
report.counts = { origDecls: orig.decls.length, origStmts: orig.others.length - 1, projDecls: [...proj.decls.values()].reduce((a, b) => a + b.length, 0), projStmts: proj.stmts.length, perFile: proj.perFile };
// VoceBardo: le costanti TTS sono state spostate in data/providers.js (Data.TTS)
{
  const TTS = ['PRESETS', 'ENGINES', 'GEM_MODELS', 'EL_MODEL', 'EL_DEFAULT_VOICES', 'MERGE_MAX', 'MIN_LEN', 'SAMPLE'];
  const vo = orig.decls.find(d => d.name === 'VoceBardo');
  const vp = proj.decls.get('VoceBardo') && proj.decls.get('VoceBardo')[0];
  const PFX = 'const '; const ast = acorn.parse(PFX + vo.src, { ecmaVersion: 'latest' });
  const fnBody = ast.body[0].declarations[0].init.callee.body.body;
  const origConsts = {}; let src2 = vo.src; const cuts = [];
  for (const st of fnBody) if (st.type === 'VariableDeclaration') {
    const names = st.declarations.map(d => d.id.name);
    if (names.every(n => TTS.includes(n))) { st.declarations.forEach(d => (origConsts[d.id.name] = vo.src.slice(d.start - PFX.length, d.end - PFX.length))); cuts.push([st.start - PFX.length, st.end - PFX.length]); }
  }
  for (const [a, b] of cuts.reverse()) src2 = src2.slice(0, a) + src2.slice(b);
  const p2 = vp.src.replace(/const \{ PRESETS, ENGINES, GEM_MODELS, EL_MODEL, EL_DEFAULT_VOICES, MERGE_MAX, MIN_LEN, SAMPLE \} = Data\.TTS;/, '');
  const ttsCheck = TTS.map(n => {
    const p = proj.decls.get(n); const ok = !!p && !!origConsts[n] && norm(p[0].src) === norm(origConsts[n]);
    return { name: n, ok, file: p && p[0].file };
  });
  report.ttsConstants = ttsCheck;
  report.voceBardoAfterMove = norm(src2) === norm(p2);
  // riclassifica le differenze dichiarate
  report.extraProjDecls = report.extraProjDecls.filter(d => !(TTS.includes(d.name) && ttsCheck.find(t => t.name === d.name).ok) && !['listeners', 'Events', 'existing'].includes(d.name));
}
report.different = report.different.filter(d => !(d.name === 'VoceBardo' && report.voceBardoAfterMove));
report.missing = report.missing.filter(m => m.name !== 'AppBus'); // sostituito da Cronache.Events (namespace.js)
report.stmtExtraProj = report.stmtExtraProj.filter(s => !/^(global\.Cronache = |Object\.assign\(C\.Data|C\.Data\.TTS = )/.test(s.src));
report.placeholders = report.placeholders.filter(p => !/placeholder=|\.placeholder\b|segnaposto della sintassi|NON VEDONO I TAG|tutti i PNG incontrati/.test(p.text));
process.stdout.write(JSON.stringify(report, null, 1));

// Analisi statica del namespace window.Cronache e dell'ordine degli script.
// uso: node ns_check.js <projectDir>  → JSON
const fs = require('fs'), path = require('path');
const acorn = require('acorn'), walk = require('acorn-walk');
const { bodyOf, patternNames } = require('./jsdecl');
const LAYERS = ['Core', 'Data', 'Engine', 'Media', 'AI', 'UI', 'Net', 'Events'];
const projDir = process.argv[2];
const html = fs.readFileSync(path.join(projDir, 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map(m => m[1]).filter(s => !/^https?:|^\/\/|^vendor\//.test(s));

const layerOf = node => {
  // Core | C.Core | window.Cronache.Core | Cronache.Core
  if (node.type === 'Identifier' && LAYERS.includes(node.name)) return node.name;
  if (node.type === 'MemberExpression' && !node.computed && LAYERS.includes(node.property.name)) {
    const o = node.object;
    if ((o.type === 'Identifier' && (o.name === 'C' || o.name === 'Cronache')) ||
        (o.type === 'MemberExpression' && o.property.name === 'Cronache')) return node.property.name;
  }
  return null;
};

const exported = {};          // 'Core.game' → {file, idx, mutable}
const issues = [];
const fileInfo = [];
const runtimeUses = [];       // {key, file, line, loadTime}
const loadTimeImports = [];
const mutableDestructured = [];

scripts.forEach((rel, idx) => {
  const code = fs.readFileSync(path.join(projDir, rel), 'utf8');
  const ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script', locations: true });
  const body = bodyOf(ast, true);
  const exportsHere = [];
  // 1) export: Object.assign(Layer, {...}), Object.defineProperty(Layer,'k',..), Layer.k = ...
  walk.full(ast, node => {
    if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression' && node.callee.object.name === 'Object') {
      const m = node.callee.property.name, L = node.arguments[0] && layerOf(node.arguments[0]);
      if (!L) return;
      if (m === 'assign' && node.arguments[1]?.type === 'ObjectExpression')
        node.arguments[1].properties.forEach(p => p.key && exportsHere.push({ key: L + '.' + (p.key.name ?? p.key.value), mutable: false }));
      if (m === 'defineProperty' && node.arguments[1]?.type === 'Literal') exportsHere.push({ key: L + '.' + node.arguments[1].value, mutable: true });
    }
  });
  walk.ancestor(ast, {
    AssignmentExpression(node, anc) {
      if (node.left.type !== 'MemberExpression' || node.left.computed) return;
      const L = layerOf(node.left.object);
      const fnDepth = anc.filter(a => /Function/.test(a.type)).length;
      if (L && fnDepth <= 1) exportsHere.push({ key: L + '.' + node.left.property.name, mutable: false, viaAssign: true, line: node.loc.start.line });
    }
  });
  // 2) import a livello di caricamento: const { a, b } = Layer  (top-level dell'IIFE o di qualunque blocco eseguito al load)
  const importsHere = [];
  const visitDecls = (stmts, depthFn) => {
    for (const st of stmts) if (st.type === 'VariableDeclaration') for (const d of st.declarations) {
      if (d.id.type === 'ObjectPattern' && d.init) {
        let L = layerOf(d.init), sub = '';
        if (!L && d.init.type === 'MemberExpression' && layerOf(d.init.object)) { L = layerOf(d.init.object); sub = '.' + d.init.property.name; }
        if (L) d.id.properties.forEach(p => { if (p.type === 'Property') importsHere.push({ key: L + sub + '.' + (p.key.name ?? p.key.value), local: p.value.name ?? p.value.left?.name, line: d.loc.start.line, loadTime: !depthFn }); });
      }
    }
  };
  visitDecls(body, false);
  // destrutturazioni dentro funzioni (es. VoceBardo IIFE interna): valutate quando la funzione gira
  walk.ancestor(ast, {
    VariableDeclaration(node, anc) {
      const fnDepth = anc.filter(a => /Function/.test(a.type)).length; // 1 = IIFE del modulo
      if (fnDepth >= 2) visitDecls([node], true);
    }
  });
  // l'IIFE interna invocata subito (es. const VoceBardo = (() => {...})()) gira al load: marcala come load-time
  // 3) usi Layer.x  con indicazione load-time (nessuna funzione tra l'uso e l'IIFE del modulo, oppure IIFE immediate)
  walk.ancestor(ast, {
    MemberExpression(node, anc) {
      if (node.computed) return;
      const L = layerOf(node.object);
      if (!L || L === 'Events') return;
      const parent = anc[anc.length - 2];
      // escludi target di export (Layer.x = ...) e Object.assign
      if (parent && parent.type === 'AssignmentExpression' && parent.left === node) return;
      const fns = anc.filter(a => /Function/.test(a.type));
      // una funzione conta come "differita" se non è invocata immediatamente
      const deferred = fns.slice(1).some(fn => {
        const i = anc.indexOf(fn), p = anc[i - 1];
        return !(p && p.type === 'CallExpression' && p.callee === fn);
      });
      runtimeUses.push({ key: L + '.' + node.property.name, file: rel, line: node.loc.start.line, loadTime: !deferred });
    }
  });
  fileInfo.push({ file: rel, idx, exports: exportsHere.map(e => e.key), imports: importsHere });
  // verifica import vs export precedenti
  for (const im of importsHere) {
    const ex = exported[im.key];
    // gruppi di costanti pubblicati come un unico oggetto (Data.TTS, Data.COMPENDIUM…): basta che il gruppo sia già definito
    const group = im.key.split('.').length === 3 ? im.key.split('.').slice(0, 2).join('.') : null;
    if (group && !ex) { if (!exported[group]) issues.push({ type: 'import-prima-della-definizione', ...im, file: rel }); continue; }
    if (im.loadTime) {
      if (!ex) issues.push({ type: exportsHere.some(e => e.key === im.key) ? 'import-dallo-stesso-file' : 'import-prima-della-definizione', ...im, file: rel, definedIn: null });
      else if (ex.mutable) mutableDestructured.push({ ...im, file: rel, definedIn: ex.file });
    }
  }
  for (const e of exportsHere) {
    if (exported[e.key] && !e.viaAssign) issues.push({ type: 'export-duplicato', key: e.key, file: rel, first: exported[e.key].file });
    if (!exported[e.key]) exported[e.key] = { file: rel, idx, mutable: e.mutable };
  }
  if (exportsHere.some(e => e.key === 'Data.TTS' || e.key.startsWith('Data.'))) {}
});
// usi load-time: devono essere definiti in un file precedente (o nello stesso, ma prima: segnalato come avviso)
for (const u of runtimeUses) {
  const ex = exported[u.key];
  if (!ex) issues.push({ type: 'proprieta-inesistente', ...u });
  else if (u.loadTime && ex.idx > scripts.indexOf(u.file)) issues.push({ type: 'uso-al-caricamento-prima-della-definizione', ...u, definedIn: ex.file });
}
process.stdout.write(JSON.stringify({ scripts, issues, mutableDestructured, exportCount: Object.keys(exported).length, runtimeUses: runtimeUses.length, loadTimeUses: runtimeUses.filter(u => u.loadTime).length, exported }, null, 1));

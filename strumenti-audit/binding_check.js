// Verifica dei binding mutabili:
//  (1) ogni `let` top-level di un modulo che viene riassegnato ed è esportato deve esserlo con getter/setter (defineProperty), non per valore
//  (2) nessuna destrutturazione (anche dentro funzioni) di una proprietà esportata come mutabile
// uso: node binding_check.js <projectDir>
const fs = require('fs'), path = require('path');
const acorn = require('acorn'), walk = require('acorn-walk');
const { bodyOf, patternNames } = require('./jsdecl');
const dir = process.argv[2];
const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map(m => m[1]).filter(s => !s.startsWith('vendor/'));
const LAYERS = ['Core', 'Data', 'Engine', 'Media', 'AI', 'UI', 'Net'];
const issues = [], mutableKeys = new Set(), info = [];
const parsed = scripts.map(rel => ({ rel, code: fs.readFileSync(path.join(dir, rel), 'utf8') })).map(x => ({ ...x, ast: acorn.parse(x.code, { ecmaVersion: 'latest', sourceType: 'script', locations: true }) }));
for (const { rel, ast } of parsed) {
  const body = bodyOf(ast, true);
  const lets = new Set();
  for (const st of body) if (st.type === 'VariableDeclaration' && st.kind === 'let') st.declarations.forEach(d => { const n = []; patternNames(d.id, n); n.forEach(x => lets.add(x)); });
  const reassigned = new Set();
  walk.full(ast, n => {
    if (n.type === 'AssignmentExpression' && n.left.type === 'Identifier' && lets.has(n.left.name)) reassigned.add(n.left.name);
    if (n.type === 'UpdateExpression' && n.argument.type === 'Identifier' && lets.has(n.argument.name)) reassigned.add(n.argument.name);
  });
  const byValue = new Map(), byAccessor = new Set();
  walk.full(ast, n => {
    if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && n.callee.object.name === 'Object') {
      const a0 = n.arguments[0]; const L = a0 && (a0.name || (a0.property && a0.property.name));
      if (!LAYERS.includes(L)) return;
      if (n.callee.property.name === 'assign') n.arguments[1].properties.forEach(p => { const v = p.value; if (v && v.type === 'Identifier') byValue.set(v.name, L + '.' + (p.key.name ?? p.key.value)); });
      if (n.callee.property.name === 'defineProperty') { byAccessor.add(n.arguments[1].value); mutableKeys.add(L + '.' + n.arguments[1].value); }
    }
  });
  for (const name of reassigned) {
    if (byValue.has(name)) issues.push({ file: rel, problem: `let "${name}" riassegnata ma esportata per valore (${byValue.get(name)}): gli altri moduli vedrebbero un valore vecchio` });
  }
  info.push({ file: rel, letTopLevel: lets.size, reassigned: reassigned.size, accessors: byAccessor.size });
}
for (const { rel, ast } of parsed) {
  walk.full(ast, n => {
    if (n.type !== 'VariableDeclarator' || n.id.type !== 'ObjectPattern' || !n.init) return;
    const L = n.init.name || (n.init.property && n.init.property.name);
    if (!LAYERS.includes(L)) return;
    n.id.properties.forEach(p => { const k = L + '.' + (p.key && (p.key.name ?? p.key.value)); if (mutableKeys.has(k)) issues.push({ file: rel, line: n.loc.start.line, problem: `destrutturazione di un binding mutabile ${k}: copia statica del valore` }); });
  });
}
process.stdout.write(JSON.stringify({ issues, mutableKeys: [...mutableKeys], info }, null, 1));

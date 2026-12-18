// Portabilità: niente import/export ES6, niente import(), niente percorsi assoluti "/...", niente fetch di file locali.
// uso: node portability.js <projectDir>
const fs = require('fs'), path = require('path');
const acorn = require('acorn'), walk = require('acorn-walk');
const dir = process.argv[2];
const issues = [], info = { jsFiles: 0, cssFiles: 0, fetchCalls: [] };
const files = [];
(function rec(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); fs.statSync(p).isDirectory() ? rec(p) : files.push(p); } })(dir);
const rel = p => path.relative(dir, p);
const isLocal = v => typeof v === 'string' && !/^(https?:|data:|blob:|mailto:|#|about:)/i.test(v) && v.trim() !== '';
// librerie di terzi copiate in vendor/ (PeerJS, PDF.js): non sono codice del progetto e contengono rami mai usati qui
// (Node, XMLHttpRequest, Worker); devono solo restare script classici, senza import/export
const isVendor = f => rel(f).split(path.sep)[0] === 'vendor';
info.vendor = [];
for (const f of files.filter(f => isVendor(f) && f.endsWith('.js'))) {
  try { acorn.parse(fs.readFileSync(f, 'utf8'), { ecmaVersion: 'latest', sourceType: 'script' }); info.vendor.push(rel(f)); }
  catch (e) { issues.push({ file: rel(f), problem: 'libreria in vendor/ non analizzabile come script classico: ' + e.message }); }
}
for (const f of files.filter(f => !isVendor(f))) {
  const code = fs.readFileSync(f, 'utf8');
  if (f.endsWith('.js')) {
    info.jsFiles++;
    let ast;
    try { ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script', locations: true }); }
    catch (e) { issues.push({ file: rel(f), problem: 'non analizzabile come script classico (import/export?) : ' + e.message }); continue; }
    walk.full(ast, n => {
      if (n.type === 'ImportExpression') issues.push({ file: rel(f), line: n.loc.start.line, problem: 'import() dinamico' });
      if (n.type === 'CallExpression') {
        const name = n.callee.type === 'Identifier' ? n.callee.name : n.callee.type === 'MemberExpression' && !n.callee.computed ? n.callee.property.name : '';
        if (['fetch', 'importScripts'].includes(name) || (n.callee.type === 'NewExpression')) {
          const a = n.arguments[0];
          const lit = a && (a.type === 'Literal' ? a.value : a.type === 'TemplateLiteral' ? a.quasis[0].value.cooked : null);
          info.fetchCalls.push({ file: rel(f), line: n.loc.start.line, arg: lit !== null && lit !== undefined ? lit.slice(0, 60) : code.slice(a.start, a.end).slice(0, 60) });
          if (name === 'importScripts' || (lit !== null && lit !== undefined && isLocal(lit) && !/^\$\{/.test(lit) && lit !== '')) issues.push({ file: rel(f), line: n.loc.start.line, problem: name + ' verso risorsa locale: ' + lit });
        }
      }
      if (n.type === 'NewExpression' && n.callee.name === 'XMLHttpRequest') issues.push({ file: rel(f), line: n.loc.start.line, problem: 'XMLHttpRequest' });
      if (n.type === 'NewExpression' && n.callee.name === 'Worker') issues.push({ file: rel(f), line: n.loc.start.line, problem: 'Worker (file:// non supportato)' });
    });
  }
  if (f.endsWith('.css')) {
    info.cssFiles++;
    // url() locale ammesso solo relativo e verso un file esistente (font in assets/fonts/, Fase 11D); mai assoluto
    for (const m of code.replace(/url\(\s*(["'])data:[\s\S]*?\1\s*\)/g, '').matchAll(/url\(\s*['"]?([^'")]+)/g)) {
      if (!isLocal(m[1])) continue;
      if (m[1].startsWith('/')) issues.push({ file: rel(f), problem: 'url() locale: ' + m[1] + ' (ASSOLUTO)' });
      else if (!fs.existsSync(path.join(path.dirname(f), m[1].split(/[?#]/)[0]))) issues.push({ file: rel(f), problem: 'url() verso file inesistente: ' + m[1] });
    }
    for (const m of code.matchAll(/@import\s+([^;]+)/g)) issues.push({ file: rel(f), problem: '@import ' + m[1] });
  }
  if (f.endsWith('.html')) {
    for (const m of code.matchAll(/\b(src|href|action|poster)\s*=\s*["']([^"']+)["']/g)) {
      if (m[2].startsWith('/') ) issues.push({ file: rel(f), problem: `percorso assoluto ${m[1]}="${m[2]}"` });
      if (isLocal(m[2]) && !fs.existsSync(path.join(dir, m[2]))) issues.push({ file: rel(f), problem: `file inesistente ${m[1]}="${m[2]}"` });
    }
    if (/type\s*=\s*["']module["']/.test(code)) issues.push({ file: rel(f), problem: 'script type="module"' });
    if (/<base\s/i.test(code)) issues.push({ file: rel(f), problem: '<base> presente' });
  }
}
// riferimenti a percorsi assoluti dentro le stringhe JS che finiscono in src/href
for (const f of files.filter(f => f.endsWith('.js') && !isVendor(f))) {
  const code = fs.readFileSync(f, 'utf8');
  for (const m of code.matchAll(/\b(src|href)\s*=\s*\\?["'](\/[^/"'][^"']*)/g)) issues.push({ file: rel(f), problem: 'percorso assoluto in template: ' + m[2] });
  for (const m of code.matchAll(/\.(src|href)\s*=\s*['"`](\/[^/][^'"`]*)/g)) issues.push({ file: rel(f), problem: 'percorso assoluto assegnato: ' + m[2] });
}
process.stdout.write(JSON.stringify({ issues, info }, null, 1));

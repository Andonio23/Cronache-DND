// Confronto CSS: originale vs concatenazione dei file del progetto nell'ordine dei <link>.
// uso: node compare_css.js <orig.css> <file1.css> <file2.css> ...
const fs = require('fs');
const csstree = require('css-tree');
const [origFile, ...files] = process.argv.slice(2);

function items(code, label) {
  const ast = csstree.parse(code, { positions: true, parseValue: false, parseCustomProperty: false });
  const out = [];
  const errs = [];
  const visit = (list, ctx) => {
    list.forEach(node => {
      if (node.type === 'Rule') {
        const sel = csstree.generate(node.prelude);
        const decls = [];
        node.block.children.forEach(d => { if (d.type === 'Declaration') decls.push(d.property + ':' + csstree.generate(d.value).replace(/\s+/g, ' ').trim() + (d.important ? '!important' : '')); });
        out.push({ ctx, sel, decls, key: ctx + ' ' + sel + ' {' + decls.join(';') + '}', file: label, line: node.loc && node.loc.start.line });
      } else if (node.type === 'Atrule') {
        const pre = '@' + node.name + ' ' + (node.prelude ? csstree.generate(node.prelude) : '');
        if (node.name === 'keyframes' || node.name === 'font-face') {
          out.push({ ctx, sel: pre, decls: [csstree.generate(node.block)], key: ctx + ' ' + pre + csstree.generate(node.block).replace(/\s+/g, ' '), file: label, line: node.loc && node.loc.start.line, at: node.name });
        } else if (node.block) visit(node.block.children, ctx + ' ' + pre);
        else out.push({ ctx, sel: pre, decls: [], key: ctx + ' ' + pre, file: label, line: node.loc && node.loc.start.line, at: node.name });
      }
    });
  };
  visit(ast.children, '');
  return out;
}
const O = items(fs.readFileSync(origFile, 'utf8'), 'orig');
let P = [];
for (const f of files) P = P.concat(items(fs.readFileSync(f, 'utf8'), f.split('/').pop()));

const res = {};
const multiset = arr => arr.reduce((m, x) => m.set(x.key, (m.get(x.key) || 0) + 1), new Map());
const mo = multiset(O), mp = multiset(P);
res.origRules = O.length; res.projRules = P.length;
res.missing = [...mo].filter(([k, n]) => (mp.get(k) || 0) < n).map(([k]) => k.slice(0, 220));
res.extra = [...mp].filter(([k, n]) => (mo.get(k) || 0) < n).map(([k]) => k.slice(0, 220));
res.sameOrder = O.length === P.length && O.every((x, i) => x.key === P[i].key);
// prima divergenza d'ordine
if (!res.sameOrder) { let i = 0; while (i < O.length && i < P.length && O[i].key === P[i].key) i++; res.firstOrderDiff = { i, orig: O[i] && O[i].key.slice(0, 160), proj: P[i] && (P[i].file + ': ' + P[i].key.slice(0, 160)) }; }
function spec(sel) {
  let s = sel.replace(/::?(before|after|placeholder|marker|selection|backdrop|first-line|first-letter|-webkit-[\w-]+|-moz-[\w-]+)/g, ' PE ');
  let inner = '';
  s = s.replace(/:(not|is|has)\(([^()]*)\)/g, (m, f, arg) => { inner += ' ' + arg.split(',')[0]; return ''; });
  s = s.replace(/:where\([^()]*\)/g, '');
  s += inner;
  const ids = (s.match(/#[\w-]+/g) || []).length;
  const cls = (s.match(/\.[\w-]+|\[[^\]]*\]|:[\w-]+(\([^)]*\))?/g) || []).length;
  const typ = (s.replace(/\[[^\]]*\]|"[^"]*"/g, '').match(/(^|[\s>+~(])([a-zA-Z][\w-]*)/g) || []).length + (s.match(/ PE /g) || []).length;
  return ids * 10000 + cls * 100 + typ;
}
const pe = sel => (sel.match(/::?(before|after|placeholder|marker|selection|backdrop)/) || [''])[0].replace(/^:+/, '');
// inversioni d'ordine che possono cambiare la cascata
{
  const posP = new Map(); P.forEach((x, i) => { if (!posP.has(x.key)) posP.set(x.key, i); });
  const subj = sel => sel.split(',').map(s => { const last = s.trim().split(/[\s>+~]+/).pop(); return (last.match(/[#.]?[\w-]+/g) || []).filter(t => !t.startsWith(':')); });
  const props = x => new Set(x.decls.map(d => d.split(':')[0]));
  const conflicts = [];
  for (let i = 0; i < O.length; i++) for (let j = i + 1; j < O.length; j++) {
    const a = O[i], b = O[j];
    if (a.at || b.at) continue;
    if (!(posP.get(a.key) > posP.get(b.key))) continue;
    const pa = props(a), shared = [...props(b)].filter(p => [...pa].some(q => q === p || q.startsWith(p + '-') || p.startsWith(q + '-')));
    if (!shared.length) continue;
    // specificità: conta solo il caso a parità (altrimenti l'ordine non decide)
    const eq = a.sel.split(',').some(x => b.sel.split(',').some(y => spec(x) === spec(y) && pe(x) === pe(y)));
    if (!eq) continue;
    conflicts.push({ a: a.ctx + ' ' + a.sel, b: b.ctx + ' ' + b.sel, shared, fileA: P[posP.get(a.key)].file, fileB: P[posP.get(b.key)].file });
  }
  res.orderConflicts = conflicts;
  // conta inversioni totali
  let inv = 0; for (let i = 1; i < O.length; i++) if (posP.get(O[i].key) < posP.get(O[i-1].key)) inv++;
  res.orderBreaks = inv;
}
// inventari specifici
const vars = code => new Set([...code.matchAll(/(--[\w-]+)\s*:/g)].map(m => m[1]));
const oc = fs.readFileSync(origFile, 'utf8'), pc = files.map(f => fs.readFileSync(f, 'utf8')).join('\n');
const kf = c => [...c.matchAll(/@keyframes\s+([\w-]+)/g)].map(m => m[1]);
const mq = c => [...c.matchAll(/@media\s*([^{]+)\{/g)].map(m => m[1].trim().replace(/\s+/g, ' '));
const cmp = (a, b) => ({ orig: a.length, proj: b.length, missing: [...new Set(a)].filter(x => !b.includes(x)), extra: [...new Set(b)].filter(x => !a.includes(x)) });
res.keyframes = cmp(kf(oc), kf(pc));
res.media = cmp(mq(oc), mq(pc));
res.variables = cmp([...vars(oc)], [...vars(pc)]);
res.mediaCount = { orig: mq(oc).length, proj: mq(pc).length };
res.perFile = files.map(f => ({ file: f.split('/').pop(), rules: P.filter(x => x.file === f.split('/').pop()).length }));
process.stdout.write(JSON.stringify(res, null, 1));

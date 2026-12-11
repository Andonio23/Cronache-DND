// Estrae le dichiarazioni top-level (originale) o top-level dell'IIFE (moduli) con il testo sorgente.
// uso: node jsdecl.js <file.js> [--iife]   → JSON su stdout
const fs = require('fs');
const acorn = require('acorn');

function parse(code) {
  return acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script', locations: true, allowHashBang: true });
}

function bodyOf(ast, iife) {
  if (!iife) return ast.body;
  // cerca (function (C) { ... })(window.Cronache);
  for (const st of ast.body) {
    if (st.type === 'ExpressionStatement' && st.expression.type === 'CallExpression') {
      const cal = st.expression.callee;
      if (cal.type === 'FunctionExpression' || cal.type === 'ArrowFunctionExpression') return cal.body.body;
    }
  }
  return ast.body;
}

function patternNames(p, out) {
  if (!p) return;
  switch (p.type) {
    case 'Identifier': out.push(p.name); break;
    case 'ObjectPattern': p.properties.forEach(pr => patternNames(pr.type === 'RestElement' ? pr.argument : pr.value, out)); break;
    case 'ArrayPattern': p.elements.forEach(e => patternNames(e, out)); break;
    case 'AssignmentPattern': patternNames(p.left, out); break;
    case 'RestElement': patternNames(p.argument, out); break;
  }
}

function extract(code, iife) {
  const ast = parse(code);
  const decls = [];
  const others = [];
  for (const st of bodyOf(ast, iife)) {
    if (st.type === 'FunctionDeclaration') {
      decls.push({ name: st.id.name, kind: st.async ? 'async function' : 'function', start: st.start, end: st.end, line: st.loc.start.line, src: code.slice(st.start, st.end) });
    } else if (st.type === 'ClassDeclaration') {
      decls.push({ name: st.id.name, kind: 'class', start: st.start, end: st.end, line: st.loc.start.line, src: code.slice(st.start, st.end) });
    } else if (st.type === 'VariableDeclaration') {
      for (const d of st.declarations) {
        const names = [];
        patternNames(d.id, names);
        const init = d.init;
        let kind = st.kind;
        if (init && (init.type === 'ArrowFunctionExpression' || init.type === 'FunctionExpression')) kind += ' fn';
        else if (init && init.type === 'ClassExpression') kind += ' class';
        // il testo del singolo dichiaratore (senza la keyword)
        const src = code.slice(d.start, d.end);
        const destructFrom = d.id.type === 'ObjectPattern' && init && (init.type === 'Identifier' || init.type === 'MemberExpression') ? code.slice(init.start, init.end) : null;
        for (const n of names) decls.push({ name: n, kind, destructFrom, start: d.start, end: d.end, line: d.loc.start.line, src, isPattern: d.id.type !== 'Identifier' });
      }
    } else {
      others.push({ type: st.type, line: st.loc.start.line, src: code.slice(st.start, st.end) });
    }
  }
  return { decls, others };
}

if (require.main === module) {
  const file = process.argv[2];
  const iife = process.argv.includes('--iife');
  const code = fs.readFileSync(file, 'utf8');
  process.stdout.write(JSON.stringify(extract(code, iife)));
}
module.exports = { extract, parse, bodyOf, patternNames };

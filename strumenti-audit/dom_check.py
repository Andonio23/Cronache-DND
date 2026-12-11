#!/usr/bin/env python3
"""Integrità DOM: ogni selettore usato nei JS deve corrispondere a un elemento di index.html
o a markup creato dinamicamente (innerHTML/template/createElement/.id=).
uso: python3 -I dom_check.py <projectDir> [<orig.js> | -]
Senza l'originale (o con "-") salta il confronto dell'insieme dei selettori con il file unico."""
import os, re, sys, json
from html.parser import HTMLParser

proj = sys.argv[1]
origjs = sys.argv[2] if len(sys.argv) > 2 and sys.argv[2] != '-' else None
html = open(os.path.join(proj, 'index.html'), encoding='utf-8').read()

class P(HTMLParser):
    def __init__(s): super().__init__(); s.ids = set(); s.classes = set(); s.attrs = set(); s.tags = set(); s.handlers = []
    def handle_starttag(s, t, a):
        s.tags.add(t)
        for k, v in a:
            s.attrs.add(k)
            if k == 'id': s.ids.add(v)
            if k == 'class' and v: s.classes.update(v.split())
            if k.startswith('on'): s.handlers.append((t, k, v))
p = P(); p.feed(html)

scripts = [s for s in re.findall(r'<script[^>]*src="([^"]+)"', html) if not s.startswith('vendor/')]
js = {s: open(os.path.join(proj, s), encoding='utf-8').read() for s in scripts}
alljs = '\n'.join(js.values())

# markup dinamico: id="x", id='x', .id = 'x', class="a b ${..} c", classList.add('x'), className = 'x'
dyn_ids = set(re.findall(r'\bid=\\?["\']([\w-]+)', alljs)) | set(re.findall(r'\.id\s*=\s*[\'"`]([\w-]+)', alljs))
dyn_cls = set()
for m in re.findall(r'class=\\?["\']([^"\'<>]*)', alljs):
    dyn_cls.update(t for t in re.sub(r'\$\{[^}]*\}', ' ', m).split() if re.match(r'^[\w-]+$', t))
for m in re.findall(r'classList\.(?:add|toggle|replace|contains)\(([^)]*)\)', alljs):
    dyn_cls.update(re.findall(r'[\'"`]([\w-]+)[\'"`]', m))
for m in re.findall(r'className\s*[+]?=\s*([^;\n]+)', alljs):
    dyn_cls.update(re.findall(r'[\'"`]([\w\s-]+)[\'"`]', m) and ' '.join(re.findall(r'[\'"`]([\w\s-]+)[\'"`]', m)).split())
# tutte le stringhe/template che contengono class= anche via concatenazione
for m in re.findall(r'[\'"`]([\w\s-]*)[\'"`]\s*\+', alljs): pass
dyn_attrs = set(re.findall(r'\b(data-[\w-]+)(?=[=\s>])', alljs)) | set('data-' + re.sub(r'([A-Z])', lambda x: '-' + x.group(1).lower(), k) for k in re.findall(r'dataset\.(\w+)\s*=', alljs))
dyn_tags = set(re.findall(r'<([a-z][a-z0-9]*)[\s>]', alljs)) | set(re.findall(r'createElement\([\'"](\w+)', alljs))

ids = p.ids | dyn_ids
classes = p.classes | dyn_cls
attrs = p.attrs | dyn_attrs | {'data-' + a for a in []}
tags = p.tags | dyn_tags

def selectors(code):
    out = []
    for fn, arg in re.findall(r'(\$\$?|querySelector(?:All)?|closest|matches|getElementById)\(\s*([\'"`])', code):
        pass
    for m in re.finditer(r'(\$\$?|querySelector(?:All)?|closest|matches|getElementById)\(\s*([\'"])((?:(?!\2).)*)\2', code):
        out.append((m.group(1), m.group(3)))
    for m in re.finditer(r'(\$\$?|querySelector(?:All)?|closest|matches|getElementById)\(\s*`([^`$]*)`', code):
        out.append((m.group(1), m.group(2)))
    return out

problems = []
checked = 0
for f, code in js.items():
    for fn, sel in selectors(code):
        checked += 1
        if fn == 'getElementById':
            if sel not in ids: problems.append((f, fn, sel, 'id inesistente'))
            continue
        for part in re.split(r'\s*,\s*', sel):
            for i in re.findall(r'#([\w-]+)', part):
                if i not in ids: problems.append((f, fn, sel, 'id #' + i + ' inesistente'))
            for c in re.findall(r'\.([a-zA-Z_][\w-]*)', re.sub(r'\[[^\]]*\]|"[^"]*"', '', part)):
                if c not in classes: problems.append((f, fn, sel, 'classe .' + c + ' mai assegnata'))
            for a in re.findall(r'\[([\w-]+)', part):
                if a not in attrs and not a.startswith('aria-') and a not in ('hidden', 'open', 'disabled', 'type', 'href', 'name', 'role', 'value', 'checked', 'tabindex', 'title', 'for', 'src'):
                    problems.append((f, fn, sel, 'attributo [' + a + '] mai assegnato'))
# confronto con l'originale: stesso insieme di selettori
orig = open(origjs, encoding='utf-8').read() if origjs else alljs
so = sorted(s for _, s in selectors(orig)); sp = sorted(s for _, s in selectors(alljs))
from collections import Counter
co, cp = Counter(so), Counter(sp)
# handler inline in index.html
inline = []
for t, k, v in p.handlers:
    name = re.match(r'\s*([\w.]+)\s*\(', v or '')
    inline.append({'tag': t, 'attr': k, 'code': v, 'target': name.group(1) if name else None})
print(json.dumps({'selectors_checked': checked, 'ids_static': len(p.ids), 'ids_dynamic': len(dyn_ids - p.ids),
                  'problems': problems, 'selectors_missing_vs_orig': sorted((co - cp).elements()), 'selectors_extra_vs_orig': sorted((cp - co).elements()),
                  'inline_handlers': inline, 'inline_in_js_templates': re.findall(r'\son(?:click|change|input|load|error|submit|keydown)=\\?["\']', alljs)}, ensure_ascii=False, indent=1))

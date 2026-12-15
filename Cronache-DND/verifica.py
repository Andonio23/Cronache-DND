#!/usr/bin/env python3
"""Verifica automatica di Cronache-DND (eseguire: python3 verifica.py).
Controlli: (a) file referenziati da index.html esistenti; (b) sintassi JS (node --check);
(c) ogni id usato nei JS presente in index.html (o creato dai template JS);
(d) nessun import/export ES6 né type="module".
Le librerie di terzi in vendor/ caricate solo quando servono (PDF.js, Fase 9) sono «referenziate» se uno script
del progetto ne cita il percorso relativo ('vendor/…js'): devono esistere e passare node --check come le altre."""
import os, re, subprocess, sys, shutil
from html.parser import HTMLParser

ROOT = os.path.dirname(os.path.abspath(__file__))
INDEX = os.path.join(ROOT, 'index.html')
errors, warns = [], []

class P(HTMLParser):
    def __init__(s):
        super().__init__(); s.scripts = []; s.links = []; s.ids = set(); s.modules = []; s.inline = 0; s._in = False
    def handle_starttag(s, t, a):
        a = dict(a)
        if 'id' in a: s.ids.add(a['id'])
        if t == 'script':
            if a.get('src'): s.scripts.append(a['src'])
            else: s._in = True; s.inline += 1
            if a.get('type') == 'module': s.modules.append(a.get('src', '<inline>'))
        if t == 'link' and a.get('rel') == 'stylesheet': s.links.append(a['href'])
    def handle_endtag(s, t):
        if t == 'script': s._in = False

html = open(INDEX, encoding='utf-8').read()
p = P(); p.feed(html)

# (a) file referenziati
print('== (a) File referenziati da index.html')
local = [x for x in p.links + p.scripts if not re.match(r'^(https?:)?//', x)]
for ref in local:
    ok = os.path.isfile(os.path.join(ROOT, ref))
    print(('  OK   ' if ok else '  MANCA'), ref)
    if not ok: errors.append('file mancante: ' + ref)
print('  CSS locali: %d, script: %d, script inline: %d' % (len([l for l in p.links if l in local]), len(p.scripts), p.inline))
if p.inline: errors.append('script inline presenti in index.html')
# librerie in vendor/ caricate su richiesta: il percorso relativo compare in uno script del progetto
lazy = set()
for r in p.scripts:
    if r in local and not r.startswith('vendor/') and os.path.isfile(os.path.join(ROOT, r)):
        lazy.update(re.findall(r"""['"](vendor/[\w.-]+\.js)['"]""", open(os.path.join(ROOT, r), encoding='utf-8').read()))
for ref in sorted(lazy):
    ok = os.path.isfile(os.path.join(ROOT, ref))
    print(('  OK   ' if ok else '  MANCA'), ref, '(caricata su richiesta)')
    if not ok: errors.append('libreria caricata su richiesta mancante: ' + ref)
# tutti i file js/css/data della cartella devono essere referenziati
for d, _, fs in os.walk(ROOT):
    for f in fs:
        if f.endswith(('.js', '.css')) and f != 'verifica.py':
            rel = os.path.relpath(os.path.join(d, f), ROOT).replace(os.sep, '/')
            if rel not in local and rel not in lazy: errors.append('file non referenziato: ' + rel)

# (b) sintassi
print('== (b) Sintassi JavaScript')
js_files = [r for r in p.scripts if r in local]
node = shutil.which('node')
for r in js_files + sorted(x for x in lazy if os.path.isfile(os.path.join(ROOT, x))):
    path = os.path.join(ROOT, r)
    if node:
        res = subprocess.run([node, '--check', path], capture_output=True, text=True)
        ok = res.returncode == 0
        print(('  OK   ' if ok else '  ERRORE'), r)
        if not ok: errors.append('sintassi %s: %s' % (r, res.stderr.strip()[:300]))
    else:
        warns.append('node non trovato: controllo sintassi saltato'); break

# (c) id
print('== (c) Id invocati nei JS')
sel_patterns = [
    r"""(?:\$|\$\$|querySelector(?:All)?|closest|matches)\(\s*(['"`])([^'"`]*?)\1""",
]
used = {}
created = set()
for r in js_files:
    src = open(os.path.join(ROOT, r), encoding='utf-8').read()
    for m in re.finditer(r"""getElementById\(\s*['"]([\w-]+)['"]\s*\)""", src):
        used.setdefault(m.group(1), set()).add(r)
    for pat in sel_patterns:
        for m in re.finditer(pat, src):
            for idm in re.finditer(r'#([A-Za-z_][\w-]*)', m.group(2)):
                used.setdefault(idm.group(1), set()).add(r)
    # id creati dinamicamente nei template/stringhe/setAttribute
    for m in re.finditer(r"""\bid\s*=\s*\\?["']([\w-]+)""", src): created.add(m.group(1))
    for m in re.finditer(r"""\.id\s*=\s*['"]([\w-]+)['"]""", src): created.add(m.group(1))
    for m in re.finditer(r"""setAttribute\(\s*['"]id['"]\s*,\s*['"]([\w-]+)['"]""", src): created.add(m.group(1))
    for m in re.finditer(r"""id:\s*['"]([\w-]+)['"]""", src): created.add(m.group(1))
missing = {i: f for i, f in used.items() if i not in p.ids and i not in created}
dyn = sorted(i for i in used if i not in p.ids and i in created)
print('  id distinti usati nei JS: %d | presenti in index.html: %d | creati dai template JS: %d'
      % (len(used), len([i for i in used if i in p.ids]), len(dyn)))
if dyn: print('  (creati dinamicamente)', ', '.join(dyn))
for i, f in sorted(missing.items()):
    print('  MANCA #%s (usato in %s)' % (i, ', '.join(sorted(f))))
    errors.append('id mancante in index.html: #' + i)

# (d) ES modules
print('== (d) import/export ES6')
if p.modules: errors.append('type="module" in index.html: %s' % p.modules)
rx = re.compile(r'^\s*(import\s+[\w{*"\'].*|import\s*\(|export\s+(default|const|let|var|function|class|async|\{|\*))', re.M)
found = 0
for r in js_files:
    src = open(os.path.join(ROOT, r), encoding='utf-8').read()
    # ignora stringhe/commenti in modo grossolano: solo righe che iniziano con import/export a colonna 0
    for m in re.finditer(r'^(import\b|export\b)[^\n]*', src, re.M):
        found += 1; errors.append('%s: %s' % (r, m.group(0)[:80]))
print('  occorrenze trovate:', found)

print()
for w in warns: print('AVVISO:', w)
if errors:
    print('FALLITO -', len(errors), 'problemi:')
    for e in errors: print('  -', e)
    sys.exit(1)
print('TUTTO OK: file, sintassi, id, nessun import/export ES6.')

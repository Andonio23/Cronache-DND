#!/usr/bin/env python3
"""Restringe le inversioni d'ordine CSS (stessa specificità, proprietà in comune) a quelle in cui
i due selettori possono colpire LO STESSO elemento, in base alle combinazioni di classi realmente
presenti nel markup (index.html + template JS) e alle classi aggiunte dinamicamente (classList).
uso: python3 -I cascade_check.py <css.json> <projectDir>"""
import json, re, sys, os
from html.parser import HTMLParser
cssj, proj = sys.argv[1], sys.argv[2]
r = json.load(open(cssj))
html = open(os.path.join(proj, 'index.html'), encoding='utf-8').read()
js = '\n'.join(open(os.path.join(proj, s), encoding='utf-8').read() for s in re.findall(r'<script[^>]*src="([^"]+)"', html))

sigs = []  # (tag, id, set(classes), wildcard)
class P(HTMLParser):
    def handle_starttag(s, t, a):
        a = dict(a); sigs.append((t, a.get('id'), set((a.get('class') or '').split()), False))
P().feed(html)
sigs = [(t, i, c, set()) for (t, i, c, w) in sigs]
for m in re.finditer(r'<([a-z][a-z0-9]*)\b([^<>]*?)>', js):
    tag, attrs = m.group(1), m.group(2)
    cm = re.search(r'class=\\?["\']([^"\']*)', attrs)
    im = re.search(r'\bid=\\?["\']([\w-]+)', attrs)
    cls = cm.group(1) if cm else ''
    own = set()
    for e in re.findall(r'\$\{([^}]*)\}', cls): own.update(t for s in re.findall(r'[\'"`]([\w\s-]+)[\'"`]', e) for t in s.split())
    sigs.append((tag, im.group(1) if im else None, set(t for t in re.sub(r'\$\{[^}]*\}', ' ', cls).split() if re.match(r'^[\w-]+$', t)), own))
# classi possibili nei ${...} dei template (stringhe letterali dentro le espressioni)
tmpl_classes = set()
for m in re.finditer(r'class=\\?["\'][^"\']*', js):
    for e in re.findall(r'\$\{([^}]*)\}', m.group(0)):
        tmpl_classes.update(re.findall(r'[\'"`]([\w-]+)[\'"`]', e))
dyn = set()
# classi dinamiche con il loro destinatario reale (ricavato da classList/className nei JS)
sigs.extend([
  ('div', None, {'toast', 'out'}, {'ok', 'err', 'info', 'warn'}), ('button', None, {'tx'}, set()), ('div', None, {'tacts'}, set()), ('button', None, {'pri'}, set()),
  ('button', 'go', set(), {'stop', 'pri'}), ('div', None, {'m', 'nw', 'live'}, {'aside', 'dm'}),
  ('div', 'cbn', {'cbar'}, {'open', 'rx', 'flip'}), ('span', None, {'fl'}, {'d', 'h'}), ('div', 'edstat', {'edstat'}, {'bad', 'ok'}),
])
ADD = [({'toast'}, None, {'out'}), (set(), 'body', None), ({'hp'}, None, {'hit'}), ({'hp'}, None, {'heal'}), ({'hpr'}, None, {'hit'}), ({'hpr'}, None, {'heal'}),
       ({'kp'}, None, {'hit'}), ({'kp'}, None, {'heal'}), ({'die'}, None, {'tumble', 'land', 'drop', 'crit', 'fumble'}), ({'rl'}, None, {'pl'}), ({'m'}, None, {'nw'}),
       ({'bw'}, None, {'on'}), ({'vw'}, None, {'on', 'say', 'act'})]
extra = []
for (t, i, c, w) in sigs:
    for base, tagonly, add in ADD:
        if tagonly == 'body' and t == 'body': extra.append((t, i, c | {'sb', 'cl'}, w))
        elif base and base <= (c | w) and add: extra.append((t, i, c | add, w))
    if i == 'tray': extra.append((t, i, c | {'on'}, w))
    if i == 'vw': extra.append((t, i, c | {'on', 'say', 'act'}, w))
sigs.extend(extra)

def subject(sel):
    sel = re.sub(r'::?[\w-]+(\([^)]*\))?', lambda m: '' if not m.group(0).startswith('::') else '', sel)
    last = re.split(r'\s*[\s>+~]\s*', sel.strip())[-1]
    tag = re.match(r'^([a-zA-Z][\w-]*)', last); idm = re.search(r'#([\w-]+)', last)
    return (tag.group(1).lower() if tag else None, idm.group(1) if idm else None, set(re.findall(r'\.([\w-]+)', last)))

def can_comatch(a, b):
    ta, ia, ca = subject(a); tb, ib, cb = subject(b)
    if ta and tb and ta != tb: return False
    if ia and ib and ia != ib: return False
    need = ca | cb; tag = ta or tb; idd = ia or ib
    for (t, i, c, wild) in sigs:
        if tag and t != tag: continue
        if idd and i != idd: continue
        missing = need - c
        if not missing: return (True, (t, i, sorted(c), []))
        if all(x in dyn or x in wild for x in missing): return (True, (t, i, sorted(c), sorted(missing)))
    return False

def spec(sel):
    s = re.sub(r'::?(before|after|placeholder|marker|selection|backdrop|first-line|first-letter|-webkit-[\w-]+|-moz-[\w-]+)', ' PE ', sel)
    inner = ''
    def f(m):
        nonlocal inner; inner += ' ' + m.group(2).split(',')[0]; return ''
    s = re.sub(r':(not|is|has)\(([^()]*)\)', f, s); s = re.sub(r':where\([^()]*\)', '', s); s += inner
    ids = len(re.findall(r'#[\w-]+', s)); cls = len(re.findall(r'\.[\w-]+|\[[^\]]*\]|:[\w-]+(\([^)]*\))?', s))
    typ = len(re.findall(r'(^|[\s>+~(])([a-zA-Z][\w-]*)', re.sub(r'\[[^\]]*\]|"[^"]*"', '', s))) + s.count(' PE ')
    return ids * 10000 + cls * 100 + typ
def pe(sel):
    m = re.search(r'::?(before|after|placeholder|marker|selection|backdrop)', sel); return m.group(1) if m else ''
real = []
for c in r['orderConflicts']:
    sa = [s.strip() for s in c['a'].split(' ', 1)[-1].split(',')] if not c['a'].strip().startswith('@') else [c['a'].split(')', 1)[-1].strip()]
    sb = [s.strip() for s in c['b'].split(' ', 1)[-1].split(',')] if not c['b'].strip().startswith('@') else [c['b'].split(')', 1)[-1].strip()]
    sa = [x for s in [c['a'].strip()] for x in re.sub(r'^@media\s*\([^)]*\)(\s*and\s*\([^)]*\))*\s*', '', s).split(',')]
    sb = [x for s in [c['b'].strip()] for x in re.sub(r'^@media\s*\([^)]*\)(\s*and\s*\([^)]*\))*\s*', '', s).split(',')]
    for x in sa:
        for y in sb:
            if spec(x.strip()) != spec(y.strip()) or pe(x) != pe(y): continue
            res = can_comatch(x, y)
            if res: c['esempio'] = res[1]; real.append(c); break
        else: continue
        break
print(json.dumps({'inversioni_stessa_specificita': len(r['orderConflicts']), 'possibili_sullo_stesso_elemento': len(real), 'casi': real}, ensure_ascii=False, indent=1))

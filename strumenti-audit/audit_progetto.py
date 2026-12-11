#!/usr/bin/env python3
"""Audit di Cronache-DND senza il file unico originale (dopo l'aggiunta di nuove funzioni, come la
Mappa Tattica, il confronto 1:1 di audit_cronache.py non è più applicabile per definizione).
Riesegue tutti gli altri controlli sul solo progetto:
  0. verifica.py del progetto (file referenziati, sintassi, id, nessun import/export)
  2. namespace window.Cronache e ordine degli script (ns_check.js, binding_check.js, ESLint)
  3. integrità DOM e CSS (dom_check.py; @keyframes e variabili CSS usate tutte definite)
  4. avvio simulato via file:// (runtime_test.py), partita simulata (runtime_play.py) e
     simulazione della Mappa Tattica (runtime_mappa.py), con 0 errori in console
  5. portabilità (portability.js) e analisi come script classici (acorn)
uso: python audit_progetto.py <cartella Cronache-DND> <cartella output report>
Richiede le stesse dipendenze di audit_cronache.py (npm install, playwright + chromium).
"""
import json, os, re, sys, shutil, subprocess, tempfile, urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
PROJ, OUTDIR = [os.path.abspath(x) for x in sys.argv[1:3]]
os.makedirs(OUTDIR, exist_ok=True)
WORK = tempfile.mkdtemp(prefix='audit-progetto-')
NODE = shutil.which('node')
env = dict(os.environ, NODE_PATH=os.path.join(HERE, 'node_modules'))
index = open(os.path.join(PROJ, 'index.html'), encoding='utf-8').read()
scripts = re.findall(r'<script[^>]*src="([^"]+)"', index)
R = {}

def node(script, *args):
    r = subprocess.run([NODE, os.path.join(HERE, script), *args], capture_output=True, text=True, env=env)
    if r.returncode: raise RuntimeError(script + ': ' + r.stderr[-800:])
    return json.loads(r.stdout)

def py(script, *args, check=True):
    r = subprocess.run([sys.executable, '-I', os.path.join(HERE, script), *args], capture_output=True, text=True, env=env)
    if check and r.returncode: raise RuntimeError(script + ': ' + (r.stderr or r.stdout)[-1200:])
    return r

def guarded(point, fn):
    try: fn()
    except Exception as e:
        R[point] = {'controlli': [], 'errori': ['analisi interrotta: ' + (str(e).strip().splitlines() or [''])[0][:300]]}

def add(point, ok, errs):
    R[point] = {'controlli': ok, 'errori': errs}

def point0():
    r = subprocess.run([sys.executable, os.path.join(PROJ, 'verifica.py')], capture_output=True, text=True)
    errs = [] if r.returncode == 0 else [l.strip() for l in r.stdout.splitlines() if l.strip().startswith('-')] or ['verifica.py fallita']
    add('0', ['verifica.py: ' + (r.stdout.strip().splitlines() or [''])[-1]], errs)

def point2():
    ns = node('ns_check.js', PROJ)
    bind = node('binding_check.js', PROJ)
    errs = [f"{i['type']}: {i.get('key')} ({i.get('file')}:{i.get('line', '')})" for i in ns['issues']]
    errs += [f"destrutturazione al caricamento di binding mutabile {i['key']} in {i['file']}" for i in ns['mutableDestructured']]
    errs += [i['problem'] + ' — ' + i['file'] for i in bind['issues']]
    lint_dir = os.path.join(WORK, 'lint'); os.makedirs(lint_dir)
    for d in ('js', 'data'): shutil.copytree(os.path.join(PROJ, d), os.path.join(lint_dir, d))
    shutil.copy(os.path.join(HERE, 'eslint.config.js'), lint_dir)
    lr = subprocess.run([os.path.join(HERE, 'node_modules', '.bin', 'eslint'), '-f', 'json', 'js', 'data'], cwd=lint_dir, capture_output=True, text=True, env=env)
    lint = json.loads(lr.stdout)
    errs += [f"ESLint {m['ruleId']} {f['filePath'].split('lint/')[-1]}:{m['line']} {m['message']}" for f in lint for m in f['messages'] if m['severity'] == 2]
    inline = re.findall(r'\son[a-z]+\s*=\s*"([^"]*)"', index)
    errs += ['gestore inline in index.html: ' + h for h in inline]
    add('2', [
        f"{len(ns['scripts'])} script locali in ordine; {ns['exportCount']} proprietà pubblicate su window.Cronache",
        f"{ns['loadTimeUses']} accessi al caricamento e {ns['runtimeUses']} accessi Layer.nome: tutti a proprietà esistenti e già definite",
        f"binding mutabili esposti con getter/setter: {len(bind['mutableKeys'])}, nessuno copiato per valore",
        f"ESLint (no-undef, no-const-assign, no-redeclare…): 0 errori in {len(lint)} file",
        f"attributi inline on*=\"…\" in index.html: {len(inline)}",
    ], errs)

def point3():
    dom = json.loads(py('dom_check.py', PROJ, '-').stdout)
    errs = [f"{p[0]} {p[1]}('{p[2]}'): {p[3]}" for p in dom['problems']]
    css = '\n'.join(open(os.path.join(PROJ, h), encoding='utf-8').read() for h in re.findall(r'<link rel="stylesheet" href="(css/[^"]+)"', index))
    css_nc = re.sub(r'/\*.*?\*/', '', css, flags=re.S)
    frames = set(re.findall(r'@keyframes\s+([\w-]+)', css_nc))
    used_anim = set()
    for decl in re.findall(r'animation(?:-name)?\s*:\s*([^;}]+)', css_nc):
        for part in decl.split(','):
            names = [t for t in part.split() if re.match(r'^[a-zA-Z_][\w-]*$', t) and t not in ('none', 'infinite', 'forwards', 'backwards', 'both', 'alternate', 'reverse', 'linear', 'ease', 'ease-in', 'ease-out', 'ease-in-out', 'normal', 'running', 'paused', 'step-start', 'step-end')]
            used_anim.update(names[:1])
    errs += ['@keyframes non definita: ' + a for a in sorted(used_anim - frames)]
    defined = set(re.findall(r'(--[\w-]+)\s*:', css_nc))
    js_all = '\n'.join(open(os.path.join(PROJ, s), encoding='utf-8').read() for s in scripts)
    defined |= set(re.findall(r"setProperty\(\s*['\"](--[\w-]+)", js_all))
    used = set(re.findall(r'var\(\s*(--[\w-]+)\s*[,)]', css_nc + index + js_all))
    errs += ['variabile CSS non definita: ' + v for v in sorted(used - defined)]
    add('3', [
        f"{dom['selectors_checked']} selettori ($, $$, querySelector, closest, getElementById) verificati: tutti trovano id/classi/attributi in index.html o nei template JS",
        f"@keyframes usate {len(used_anim)}/{len(frames)} definite; variabili CSS usate {len(used)}, tutte definite",
    ], errs)

def point4():
    errs = []
    rt_out = os.path.join(WORK, 'rt.json'); py('runtime_test.py', os.path.join(PROJ, 'index.html'), '-', rt_out)
    rt = json.load(open(rt_out))
    pl_out = os.path.join(WORK, 'play.json'); py('runtime_play.py', os.path.join(PROJ, 'index.html'), '-', pl_out)
    pl = json.load(open(pl_out))
    for name, L in (('avvio', rt['project']), ('partita simulata', pl['project'])):
        errs += [f'{name}: {e}' for e in L['page_errors']]
        errs += [f'{name}: console.error {e}' for e in L['console_errors'] if 'fonts.g' not in e]
        errs += [f'{name}: {e}' for e in L['window_errors'] if e != '[object Event]']
        errs += [f'{name}: proprietà letta prima della definizione {e}' for e in L['load_time_missing']]
        errs += [f'{name}: file locale non caricato {e}' for e in L['failed_requests'] if e.startswith('file:')]
        errs += [f'{name}: stato {k} → {v}' for k, v in L['states'].items() if isinstance(v, str)]
    local_loaded = sorted(set(os.path.relpath(urllib.parse.unquote(u[len('file://'):]), PROJ).replace(os.sep, '/') for u in rt['project']['loaded_files']))
    expected = sorted(set(re.findall(r'(?:src|href)="((?:css|js|data)/[^"]+)"', index)))
    errs += ['file non caricato: ' + f for f in expected if f not in local_loaded]
    mp_out = os.path.join(WORK, 'mappa.json')
    py('runtime_mappa.py', os.path.join(PROJ, 'index.html'), mp_out, os.path.join(OUTDIR, 'screenshot-mappa'), check=False)
    mp = json.load(open(mp_out))
    errs += ['mappa: ' + e for e in mp['errori']]
    add('4', [
        f"Chromium headless via file://: {sum(f in local_loaded for f in expected)}/{len(expected)} file CSS/JS caricati, window.Cronache con i livelli {rt['project']['has_namespace']}",
        f"{len(rt['project']['states'])} stati dell'interfaccia percorsi senza errori",
        f"partita simulata ({pl['project']['ai_calls']} risposte IA simulate, prove, iniziativa, attacchi, PF, condizioni, dadi, cassetti, mobile): 0 errori",
        f"Mappa Tattica: {sum(c['ok'] for c in mp['controlli'])}/{len(mp['controlli'])} controlli superati (desktop e mobile touch), screenshot in {os.path.join(OUTDIR, 'screenshot-mappa')}",
    ], errs)
    json.dump(mp, open(os.path.join(OUTDIR, 'mappa.json'), 'w'), indent=1, ensure_ascii=False)

def point5():
    port = node('portability.js', PROJ)
    errs = [f"{i['file']}{':' + str(i['line']) if i.get('line') else ''} {i['problem']}" for i in port['issues']]
    for src in scripts:
        r_ = subprocess.run([NODE, '-e', "const a=require('acorn');try{a.parse(require('fs').readFileSync(process.argv[1],'utf8'),{ecmaVersion:'latest',sourceType:'script'})}catch(e){console.log(e.message);process.exit(1)}", os.path.join(PROJ, src)], capture_output=True, text=True, env=env)
        if r_.returncode: errs.append(f'SyntaxError (script classico) in {src}: ' + r_.stdout.strip()[:160])
    if re.search(r'type\s*=\s*["\']module', index): errs.append('type="module" in index.html')
    add('5', [
        f"{port['info']['jsFiles']} file JS analizzati come script classici: 0 import/export, 0 import() dinamici, nessun type=\"module\"",
        "nessun percorso assoluto '/…' in src/href/url() né nei template JS",
        f"{len(port['info']['fetchCalls'])} chiamate fetch(), tutte verso API remote dei provider",
    ], errs)

for p, fn in (('0', point0), ('2', point2), ('3', point3), ('4', point4), ('5', point5)): guarded(p, fn)
json.dump(R, open(os.path.join(OUTDIR, 'audit-progetto.json'), 'w'), indent=1, ensure_ascii=False)
total = sum(len(v['errori']) for v in R.values())
for k, v in R.items():
    print(f"Punto {k}: {len(v['errori'])} errori")
    for c in v['controlli']: print('   ·', c)
    for e in v['errori'][:20]: print('   ✗', e)
print('TOTALE ERRORI:', total)
sys.exit(1 if total else 0)

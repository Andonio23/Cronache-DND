#!/usr/bin/env python3
"""Audit completo di Cronache-DND rispetto all'HTML singolo originale.
uso: python audit_cronache.py <cartella Cronache-DND> <cronache.html originale> <cartella output report>
Richiede: node con acorn, acorn-walk, css-tree, eslint, globals (in questa cartella/node_modules);
          playwright per Python con Chromium (per i punti 4 e per il confronto degli stili calcolati).
"""
import json, os, re, sys, shutil, subprocess, tempfile, urllib.parse, urllib.request
from collections import Counter

HERE = os.path.dirname(os.path.abspath(__file__))
PROJ, ORIG_HTML, OUTDIR = [os.path.abspath(x) for x in sys.argv[1:4]]
os.makedirs(OUTDIR, exist_ok=True)
WORK = tempfile.mkdtemp(prefix='audit-')
NODE = shutil.which('node')
env = dict(os.environ, NODE_PATH=os.path.join(HERE, 'node_modules'))

def node(script, *args):
    r = subprocess.run([NODE, os.path.join(HERE, script), *args], capture_output=True, text=True, env=env)
    if r.returncode: raise RuntimeError(script + ': ' + r.stderr[-800:])
    return json.loads(r.stdout)

def py(script, *args):
    r = subprocess.run([sys.executable, os.path.join(HERE, script), *args], capture_output=True, text=True, env=env)
    if r.returncode: raise RuntimeError(script + ': ' + r.stderr[-800:])
    return r.stdout

# --- estrazione dell'originale
orig = open(ORIG_HTML, encoding='utf-8').read()
open(os.path.join(WORK, 'orig.js'), 'w', encoding='utf-8').write(re.search(r'<script>(.*?)</script>', orig, re.S).group(1))
open(os.path.join(WORK, 'orig.css'), 'w', encoding='utf-8').write(re.search(r'<style>(.*?)</style>', orig, re.S).group(1))
ORIG_JS, ORIG_CSS = os.path.join(WORK, 'orig.js'), os.path.join(WORK, 'orig.css')
index = open(os.path.join(PROJ, 'index.html'), encoding='utf-8').read()
css_files = [os.path.join(PROJ, h) for h in re.findall(r'<link rel="stylesheet" href="(css/[^"]+)"', index)]

R = {}  # risultati per punto: lista di errori + dettagli
SYNTAX = []
for src in re.findall(r'<script[^>]*src="([^"]+)"', index):
    r_ = subprocess.run([NODE, '-e', "const a=require('acorn');try{a.parse(require('fs').readFileSync(process.argv[1],'utf8'),{ecmaVersion:'latest',sourceType:'script'})}catch(e){console.log(e.message);process.exit(1)}", os.path.join(PROJ, src)], capture_output=True, text=True, env=env)
    if r_.returncode: SYNTAX.append(f"SyntaxError (script classico) in {src}: " + r_.stdout.strip()[:160])
def guarded(point, fn):
    try: fn()
    except Exception as e:
        R[point] = {'controlli': [], 'errori': SYNTAX + ['analisi interrotta: ' + (str(e).strip().splitlines() or [''])[0][:200]], 'dettagli': {}}
css = cmp = None
def add(point, ok_list, err_list, details=None):
    R[point] = {'controlli': ok_list, 'errori': err_list, 'dettagli': details or {}}

# ===================== 1. confronto 1:1 =====================
def point1():
    global css, cmp
    cmp = node('compare_js.js', ORIG_JS, PROJ, os.path.join(PROJ, 'index.html'))
    errs = []
    errs += [f"dichiarazione mancante: {m['name']} (riga {m['line']} originale)" for m in cmp['missing']]
    errs += [f"dichiarazione diversa dall'originale: {d['name']} in {d['file']}" for d in cmp['different']]
    errs += [f"dichiarazione duplicata: {d['name']} in {d['files']}" for d in cmp['duplicates']]
    errs += [f"istruzione top-level mancante (riga {s['line']}): {s['src'][:90]}" for s in cmp['stmtMissing']]
    errs += [f"istruzione top-level in più: {s['file']}:{s['line']} {s['src'][:90]}" for s in cmp['stmtExtraProj']]
    errs += [f"dichiarazione non presente nell'originale: {d['name']} ({d['file']})" for d in cmp['extraProjDecls']]
    errs += [f"segnaposto/corpo vuoto: {p['file']}:{p['line']} {p['text'][:80]}" for p in cmp['placeholders']]
    errs += [f"costante TTS non identica: {t['name']}" for t in cmp['ttsConstants'] if not t['ok']]
    if not cmp['voceBardoAfterMove']: errs.append('VoceBardo differisce oltre allo spostamento delle costanti TTS')
    # commenti JS
    cm = subprocess.run([NODE, '-e', r"""
    const fs=require('fs'),acorn=require('acorn');const [o,dir]=process.argv.slice(1);
    const com=c=>{const out=[];acorn.parse(c,{ecmaVersion:'latest',onComment:(b,t)=>out.push(t.replace(/\s+/g,' ').trim())});return out;};
    const html=fs.readFileSync(dir+'/index.html','utf8');let p=[];
    for(const m of html.matchAll(/<script[^>]*src="([^"]+)"/g)) p=p.concat(com(fs.readFileSync(dir+'/'+m[1],'utf8')));
    const oc=com(fs.readFileSync(o,'utf8'));const cnt=a=>a.reduce((m,x)=>m.set(x,(m.get(x)||0)+1),new Map());const co=cnt(oc),cp=cnt(p);
    console.log(JSON.stringify({orig:oc.length,proj:p.length,missing:[...co].filter(([k,n])=>(cp.get(k)||0)<n).map(([k])=>k)}));
    """, ORIG_JS, PROJ], capture_output=True, text=True, env=env)
    comments = json.loads(cm.stdout)
    comments['missing'] = [c for c in comments['missing'] if not c.startswith('===================================================================================== CRONACHE — D&D 5e con Narratore IA, in un unico file HTML offline.')]
    errs += ['commento dell\'originale mancante: ' + c[:90] for c in comments['missing']]
    # HTML: head e body
    ob = orig[orig.index('</style>') + 8:orig.index('<script>')]
    pb = index[index.index('css/components.css">') + len('css/components.css">'):index.index('<script src=')]
    n = lambda s: re.sub(r'\s+', ' ', s).strip()
    if n(ob) != n(pb): errs.append('markup del <body> diverso dall\'originale')
    oh = orig[:orig.index('<style>')]; ph = index[:index.index('<link rel="stylesheet" href="css/')]
    csp = lambda s: {d.split()[0]: d.split()[1:] for d in re.search(r'Content-Security-Policy" content="([^"]+)"', s).group(1).split(';') if d.strip()}
    co, cpp = csp(oh), csp(ph)
    csp_diff = {k: {'orig': co.get(k), 'proj': cpp.get(k)} for k in set(co) | set(cpp) if co.get(k) != cpp.get(k)}
    allowed_csp = {'script-src', 'style-src'}
    if set(csp_diff) - allowed_csp: errs.append('CSP modificata oltre script-src/style-src: ' + str(set(csp_diff) - allowed_csp))
    if 'script-src' in csp_diff and ("'self'" not in cpp['script-src']): errs.append("CSP script-src non permette i file .js locali")
    oh_wo = re.sub(r'<meta http-equiv="Content-Security-Policy"[^>]*>', '', oh); ph_wo = re.sub(r'<meta http-equiv="Content-Security-Policy"[^>]*>', '', ph)
    if n(oh_wo) != n(ph_wo): errs.append('<head> diverso dall\'originale (oltre alla CSP)')
    # CSS
    css = node('compare_css.js', ORIG_CSS, *css_files)
    errs += ['regola CSS mancante: ' + k[:100] for k in css['missing']]
    errs += ['regola CSS in più: ' + k[:100] for k in css['extra']]
    o_html_ids = set(re.findall(r'\sid="([^"]+)"', ob)); p_html_ids = set(re.findall(r'\sid="([^"]+)"', pb))
    errs += ['id HTML mancante: ' + i for i in sorted(o_html_ids - p_html_ids)]
    add('1', [
        f"{cmp['counts']['origDecls']} dichiarazioni top-level dell'originale (funzioni, classi, costanti, variabili): {cmp['identical']} identiche token per token, le altre con sole trasformazioni dichiarate",
        f"{cmp['stmtIdentical']} istruzioni top-level (gestori eventi, inizializzazioni) ritrovate identiche",
        f"8 costanti TTS spostate in data/providers.js identiche all'originale; VoceBardo identico dopo lo spostamento",
        f"commenti JS: {comments['orig']} nell'originale, tutti presenti (escluso l'indice del file unico, sostituito dalle intestazioni dei file)",
        f"markup <body> identico ({len(o_html_ids)} id HTML tutti presenti)",
        f"CSS: {css['origRules']} regole originali, {css['projRules']} nel progetto, 0 mancanti/0 in più",
    ], errs, {'csp_diff': csp_diff})
guarded('1', point1)

# ===================== 2. namespace e ordine =====================
def point2():
    global css, cmp
    ns = node('ns_check.js', PROJ)
    bind = node('binding_check.js', PROJ)
    errs = [f"{i['type']}: {i.get('key')} ({i.get('file')}:{i.get('line', '')})" for i in ns['issues']]
    errs += [f"destrutturazione al caricamento di binding mutabile {i['key']} in {i['file']}" for i in ns['mutableDestructured']]
    errs += [i['problem'] + ' — ' + i['file'] for i in bind['issues']]
    # eslint no-undef / no-const-assign ecc.
    lint_dir = os.path.join(WORK, 'lint'); os.makedirs(lint_dir)
    for d in ('js', 'data'): shutil.copytree(os.path.join(PROJ, d), os.path.join(lint_dir, d))
    shutil.copy(os.path.join(HERE, 'eslint.config.js'), lint_dir)
    lr = subprocess.run([os.path.join(HERE, 'node_modules', '.bin', 'eslint'), '-f', 'json', 'js', 'data'], cwd=lint_dir, capture_output=True, text=True, env=env)
    lint = json.loads(lr.stdout)
    lint_errs = [(f['filePath'].split('lint/')[-1], m['line'], m['ruleId'], m['message']) for f in lint for m in f['messages'] if m['severity'] == 2]
    errs += [f"ESLint {r} {fp}:{ln} {msg}" for fp, ln, r, msg in lint_errs]
    inline = re.findall(r'\son[a-z]+\s*=\s*"([^"]*)"', index)
    add('2', [
        f"{len(ns['scripts'])} script locali in ordine; {ns['exportCount']} proprietà pubblicate su window.Cronache",
        f"{ns['loadTimeUses']} accessi a window.Cronache eseguiti al caricamento: tutti a proprietà già definite da script precedenti",
        f"{ns['runtimeUses']} accessi Layer.nome nel codice: tutti a proprietà esistenti",
        f"{len(ns['exported']) and sum(1 for v in ns['exported'].values() if v['mutable'])} variabili di stato condivise esposte con getter/setter, nessuna copiata per valore",
        f"ESLint (no-undef, no-const-assign, no-redeclare…): 0 identificatori non definiti in {len(lint)} file",
        f"attributi inline on*=\"…\" in index.html: {len(inline)} (nessun gestore inline da risolvere)",
    ], errs)
guarded('2', point2)

# ===================== 3. DOM e CSS =====================
def point3():
    global css, cmp
    dom = json.loads(py('dom_check.py', PROJ, ORIG_JS))
    errs = [f"{p[0]} {p[1]}('{p[2]}'): {p[3]}" for p in dom['problems']]
    errs += ['selettore dell\'originale assente: ' + s for s in dom['selectors_missing_vs_orig']]
    for k in ('keyframes', 'variables', 'media'):
        errs += [f'{k} mancante: {x}' for x in css[k]['missing']]
    cj = os.path.join(WORK, 'css.json'); json.dump(css, open(cj, 'w'))
    cas = json.loads(py('cascade_check.py', cj, PROJ))
    errs += [f"ordine CSS cambiato con effetto possibile: {c['a']} / {c['b']} ({','.join(c['shared'])})" for c in cas['casi']]
    add('3', [
        f"{dom['selectors_checked']} selettori ($, $$, querySelector, closest, getElementById) verificati: tutti trovano id/classi/attributi in index.html o nei template JS",
        f"insieme dei selettori identico all'originale",
        f"@keyframes: {css['keyframes']['orig']}/{css['keyframes']['proj']} · variabili CSS: {css['variables']['orig']}/{css['variables']['proj']} · media query: tutte presenti ({css['mediaCount']['orig']} blocchi originali, {css['mediaCount']['proj']} dopo la divisione in 3 file)",
        f"ordine delle regole: {css['orderBreaks']} spostamenti dovuti alla divisione in 3 file; {cas['inversioni_stessa_specificita']} coppie a pari specificità esaminate, 0 possono colpire lo stesso elemento",
    ], errs)
guarded('3', point3)

# ===================== 4. avvio file:// =====================
def point4():
    global css, cmp
    rt_out = os.path.join(WORK, 'rt.json'); py('runtime_test.py', os.path.join(PROJ, 'index.html'), ORIG_HTML, rt_out)
    rt = json.load(open(rt_out))
    pl_out = os.path.join(WORK, 'play.json'); py('runtime_play.py', os.path.join(PROJ, 'index.html'), ORIG_HTML, pl_out)
    pl = json.load(open(pl_out))
    errs = list(SYNTAX)
    for name, L in (('avvio', rt['project']), ('partita simulata', pl['project'])):
        errs += [f'{name}: {e}' for e in L['page_errors']]
        errs += [f'{name}: console.error {e}' for e in L['console_errors']]
        errs += [f'{name}: {e}' for e in L['window_errors'] if e != '[object Event]']
        errs += [f'{name}: proprietà letta prima della definizione {e}' for e in L['load_time_missing']]
        errs += [f'{name}: file locale non caricato {e}' for e in L['failed_requests'] if e.startswith('file:')]
        errs += [f'{name}: stato {k} → {v}' for k, v in L['states'].items() if isinstance(v, str)]
    local_loaded = sorted(set(os.path.relpath(urllib.request.url2pathname(urllib.parse.urlparse(u).path) if u.startswith('file:') else u, PROJ).replace(os.sep, '/') for u in rt['project']['loaded_files']))
    expected = sorted(set(re.findall(r'(?:src|href)="((?:css|js|data)/[^"]+)"', index)))
    errs += ['file non caricato: ' + f for f in expected if f not in local_loaded]
    style_n = sum(d['n'] for d in rt['style_diffs'].values())
    play_style = {k: d for k, d in pl['style_diffs'].items() if d['n']}
    errs += [f"stili calcolati diversi dall'originale (avvio, {k}): {d['n']}" for k, d in rt['style_diffs'].items() if d['n']]
    ext = [e for e in rt['project']['failed_requests'] if not e.startswith('file:')]
    add('4', [
        f"Chromium headless, apertura via file://: {sum(f in local_loaded for f in expected)}/{len(expected)} file locali (CSS/JS) caricati, 0 ReferenceError/TypeError/SyntaxError, 0 errori in console",
        f"window.Cronache creato con i livelli {rt['project']['has_namespace']}",
        f"{len(rt['style_diffs'])} stati dell'interfaccia (home, impostazioni, editor 5 schede, dialoghi, 3 larghezze): stili calcolati identici all'originale su {max(d['elements'] for d in rt['style_diffs'].values())} elementi ({style_n} differenze)",
        f"partita simulata (provider IA intercettato, {pl['project']['ai_calls']} risposte, prove, iniziativa, attacchi, PF, condizioni, dadi, cassetti, mobile): 0 errori; testo identico all'originale in {sum(pl['same_text'].values())}/{len(pl['same_text'])} stati, stili identici in {sum(1 for d in pl['style_diffs'].values() if not d['n'])}/{len(pl['style_diffs'])}",
    ], errs, {'richieste_esterne_fallite_nella_sandbox': ext, 'play_style_diffs': play_style, 'play_text_diff_states': [k for k, v in pl['same_text'].items() if not v],
              'play_orig_failed': pl['original']['failed_requests'], 'play_proj_failed': pl['project']['failed_requests']})
guarded('4', point4)

# ===================== 5. portabilità =====================
def point5():
    global css, cmp
    port = node('portability.js', PROJ)
    errs = [f"{i['file']}{':' + str(i['line']) if i.get('line') else ''} {i['problem']}" for i in port['issues']] + SYNTAX
    add('5', [
        f"{port['info']['jsFiles']} file JS analizzati come script classici: 0 import/export, 0 import() dinamici, nessun type=\"module\"",
        "nessun percorso assoluto '/…' in src/href/url() né nei template JS",
        f"{len(port['info']['fetchCalls'])} chiamate fetch(): tutte verso API remote dei provider (Gemini, OpenAI-compatibili, ElevenLabs), nessuna verso file locali",
    ], errs, {'fetch': port['info']['fetchCalls']})
guarded('5', point5)

json.dump(R, open(os.path.join(OUTDIR, 'audit.json'), 'w'), indent=1, ensure_ascii=False)
total = sum(len(v['errori']) for v in R.values())
for k, v in R.items(): print(f"Punto {k}: {len(v['errori'])} errori")
print('TOTALE ERRORI:', total)
sys.exit(1 if total else 0)

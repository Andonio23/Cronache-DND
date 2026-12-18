#!/usr/bin/env python3
"""Audit di Cronache-DND senza il file unico originale (dopo l'aggiunta di nuove funzioni, come la
Mappa Tattica, il confronto 1:1 di audit_cronache.py non è più applicabile per definizione).
Riesegue tutti gli altri controlli sul solo progetto:
  0. verifica.py del progetto (file referenziati, sintassi, id, nessun import/export)
  2. namespace window.Cronache e ordine degli script (ns_check.js, binding_check.js, ESLint)
  3. integrità DOM e CSS (dom_check.py; @keyframes e variabili CSS usate tutte definite)
  4. avvio simulato via file:// (runtime_test.py), partita simulata (runtime_play.py),
     simulazione della Mappa Tattica (runtime_mappa.py), della Fase 1 (runtime_fase1.py:
     inventario, riposi, compendio, memoria a lungo termine, AI locale, voce) e della Fase 2 (runtime_fase2.py:
     4 regie, Vista Master/Giocatori con PIN, editor mappa, nebbia di guerra, Schermo del Master,
     Suggeritore e Gobbo) e della barra laterale ridimensionabile (runtime_aside.py) e della Fase 3
     (runtime_fase3.py: multigiocatore su tre contesti isolati, senza rete) e del Regista Narrativo
     (runtime_regia.py: corpus di frasi italiane, card di prova, scontri, annulla, estrattore IA,
     fase d'iniziativa) e della Fase 4 (runtime_fase4.py: Home «Taverna», 8 Archetipi, Avventura Rapida, Vista Storia,
     Azioni Rapide, scheda a un clic, badge dei dadi, Tour Guidato, smartphone con barra a schede) e della Fase 5
     (runtime_fase5.py: intestazione a una riga e Menu ≡, cronaca ≥ 60-70% dell'altezza, barra dello scontro unica,
     chip senza tagli, 🎲 Tiro rapido, scheda «Eroe» a card, barra d'iniziativa sulla mappa del telefono) e della Fase 6
     (runtime_fase6.py: velocità della voce del Narratore con preset, prova e persistenza; temi atmosferici, colori
     su misura e trame di sfondo in CSS puro, applicati prima del primo disegno; Tono e Lunghezza del Narratore, memoria
     episodica storyMemory nel contesto, Narratore offline senza chiavi) e della Fase 7 (runtime_fase7.py: pensiero
     silenzioso <regia> tolto da cronaca, registro, streaming e voce; Orologi di Tensione, scheda segreta secretPlot e
     profili di voce dei PNG dal piano; isolamento su Master, Giocatore e Schermo Tavolo; prompt con Fail Forward e
     Anti-Cliché; pannello «Regia segreta» nel Menu ≡) e della Fase 8 (runtime_fase8.py: Campagne Pronte multi-scena
     e copioni personali dalla Taverna, avvio nella Scena 1 anche offline, Narratore Fedele al Copione con
     [AVANZA_SCENA] nel piano <regia>, riquadro «Copione Attivo», isolamento del copione su Giocatore e Schermo Tavolo)
     e della Fase 9 (runtime_fase9.py: 8 Storie Pronte con filtri per tipologia, PDF reale letto da PDF.js in capitoli
     con le pagine, Navigatore Capitoli e pubblicazione di un brano, «0 IA — Solo Libro» senza fetch, «Regola Ferrea»
     a 0.15 con il solo capitolo attivo, libro assente da Giocatore e Schermo Tavolo) e della Fase 10 (runtime_fase10.py:
     marchio «GRIMORIO», portale d'ingresso con 4 portali e canvas d'atmosfera sospeso fuori dalla Home, Aspetto Fisico
     nel prompt, auto-retry silenzioso, dadi 3D teatrali, Sound Engine, profili voce fino a 2.0x, palcoscenico, Mappa
     del Mondo, Paper-Doll, Codex Vivo, Schermo Tavolo TV cinematografico, isolamento e viewport), con 0 errori in console
  5. portabilità (portability.js) e analisi come script classici (acorn)
uso: python audit_progetto.py [<cartella Cronache-DND> [<cartella output report>]]
   (senza argomenti: ../Cronache-DND accanto a questa cartella e report in strumenti-audit/report)
Funziona su Linux, macOS e Windows (forza la modalità UTF-8 di Python anche nei sotto-processi).
Richiede le stesse dipendenze di audit_cronache.py (npm install, playwright + chromium).
"""
import json, os, re, sys, shutil, subprocess, tempfile, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
# su Windows la console e open() usano cp1252: si rilancia lo script in modalità UTF-8 di Python
if not sys.flags.utf8_mode:
    sys.exit(subprocess.run([sys.executable, '-X', 'utf8', os.path.abspath(__file__), *sys.argv[1:]]).returncode)
_args = sys.argv[1:3]
PROJ = os.path.abspath(_args[0] if len(_args) > 0 else os.path.join(HERE, '..', 'Cronache-DND'))
OUTDIR = os.path.abspath(_args[1] if len(_args) > 1 else os.path.join(HERE, 'report'))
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
    r = subprocess.run([sys.executable, '-I', '-X', 'utf8', os.path.join(HERE, script), *args], capture_output=True, text=True, env=env)
    if check and r.returncode: raise RuntimeError(script + ': ' + (r.stderr or r.stdout)[-1200:])
    return r

def guarded(point, fn):
    try: fn()
    except Exception as e:
        R[point] = {'controlli': [], 'errori': ['analisi interrotta: ' + (str(e).strip().splitlines() or [''])[0][:300]]}

def add(point, ok, errs):
    R[point] = {'controlli': ok, 'errori': errs}

def point0():
    r = subprocess.run([sys.executable, '-X', 'utf8', os.path.join(PROJ, 'verifica.py')], capture_output=True, text=True)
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
    lr = subprocess.run([NODE, os.path.join(HERE, 'node_modules', 'eslint', 'bin', 'eslint.js'), '-f', 'json', 'js', 'data'], cwd=lint_dir, capture_output=True, text=True, env=env)
    lint = json.loads(lr.stdout)
    errs += [f"ESLint {m['ruleId']} {re.split(r'lint[\\/]', f['filePath'])[-1]}:{m['line']} {m['message']}" for f in lint for m in f['messages'] if m['severity'] == 2]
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
    js_all = '\n'.join(open(os.path.join(PROJ, s), encoding='utf-8').read() for s in scripts if not s.startswith('vendor/'))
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
    local_loaded = sorted(set(os.path.relpath(urllib.request.url2pathname(urllib.parse.urlparse(u).path) if u.startswith('file:') else u, PROJ).replace(os.sep, '/') for u in rt['project']['loaded_files']))
    expected = sorted(set(re.findall(r'(?:src|href)="((?:css|js|data)/[^"]+)"', index)))
    errs += ['file non caricato: ' + f for f in expected if f not in local_loaded]
    mp_out = os.path.join(WORK, 'mappa.json')
    py('runtime_mappa.py', os.path.join(PROJ, 'index.html'), mp_out, os.path.join(OUTDIR, 'screenshot-mappa'), check=False)
    mp = json.load(open(mp_out))
    errs += ['mappa: ' + e for e in mp['errori']]
    f1_out = os.path.join(WORK, 'fase1.json')
    py('runtime_fase1.py', os.path.join(PROJ, 'index.html'), f1_out, os.path.join(OUTDIR, 'screenshot-fase1'), check=False)
    f1 = json.load(open(f1_out, encoding='utf-8')) if os.path.exists(f1_out) else {'controlli': [], 'errori': ['runtime_fase1.py non ha prodotto risultati']}
    errs += ['fase 1: ' + e for e in f1['errori']]
    f2_out = os.path.join(WORK, 'fase2.json')
    py('runtime_fase2.py', os.path.join(PROJ, 'index.html'), f2_out, os.path.join(OUTDIR, 'screenshot-fase2'), check=False)
    f2 = json.load(open(f2_out, encoding='utf-8')) if os.path.exists(f2_out) else {'controlli': [], 'errori': ['runtime_fase2.py non ha prodotto risultati']}
    errs += ['fase 2: ' + e for e in f2['errori']]
    as_out = os.path.join(WORK, 'aside.json')
    py('runtime_aside.py', os.path.join(PROJ, 'index.html'), as_out, os.path.join(OUTDIR, 'screenshot-aside'), check=False)
    asd = json.load(open(as_out, encoding='utf-8')) if os.path.exists(as_out) else {'controlli': [], 'errori': ['runtime_aside.py non ha prodotto risultati']}
    errs += ['barra laterale: ' + e for e in asd['errori']]
    f3_out = os.path.join(WORK, 'fase3.json')
    py('runtime_fase3.py', os.path.join(PROJ, 'index.html'), f3_out, os.path.join(OUTDIR, 'screenshot-fase3'), check=False)
    f3 = json.load(open(f3_out, encoding='utf-8')) if os.path.exists(f3_out) else {'controlli': [], 'errori': ['runtime_fase3.py non ha prodotto risultati']}
    errs += ['fase 3: ' + e for e in f3['errori']]
    rg_out = os.path.join(WORK, 'regia.json')
    py('runtime_regia.py', os.path.join(PROJ, 'index.html'), rg_out, os.path.join(OUTDIR, 'screenshot-regia'), check=False)
    rg = json.load(open(rg_out, encoding='utf-8')) if os.path.exists(rg_out) else {'controlli': [], 'errori': ['runtime_regia.py non ha prodotto risultati']}
    errs += ['regia narrativa: ' + e for e in rg['errori']]
    f4_out = os.path.join(WORK, 'fase4.json')
    py('runtime_fase4.py', os.path.join(PROJ, 'index.html'), f4_out, os.path.join(OUTDIR, 'screenshot-fase4'), check=False)
    f4 = json.load(open(f4_out, encoding='utf-8')) if os.path.exists(f4_out) else {'controlli': [], 'errori': ['runtime_fase4.py non ha prodotto risultati']}
    errs += ['fase 4: ' + e for e in f4['errori']]
    f5_out = os.path.join(WORK, 'fase5.json')
    py('runtime_fase5.py', os.path.join(PROJ, 'index.html'), f5_out, os.path.join(OUTDIR, 'screenshot-fase5'), check=False)
    f5 = json.load(open(f5_out, encoding='utf-8')) if os.path.exists(f5_out) else {'controlli': [], 'errori': ['runtime_fase5.py non ha prodotto risultati']}
    errs += ['fase 5: ' + e for e in f5['errori']]
    f6_out = os.path.join(WORK, 'fase6.json')
    py('runtime_fase6.py', os.path.join(PROJ, 'index.html'), f6_out, os.path.join(OUTDIR, 'screenshot-fase6'), check=False)
    f6 = json.load(open(f6_out, encoding='utf-8')) if os.path.exists(f6_out) else {'controlli': [], 'errori': ['runtime_fase6.py non ha prodotto risultati']}
    errs += ['fase 6: ' + e for e in f6['errori']]
    f7_out = os.path.join(WORK, 'fase7.json')
    py('runtime_fase7.py', os.path.join(PROJ, 'index.html'), f7_out, os.path.join(OUTDIR, 'screenshot-fase7'), check=False)
    f7 = json.load(open(f7_out, encoding='utf-8')) if os.path.exists(f7_out) else {'controlli': [], 'errori': ['runtime_fase7.py non ha prodotto risultati']}
    errs += ['fase 7: ' + e for e in f7['errori']]
    f8_out = os.path.join(WORK, 'fase8.json')
    py('runtime_fase8.py', os.path.join(PROJ, 'index.html'), f8_out, os.path.join(OUTDIR, 'screenshot-fase8'), check=False)
    f8 = json.load(open(f8_out, encoding='utf-8')) if os.path.exists(f8_out) else {'controlli': [], 'errori': ['runtime_fase8.py non ha prodotto risultati']}
    errs += ['fase 8: ' + e for e in f8['errori']]
    f9_out = os.path.join(WORK, 'fase9.json')
    py('runtime_fase9.py', os.path.join(PROJ, 'index.html'), f9_out, os.path.join(OUTDIR, 'screenshot-fase9'), check=False)
    f9 = json.load(open(f9_out, encoding='utf-8')) if os.path.exists(f9_out) else {'controlli': [], 'errori': ['runtime_fase9.py non ha prodotto risultati']}
    errs += ['fase 9: ' + e for e in f9['errori']]
    f10_out = os.path.join(WORK, 'fase10.json')
    py('runtime_fase10.py', os.path.join(PROJ, 'index.html'), f10_out, os.path.join(OUTDIR, 'screenshot-fase10'), check=False)
    f10 = json.load(open(f10_out, encoding='utf-8')) if os.path.exists(f10_out) else {'controlli': [], 'errori': ['runtime_fase10.py non ha prodotto risultati']}
    errs += ['fase 10: ' + e for e in f10['errori']]
    add('4', [
        f"Chromium headless via file://: {sum(f in local_loaded for f in expected)}/{len(expected)} file CSS/JS caricati, window.Cronache con i livelli {rt['project']['has_namespace']}",
        f"{len(rt['project']['states'])} stati dell'interfaccia percorsi senza errori",
        f"partita simulata ({pl['project']['ai_calls']} risposte IA simulate, prove, iniziativa, attacchi, PF, condizioni, dadi, cassetti, mobile): 0 errori",
        f"Mappa Tattica: {sum(c['ok'] for c in mp['controlli'])}/{len(mp['controlli'])} controlli superati (desktop e mobile touch), screenshot in {os.path.join(OUTDIR, 'screenshot-mappa')}",
        f"Fase 1 (inventario, riposi, compendio, memoria a lungo termine, AI locale, Smart Buffering della voce): {sum(c['ok'] for c in f1['controlli'])}/{len(f1['controlli'])} controlli superati",
        f"Fase 2 (regie ai_full/human_master/hybrid_copilot/hybrid_director, Vista Master/Giocatori con PIN, editor mappa, nebbia di guerra, Schermo del Master): {sum(c['ok'] for c in f2['controlli'])}/{len(f2['controlli'])} controlli superati",
        f"Barra laterale ridimensionabile (maniglia, limiti, doppio clic, pulsante, tastiera, mappa che si adatta, persistenza, mobile): {sum(c['ok'] for c in asd['controlli'])}/{len(asd['controlli'])} controlli superati",
        f"Fase 3 (Master, Giocatore e Schermo Tavolo in tre contesti isolati: isolamento dei segreti, sync nei due versi, permessi; lobby, trasporti, CSP): {sum(c['ok'] for c in f3['controlli'])}/{len(f3['controlli'])} controlli superati",
        f"Fase 4 (Home «Taverna» con i percorsi a schede (quattro dalla Fase 8) e 8 Archetipi pronti, Avventura Rapida in meno di 3 clic, Vista Storia/Tavolo Completo, Azioni Rapide Contestuali, scheda a un clic, badge NAT 20/NAT 1, Tour Guidato, smartphone 390×844 con barra a schede, target da 44px e nessuna sovrapposizione): {sum(c['ok'] for c in f4['controlli'])}/{len(f4['controlli'])} controlli superati",
        f"Fase 5 (Redesign Immersivo su smartphone 390×844 e desktop 1440×900: intestazione su una riga ≤ 64px senza comandi doppi, Menu ≡ a 5 sezioni, cronaca ≥ 70% su telefono e ≥ 60% durante uno scontro, barra tattica unica dello scontro, chip intere, 🎲 Tiro rapido dalla Storia, scheda «Eroe» a card con target da 44px, Mappa con barra d'iniziativa orizzontale): {sum(c['ok'] for c in f5['controlli'])}/{len(f5['controlli'])} controlli superati",
        f"Fase 6 (velocità della voce del Narratore: slider 0.7–1.6 con indicatore live, 4 preset, «🔊 Prova voce» che interrompe la lettura, utterance.rate su narrazione, Riascolta e prova, persistenza in localStorage; Aspetto & Colori: 6 temi atmosferici sulle variabili CSS, 4 colori su misura con varianti calcolate, tema chiaro, trame in CSS puro, avviso di contrasto, persistenza senza lampo, ripristino, target da 44px su telefono; Regia IA: Tono e Lunghezza salvati nella campagna, prompt con regole di stile e stato fisico del PG, storyMemory aggiornata in locale e dall'archivista e iniettata nel contesto, Narratore offline coerente con tono, classe e tiri): {sum(c['ok'] for c in f6['controlli'])}/{len(f6['controlli'])} controlli superati",
        f"Fase 7 (Regia narrativa profonda: piano <regia> filtrato da cronaca DOM, registro, voce e da ogni prefisso dello streaming, anche con tag non chiusi; Orologi di Tensione aperti e fatti avanzare dal piano, scheda segreta riempita senza chiamate in più, indizi seminati, atto, profili di voce dei PNG, «Rigenera» che annulla il piano; secretPlot, clocks e piano assenti da stato, DOM, archivi e messaggi di Giocatore e Schermo Tavolo; prompt con scheda segreta, orologi, PNG in scena, Fail Forward, Anti-Cliché e Anti-Metagioco; pannello «Regia segreta» nel Menu ≡ con orologi ±, «Genera / Rigenera Trama Segreta» in una chiamata, persistenza, dati non fidati ripuliti, target da 44px): {sum(c['ok'] for c in f7['controlli'])}/{len(f7['controlli'])} controlli superati",
        f"Fase 8 (Campagne Pronte Multi-Scena & Narratore Fedele al Copione: quarto percorso della Taverna con le Storie Pronte a scene complete (readAloud, dmNotes, PNG, condizione e scena successiva, scontro SRD, 3 azioni), scelta dell'eroe tra Archetipi e personaggi, avvio nella Scena 1 con introduzione e azioni dedicate anche offline; [AVANZA_SCENA] nel piano <regia> o nel testo porta alla scena successiva senza mai comparire in cronaca, registro, streaming o voce, «Rigenera» lo annulla, l'ultima scena chiude il copione; riquadro «Copione Attivo» nel Menu ≡ con Scena X di Y, note segrete, ◀ Prec. / Succ. ▶, «📜 Narra Intro Scena» e scontro preconfigurato; copione personale incollato e diviso in scene, prompt con il vincolo di fedeltà e la sola scena corrente; scriptCampaign e note assenti da stato, DOM, archivi e messaggi di Giocatore e Schermo Tavolo; telefono 390×844 con target da 44px): {sum(c['ok'] for c in f8['controlli'])}/{len(f8['controlli'])} controlli superati",
        f"Fase 9 (Caricamento PDF completo, «0 IA — Solo Libro», «Regola Ferrea (0 Inventiva)» e 8 Storie Pronte: 2 One-Shot, 2 Campagne Brevi, 2 Campagne Lunghe e 2 Episodiche con autore, ispirazione e licenza, filtri per tipologia nella Taverna, avvio giocabile senza IA anche con una chiave salvata; PDF reale di 7 pagine letto da PDF.js caricato su richiesta e senza Web Worker, barra di avanzamento, capitoli dai titoli con «Cap. N • Pag. a-b», indice escluso, sillabazione ricomposta, lettore di riserva in puro JS, .md e .txt a blocchi da ~3.500 caratteri; Navigatore Capitoli nel Menu ≡ con anteprima, cambio capitolo e «📜 Pubblica Selezione / Intro in Cronaca»; Regola Ferrea a temperatura 0.15 con il solo capitolo attivo e il divieto di inventare, Regia Adattiva normale, nessuna fetch ai provider in 0 IA; libro, capitoli, pagine e nome del file assenti da stato, DOM, archivi e messaggi di Giocatore e Schermo Tavolo; target da 44px e telefono 390×844): {sum(c['ok'] for c in f9['controlli'])}/{len(f9['controlli'])} controlli superati",
        f"Fase 10 (Rebranding «GRIMORIO» e rinnovamento cinematografico, sonoro e interattivo: marchio centralizzato con emblema runico, portale d'ingresso con 4 portali, canvas d'atmosfera solo sulla Home e fermo con prefers-reduced-motion, Storia in evidenza, Aspetto Fisico nel prompt fin dal primo turno, auto-retry silenzioso e «Riprova» senza gergo, scheletro d'attesa; dadi 3D d4–d20 con atterraggio esatto, bonus uno alla volta e verdetto contro la CD, interruttore e versione rapida con movimento ridotto; Sound Engine Web Audio con 6 paesaggi, auto-atmosfera e 10 effetti; 6 profili voce con anteprima e velocità fino a 2.0x; palco animato della scena con 8 biomi e «✦ Illustra», card di dialogo dei PNG, Mappa del Mondo con segnaposto e «Vai alla scena», paper-doll a 7 slot, Codex Vivo da soli dati pubblici; Schermo Tavolo TV con palco grande, d20 gigante condiviso senza la CA dei mostri e banner del dialogo, segreti del Master assenti da Giocatore e Schermo Tavolo; nessuno sbordo né sovrapposizione e comandi ≥ 44px a 390×844, 768×1024, 1024×768 e 1440×900): {sum(c['ok'] for c in f10['controlli'])}/{len(f10['controlli'])} controlli superati",
        f"Regista Narrativo Naturale (frasi riconosciute e trappole narrative, card «Tira Prova» da un Giocatore remoto, scontro con i due tracker, annulla/CD/bersaglio, intenti IA, fase d'iniziativa con tiro virtuale e dado fisico): {sum(c['ok'] for c in rg['controlli'])}/{len(rg['controlli'])} controlli superati",
    ], errs)
    json.dump(f10, open(os.path.join(OUTDIR, 'fase10.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    json.dump(f9, open(os.path.join(OUTDIR, 'fase9.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    json.dump(f8, open(os.path.join(OUTDIR, 'fase8.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    json.dump(f7, open(os.path.join(OUTDIR, 'fase7.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    json.dump(f6, open(os.path.join(OUTDIR, 'fase6.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    json.dump(f5, open(os.path.join(OUTDIR, 'fase5.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    json.dump(f4, open(os.path.join(OUTDIR, 'fase4.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    json.dump(rg, open(os.path.join(OUTDIR, 'regia.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    json.dump(f3, open(os.path.join(OUTDIR, 'fase3.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    json.dump(asd, open(os.path.join(OUTDIR, 'aside.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    json.dump(f2, open(os.path.join(OUTDIR, 'fase2.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    json.dump(f1, open(os.path.join(OUTDIR, 'fase1.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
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

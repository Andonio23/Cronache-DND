#!/usr/bin/env python3
"""Verifica del Micro-step 11E di GRIMORIO: aiAdapter, netAdapter, chiavi API ripulite, «Segnala problema» sanitizzato,
fuoco del cassetto della mappa. (smoke_check.py resta snello: questo script si lancia a parte.)

Controlli (Chromium headless, nessuna chiamata di rete reale: ogni richiesta esterna è intercettata o bloccata):
  1. statico: dopo l'intervento l'unico fetch() del codice dell'app (js/, data/) è nel trasporto predefinito di
     js/ai/adapter.js; nessun XMLHttpRequest, EventSource o WebSocket diretto; i nuovi script sono in index.html e PRECACHE;
  2. campi delle chiavi API (provider IA ed ElevenLabs): autocomplete off/new-password, autocapitalize off, autocorrect
     off, spellcheck false; un incolla «sporco» (spazi, tabulazioni, caratteri invisibili) viene salvato e inviato pulito;
  3. aiAdapter con un trasporto sostitutivo (setTransport): complete() (testo SSE, temperatura invariata, auto-retry
     silenzioso dopo un errore di rete), listModels(), synthesizeSpeech() Gemini TTS ed ElevenLabs (AudioBuffer reale);
     richieste 'locale' sempre dal predefinito; trasporto non valido rifiutato senza rompere quello attivo; ritorno al
     predefinito (fetch intercettato dal test); errori HTTP annotati nella diagnostica senza chiavi;
  4. «Segnala problema» (test severo): false chiavi (Gemini, Groq, OpenRouter, Mistral, ElevenLabs), falsi dmNotes,
     secretPlot, orologi, testo e nome del PDF, cronaca, note, codice stanza e nomi; errori simulati che contengono le
     chiavi, URL con ?key=, percorsi del disco, nomi della partita e un pezzo di cronaca → anteprima, testo copiato e
     file .txt scaricato IDENTICI, con versione, Service Worker, archivio, viewport ed errore ripulito, ma ZERO
     occorrenze dei segreti; registro solo in memoria (mai in localStorage/IndexedDB), al massimo 30 voci;
  5. 390×844: Impostazioni & Esporta e modale «Segnala problema» senza sbordi orizzontali, comandi ≥ 44×44 px;
     chiudendo il cassetto della mappa il fuoco va su un comando visibile, mai sul #mapb nascosto;
  6. netAdapter sopra Net.setTransport: Master, Giocatore e Schermo Tavolo collegati da un trasporto iniettato (ponte
     di runtime_fase3.py), contratto controllato, isolamento dei segreti del Master su stato, DOM, archivi e filo;
  7. su un server HTTP locale il report mostra il Service Worker attivo con la cache della versione corrente.
  Infine: git status invariato (il file scaricato sta in una cartella temporanea fuori dal repository).

uso (dalla radice del repository):  python strumenti-audit/check_fase11e.py      (codice di uscita 0 solo con 0 errori)
"""
import asyncio, http.server, json, os, re, shutil, socketserver, subprocess, sys, tempfile, threading, time

sys.dont_write_bytecode = True
if os.name == 'nt' and not sys.flags.utf8_mode:
    sys.exit(subprocess.call([sys.executable, '-X', 'utf8', '-B'] + sys.argv))
if os.path.isdir('/opt/pw-browsers'): os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH', '/opt/pw-browsers')

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
APP = os.path.join(REPO, 'Cronache-DND')
INDEX = os.path.join(APP, 'index.html')
URL = 'file:///' + INDEX.replace(os.sep, '/').lstrip('/')

SEED = r"""
(() => {
  const gen = seed => { let s = seed; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s; }; };
  const rndMath = gen(987654321), rnd = gen(123456789);
  Math.random = () => rndMath() / 4294967296;
  crypto.getRandomValues = arr => { for (let i = 0; i < arr.length; i++) arr[i] = rnd() & (arr.BYTES_PER_ELEMENT === 1 ? 255 : arr.BYTES_PER_ELEMENT === 2 ? 65535 : 0xffffffff); return arr; };
  try { if (!localStorage.getItem('cr_voce')) localStorage.setItem('cr_voce', JSON.stringify({ on: false })); } catch (e) {}
})();
"""
# appunti simulati: «Copia report» deve copiare esattamente il testo dell'anteprima
CLIPBOARD = r"""
(() => {
  window.__copied = null;
  const api = { writeText: async text => { window.__copied = String(text); } };
  try { Object.defineProperty(Navigator.prototype, 'clipboard', { configurable: true, get: () => api }); } catch (e) {}
})();
"""
# risposte finte dei provider (testo SSE, elenco modelli, audio PCM/WAV) per il trasporto sostitutivo del test
KIT = r"""
(() => {
  const pcm = () => { const n = 4800, out = new Int16Array(n); for (let i = 0; i < n; i++) out[i] = Math.round(Math.sin(i / 6) * 16000); return new Uint8Array(out.buffer); };
  const b64 = bytes => { let s = ''; bytes.forEach(b => (s += String.fromCharCode(b))); return btoa(s); };
  const wav = () => { const data = pcm(), buf = new ArrayBuffer(44 + data.length), v = new DataView(buf), w = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    w(0, 'RIFF'); v.setUint32(4, 36 + data.length, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 24000, true); v.setUint32(28, 48000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, data.length, true);
    new Uint8Array(buf, 44).set(data); return buf; };
  const sse = text => new Response('data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }) + '\n\n', { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  window.__kit = { pcm, b64, wav, sse };
  window.__tx = [];
  window.__mode = { fail: 0, status: 0 };
  window.__proxy = {
    name: 'proxy-test',
    async request(req, fallback) {
      __tx.push({ kind: req.kind, service: req.service, url: req.url, headers: { ...req.headers }, body: typeof req.body === 'string' ? req.body : '',
                  frozen: Object.isFrozen(req), fallback: typeof fallback });
      if (__mode.fail > 0) { __mode.fail--; throw new TypeError('Failed to fetch'); }
      if (__mode.status) { const status = __mode.status; __mode.status = 0;
        return new Response(JSON.stringify({ error: { message: 'richiesta rifiutata' } }), { status, headers: { 'Content-Type': 'application/json' } }); }
      if (req.kind === 'text') return sse('Ciao dal proxy di prova.');
      if (req.kind === 'models') return new Response(JSON.stringify({ models: [{ name: 'models/gemini-proxy-1', supportedGenerationMethods: ['generateContent'] }] }), { status: 200 });
      if (req.service === 'gemini')
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;codec=pcm;rate=24000', data: b64(pcm()) } }] } }] }), { status: 200 });
      return new Response(wav(), { status: 200, headers: { 'Content-Type': 'audio/wav' } });
    }
  };
})();
"""
FAKE = {
    'gemini': 'AIzaFAKE11E-GEMINI-000111aaa',
    'groq': 'gsk_FAKE11E_GROQ_000222bbb',
    'openrouter': 'sk-or-v1-FAKE11E000333ccc',
    'mistral': 'FAKE11EmistralKEY0123456789abcdef',
    'eleven': 'sk_FAKE11E_ELEVEN_000444ddd',
}
SECRET_MARKS = ['SEGRETO11E', 'CRONACHE-QZ7K', 'QZ7K', 'Brunilde Fiammacupa', 'Valle delle Ceneri', 'Mario', 'FAKE11E']
OFFLINE_NOISE = ('Failed to load resource', 'net::ERR_')
NOW_TS = time.strftime('%Y-%m-%d')

errors, checks = [], []


def check(label, ok, detail=''):
    checks.append((label, bool(ok)))
    print(('  OK  ' if ok else '  KO  ') + label + ('' if ok or detail in ('', None) else f'  ({str(detail)[:400]})'))
    if not ok: errors.append(label)


def git_status():
    if not shutil.which('git'): return None
    res = subprocess.run(['git', 'status', '--porcelain', '--untracked-files=all'], cwd=REPO, capture_output=True, text=True, encoding='utf-8')
    return res.stdout if res.returncode == 0 else None


async def poll(page, js, timeout=8000, step=100):
    """attende una condizione senza wait_for_function con stringa (la CSP vieta eval)"""
    end = time.perf_counter() + timeout / 1000
    while time.perf_counter() < end:
        try:
            if await page.evaluate(js): return True
        except Exception:
            pass
        await page.wait_for_timeout(step)
    return False


# ------------------------------------------------------------------ 1. statico
def static_checks():
    calls = []
    for base in ('js', 'data'):
        for root, _, files in os.walk(os.path.join(APP, base)):
            for name in files:
                if not name.endswith('.js'): continue
                path = os.path.join(root, name)
                code = open(path, encoding='utf-8').read()
                code = re.sub(r'/\*[\s\S]*?\*/', '', code)
                code = re.sub(r'(^|[^:\\])//[^\n]*', r'\1', code)
                rel = os.path.relpath(path, APP).replace(os.sep, '/')
                for m in re.finditer(r'\b(fetch|XMLHttpRequest|EventSource|WebSocket|sendBeacon)\s*\(', code):
                    calls.append((rel, m.group(1)))
    check('statico: l\'unico fetch() di js/ e data/ è nel trasporto predefinito di js/ai/adapter.js (zero XHR, EventSource, WebSocket, sendBeacon)',
          calls == [('js/ai/adapter.js', 'fetch')], calls)
    index = open(INDEX, encoding='utf-8').read()
    sw = open(os.path.join(APP, 'sw.js'), encoding='utf-8').read()
    new = ['js/core/diagnostics.js', 'js/ai/adapter.js', 'js/net/adapter.js']
    order = [index.find(f'src="{n}"') for n in ['js/ui/theme-customizer.js', 'js/core/diagnostics.js', 'js/ai/adapter.js', 'js/media/voice.js',
                                               'js/ai/client.js', 'js/net/transport.js', 'js/net/adapter.js', 'js/net/lobby.js']]
    check('statico: diagnostics.js, ai/adapter.js e net/adapter.js caricati da index.html nell\'ordine giusto e presenti in PRECACHE',
          all(f'src="{n}"' in index for n in new) and all(f"'./{n}'" in sw for n in new) and order == sorted(order) and -1 not in order,
          {'ordine': order})


# ------------------------------------------------------------------ contesto file:// con rete finta
async def new_page(browser, console, page_errors, viewport=(1280, 900), init=(), routes=None):
    ctx = await browser.new_context(viewport={'width': viewport[0], 'height': viewport[1]}, reduced_motion='reduce', accept_downloads=True)
    ctx.unexpected, ctx.mocked = [], []
    cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'}

    async def network(route):
        url = route.request.url
        if route.request.method == 'OPTIONS':
            await route.fulfill(status=204, headers=cors)
            return
        for prefix, (ctype, body) in (routes or {}).items():
            if url.startswith(prefix):
                ctx.mocked.append(url)
                await route.fulfill(status=200, headers={**cors, 'content-type': ctype}, body=body)
                return
        ctx.unexpected.append(url.split('?')[0])
        await route.abort('internetdisconnected')
    await ctx.route(lambda url: not url.startswith(('file:', 'data:', 'blob:')), network)
    await ctx.add_init_script(SEED)
    for script in init: await ctx.add_init_script(script)
    page = await ctx.new_page()
    page.on('console', lambda m: console.append(f'console.{m.type}: {m.text}') if m.type == 'error' and not any(n in m.text for n in OFFLINE_NOISE) else None)
    page.on('pageerror', lambda e: page_errors.append(f'{e.name}: {e.message}'))
    await page.goto(URL, wait_until='load')
    await poll(page, "document.body.dataset.v === 'home' && !!window.Cronache && !!Cronache.UI && !!Cronache.UI.Toast", 6000)
    await page.wait_for_timeout(150)
    return ctx, page


async def quick_start(page):
    await page.click('#ptq')
    arch = await page.evaluate("(document.querySelector('#archg [data-arch]') || {dataset: {}}).dataset.arch || ''")
    await page.click(f'#archg [data-arch="{arch}"]')
    await page.click('#qgo')
    ok = await poll(page, "document.body.dataset.v === 'play' && Cronache.Core.game.log.length > 0", 6000)
    if await page.evaluate("(Cronache.UI.tourStep ?? -1) >= 0"):
        await page.click('#tourskip')
    await poll(page, "!Cronache.UI.busy && !Cronache.Engine.rolling", 8000)
    return ok


async def open_menu(page):
    if not await page.evaluate("document.body.classList.contains('cl')"):
        await page.click('#cmenu')
        await poll(page, "document.body.classList.contains('cl')", 2000)
    await page.evaluate("document.querySelector('#ms5').scrollIntoView({ block: 'start' })")
    await page.wait_for_timeout(150)


async def close_menu(page):
    if await page.evaluate("document.body.classList.contains('cl')"):
        await page.keyboard.press('Escape')
        await poll(page, "!document.body.classList.contains('cl')", 2000)


# ------------------------------------------------------------------ 2-5. chiavi, aiAdapter, report, 390×844, mappa
def sse_body(text):
    return 'data: ' + json.dumps({'candidates': [{'content': {'parts': [{'text': text}]}}]}) + '\n\n'


async def scenario_single(browser, tmp):
    console, page_errors = [], []
    routes = {
        'https://generativelanguage.googleapis.com/': ('text/event-stream', sse_body('Risposta dal trasporto predefinito.')),
        'http://127.0.0.1:9/': ('application/json', '{"data":[{"id":"modello-locale-1"}]}'),
    }
    ctx, page = await new_page(browser, console, page_errors, init=[CLIPBOARD, KIT], routes=routes)
    try:
        check('Avventura Rapida avviata (partita di prova)', await quick_start(page))

        # ---------- 2. campi delle chiavi API ----------
        await open_menu(page)
        await page.click('#setb')
        await poll(page, "document.querySelector('#set').open", 3000)
        if not await page.evaluate("document.querySelector('#ack').checked"):
            await page.click('#ack')
        await poll(page, "!document.querySelector('#set input[data-f=key][data-i=\"0\"]').disabled", 3000)
        attrs = await page.evaluate("""[...document.querySelectorAll('#set input[data-f=key], #set [data-vo=elkey]')].map(e => ({
            f: e.dataset.f || e.dataset.vo, type: e.type, ac: e.getAttribute('autocomplete'), cap: e.getAttribute('autocapitalize'),
            cor: e.getAttribute('autocorrect'), spell: e.getAttribute('spellcheck') }))""")
        bad = [a for a in attrs if a['ac'] not in ('off', 'new-password') or a['cap'] != 'off' or a['cor'] != 'off' or a['spell'] != 'false' or a['type'] != 'password']
        check(f'campi delle chiavi API ({len(attrs)}: provider IA ed ElevenLabs) con autocomplete, autocapitalize, autocorrect e spellcheck disattivati',
              len(attrs) >= 5 and any(a['f'] == 'elkey' for a in attrs) and not bad, bad or attrs)
        dirty = '  ' + FAKE['gemini'][:10] + '\u200b' + FAKE['gemini'][10:] + '\t  '
        await page.fill('#set input[data-f=key][data-i="0"]', dirty)
        await page.fill('#set [data-vo=elkey]', ' \t' + FAKE['eleven'] + ' \u200b ')
        await page.click('#set h2')
        await page.wait_for_timeout(700)
        st = await page.evaluate("""({ key: Cronache.Core.providers[0].key, field: document.querySelector('#set input[data-f=key][data-i="0"]').value,
            el: Cronache.Media.VoceBardo.st.elKey, elField: document.querySelector('#set [data-vo=elkey]').value,
            cfg: localStorage.getItem('cr_cfg'), voce: localStorage.getItem('cr_voce') })""")
        check('incolla «sporco» (spazi, tabulazioni, caratteri invisibili): chiave Gemini salvata, mostrata e archiviata pulita',
              st['key'] == FAKE['gemini'] and st['field'] == FAKE['gemini'] and f'"key":"{FAKE["gemini"]}"' in (st['cfg'] or ''), {k: st[k] for k in ('key', 'field')})
        check('incolla «sporco»: chiave ElevenLabs salvata, mostrata e archiviata pulita',
              st['el'] == FAKE['eleven'] and st['elField'] == FAKE['eleven'] and f'"elKey":"{FAKE["eleven"]}"' in (st['voce'] or ''), {k: st[k] for k in ('el', 'elField')})
        await page.evaluate("document.querySelector('#set').close()")
        await close_menu(page)
        # chiave «sporca» rimasta da un salvataggio vecchio: si ripulisce anche prima dell'invio
        await page.evaluate(f"""(() => {{ const P = Cronache.Core.providers; P.forEach(p => (p.on = false));
            P[0].on = true; P[0].key = ' {FAKE['gemini']}\\n'; P[0].model = 'gemini-prova'; }})()""")

        # ---------- 3. aiAdapter con trasporto sostitutivo ----------
        st = await page.evaluate("""(async () => { const A = Cronache.AI.adapter, out = {};
            out.def = A.transportName; out.name = A.setTransport(window.__proxy); out.custom = A.custom;
            out.text = await A.complete('Sistema di prova', [{ role: 'user', content: 'Ciao' }], { temperature: 0.15 });
            out.tx = __tx.slice(); return out; })()""")
        tx = st['tx'][0] if st['tx'] else {}
        body = json.loads(tx.get('body') or '{}')
        check('aiAdapter: setTransport registra il trasporto sostitutivo (predefinito → proxy-test)', st['def'] == 'predefinito' and st['name'] == 'proxy-test' and st['custom'], st)
        check('aiAdapter.complete(): testo dal trasporto, richiesta text/gemini congelata con il fallback predefinito, temperatura 0.15 invariata',
              st['text'] == 'Ciao dal proxy di prova.' and tx.get('kind') == 'text' and tx.get('service') == 'gemini' and tx.get('frozen') and tx.get('fallback') == 'function'
              and body.get('generationConfig', {}).get('temperature') == 0.15 and body.get('systemInstruction', {}).get('parts', [{}])[0].get('text') == 'Sistema di prova',
              {k: tx.get(k) for k in ('kind', 'service', 'frozen', 'fallback')})
        check('chiave ripulita anche al momento dell\'invio (nessuno spazio o a capo nell\'URL)',
              f'key={FAKE["gemini"]}' in tx.get('url', '') and not re.search(r'%20|%0A|%09|%E2%80%8B', tx.get('url', '')), re.sub(r'key=[^&]+', 'key=…', tx.get('url', '')))
        st = await page.evaluate("""(async () => { const A = Cronache.AI.adapter, before = Cronache.AI.retryCount; __tx.length = 0; __mode.fail = 1;
            const text = await A.complete('s', [{ role: 'user', content: 'x' }]);
            return { text, retries: Cronache.AI.retryCount - before, calls: __tx.length }; })()""")
        check('aiAdapter: auto-retry silenzioso preservato (errore di rete → stesso modello, 2 richieste, 1 nuovo tentativo)',
              st['text'] == 'Ciao dal proxy di prova.' and st['retries'] == 1 and st['calls'] == 2, st)
        st = await page.evaluate("""(async () => { __tx.length = 0; const res = await Cronache.AI.adapter.listModels(Cronache.Core.providers[0]);
            return { list: res.list, tx: __tx.map(t => [t.kind, t.service]) }; })()""")
        check('aiAdapter.listModels(): elenco dal trasporto (richiesta models/gemini)', st['list'] == ['gemini-proxy-1'] and st['tx'] == [['models', 'gemini']], st)
        st = await page.evaluate("""(async () => { __tx.length = 0; const A = Cronache.AI.adapter;
            const g = await A.synthesizeSpeech({ engine: 'gemini', text: 'Benvenuti nella taverna.' });
            const e = await A.synthesizeSpeech({ engine: 'eleven', text: 'La porta cigola.' });
            return { g: g && g.duration, e: e && e.duration, tx: __tx.map(t => [t.kind, t.service, t.headers['xi-api-key'] || '']) }; })()""")
        check('aiAdapter.synthesizeSpeech(): Gemini TTS ed ElevenLabs restituiscono un AudioBuffer passando dal trasporto (tts/gemini, tts/elevenlabs con chiave pulita)',
              (st['g'] or 0) > 0.05 and (st['e'] or 0) > 0.05 and st['tx'] == [['tts', 'gemini', ''], ['tts', 'elevenlabs', FAKE['eleven']]], st)
        st = await page.evaluate("""(async () => { __tx.length = 0; const r = await Cronache.AI.adapter.request({ kind: 'models', service: 'locale', url: 'http://127.0.0.1:9/v1/models' });
            return { ok: r.ok, j: await r.json(), seen: __tx.length }; })()""")
        check('aiAdapter: le richieste all\'AI locale passano sempre dal trasporto predefinito (mai dal proxy)',
              st['ok'] and st['seen'] == 0 and st['j'] == {'data': [{'id': 'modello-locale-1'}]} and any(u.startswith('http://127.0.0.1:9/') for u in ctx.mocked), st)
        st = await page.evaluate("""(async () => { __mode.status = 400; let msg = '';
            try { await Cronache.AI.adapter.complete('s', [{ role: 'user', content: 'x' }]); } catch (e) { msg = e.message; }
            return { msg, diag: Cronache.Core.Diagnostics.entries() }; })()""")
        diag = json.dumps(st['diag'], ensure_ascii=False)
        check('errore HTTP 400 annotato nella diagnostica (servizio e codice, senza chiave, URL o corpo)',
              'HTTP 400' in diag and 'Gemini' in diag and FAKE['gemini'] not in diag and 'generativelanguage' not in diag and 'richiesta rifiutata' not in diag, diag[:300])
        st = await page.evaluate("""(() => { const A = Cronache.AI.adapter; let threw = '';
            try { A.setTransport({ name: 'rotto' }); } catch (e) { threw = e.name; }
            const kept = A.transportName; const back = A.setTransport(null);
            return { threw, kept, back, custom: A.custom }; })()""")
        check('trasporto non valido rifiutato (TypeError) senza toccare quello attivo; setTransport(null) torna al predefinito',
              st == {'threw': 'TypeError', 'kept': 'proxy-test', 'back': 'predefinito', 'custom': False}, st)
        n = len(ctx.mocked)
        text = await page.evaluate("Cronache.AI.adapter.complete('s', [{ role: 'user', content: 'x' }])")
        check('trasporto predefinito: fetch del browser (intercettato dal test, nessuna chiamata reale)',
              text == 'Risposta dal trasporto predefinito.' and any('generativelanguage.googleapis.com' in u for u in ctx.mocked[n:]), text)

        # ---------- 4. «Segnala problema» ----------
        await page.evaluate(f"""(() => {{ const C = Cronache.Core, g = C.game, P = C.providers;
            P[0].key = '{FAKE['gemini']}';
            const set = (name, key) => {{ const p = P.find(x => x.name === name); if (p) {{ p.key = key; p.on = true; }} }};
            set('Groq', '{FAKE['groq']}'); set('OpenRouter', '{FAKE['openrouter']}'); set('Mistral', '{FAKE['mistral']}');
            Cronache.Media.VoceBardo.setElKey('{FAKE['eleven']}');
            g.pl[0].nome = 'Brunilde Fiammacupa';
            g.world.place = 'Valle delle Ceneri';
            g.notes = 'SEGRETO11E-NOTE del gruppo'; g.secret = 'SEGRETO11E-TRAMA';
            g.secretPlot = {{ antagonist: 'SEGRETO11E-ANTAGONISTA', goal: 'SEGRETO11E-SCOPO', currentAct: 1, clues: ['SEGRETO11E-INDIZIO'], sown: [], twist: 'SEGRETO11E-SVOLTA' }};
            g.clocks = [{{ name: 'SEGRETO11E-OROLOGIO', current: 2, max: 6 }}];
            g.regiaPlan = 'SEGRETO11E-PIANO';
            g.scriptCampaign = {{ module: {{ id: 'libro', custom: true, title: 'SEGRETO11E-TITOLO-LIBRO', book: {{ name: 'SEGRETO11E-FILE.pdf', kind: 'pdf', pages: 3, parser: 'pdf.js' }},
              scenes: [{{ id: 'cap1', title: 'SEGRETO11E-CAPITOLO', readAloud: 'x', text: 'SEGRETO11E-TESTO-PDF: la torre crolla al tramonto del terzo giorno.', dmNotes: 'SEGRETO11E-DMNOTES: il re mente.' }}] }},
              currentSceneIndex: 0, completedScenes: [], strictScript: true }};
            g.scriptCampaign = C.cleanScriptCampaign(g.scriptCampaign);
            g.log.push({{ r: 'dm', t: 'SEGRETO11E-CRONACA: il drago dorme sotto la collina di vetro e sogna.' }});
            C.lobby.role = 'host'; C.lobby.roomCode = 'CRONACHE-QZ7K'; C.lobby.name = 'Mario'; C.lobby.status = 'aperta';
            sessionStorage.setItem('cronache_lobby', JSON.stringify({{ role: 'host', code: 'CRONACHE-QZ7K', name: 'Mario', id: 'x', camp: g.id }}));
            C.save(); }})()""")
        await page.evaluate(f"""(() => {{ const P = Cronache.Core.providers;
            setTimeout(() => {{ throw new Error('SIMULATO11E: chiave {FAKE['gemini']} e Bearer {FAKE['openrouter']} nella stanza CRONACHE-QZ7K'); }}, 0);
            Promise.reject(new Error('SIMULATO11E rifiuto: https://api.groq.com/openai/v1/models?key={FAKE['groq']}&room=QZ7K token={FAKE['mistral']} da file:///C:/Users/Mario/segreti.txt'));
            setTimeout(() => {{ throw new Error('SIMULATO11E per Brunilde Fiammacupa nella Valle delle Ceneri, elevenlabs {FAKE['eleven']}'); }}, 0);
            setTimeout(() => {{ JSON.parse(Cronache.Core.game.log[Cronache.Core.game.log.length - 1].t); }}, 0);
        }})()""")
        await page.wait_for_timeout(400)
        await page.set_viewport_size({'width': 390, 'height': 844})
        await page.wait_for_timeout(300)
        await open_menu(page)
        await page.click('#rpb')
        await poll(page, "document.querySelector('#rpd').open && /Versione app/.test(document.querySelector('#rpp').value) && !document.querySelector('#rpcopy').disabled", 6000)
        preview = await page.evaluate("document.querySelector('#rpp').value")
        ro = await page.evaluate("document.querySelector('#rpp').readOnly")
        await page.click('#rpcopy')
        await poll(page, "window.__copied !== null", 3000)
        copied = await page.evaluate("window.__copied")
        async with page.expect_download() as info:
            await page.click('#rpdl')
        download = await info.value
        path = os.path.join(tmp, download.suggested_filename)
        await download.save_as(path)
        saved = open(path, encoding='utf-8').read()
        check('«Segnala problema»: anteprima integrale in sola lettura, testo copiato e file scaricato identici',
              ro and preview and copied == preview and saved == preview, {'copia': copied == preview, 'file': saved == preview})
        check(f'file scaricato grimorio-report-{NOW_TS}.txt (nessun invio a server esterni)',
              download.suggested_filename == f'grimorio-report-{NOW_TS}.txt' and not ctx.unexpected, [download.suggested_filename, ctx.unexpected[:3]])
        need = ['Versione app: v11.0.0-beta.1', 'Service Worker: non usato (pagina aperta da file locale)', 'Archivio: IndexedDB', 'Viewport: 390×844',
                'Ruolo sessione: host', 'In linea', 'Wake Lock:', 'Browser: Chrome', 'Google Gemini: gemini-prova', 'Groq:', 'SIMULATO11E', '[chiave rimossa]',
                'https://api.groq.com', '[file locale]', '[omesso]', 'HTTP 400']
        check('report: versione, Service Worker, archivio, viewport, ruolo, browser, provider abilitati ed errori ripuliti presenti', not [n for n in need if n not in preview],
              [n for n in need if n not in preview])
        leaks = [v for v in list(FAKE.values()) + SECRET_MARKS if v in preview or v in copied or v in saved]
        leaks += [v[:12] for v in FAKE.values() if v[:12] in preview]
        check('report: ZERO chiavi API, note segrete, dmNotes, secretPlot, orologi, PDF, cronaca, nomi, codice stanza o percorsi del disco',
              not leaks and not re.search(r'https?://[^\s]*[?#]', preview) and 'Bearer sk' not in preview, leaks)
        check('report: il pezzo di cronaca citato da un SyntaxError è omesso per intero', 'omesso: conteneva testo della partita' in preview or '"…"' in preview,
              [line for line in preview.splitlines() if 'SyntaxError' in line][:2])
        store = await page.evaluate("""(async () => { const dump = [];
            for (const s of ['camps', 'pgs', 'kv']) dump.push(JSON.stringify(await Cronache.Core.storage.all(s)));
            return JSON.stringify(localStorage) + JSON.stringify(sessionStorage).replace(/CRONACHE-QZ7K|Mario/g, '') + dump.join(''); })()""")
        check('registro degli errori solo in memoria: niente in localStorage, sessionStorage o IndexedDB', 'SIMULATO11E' not in store and 'chiave rimossa' not in store)
        st = await page.evaluate("""(() => { for (let i = 0; i < 45; i++) Cronache.Core.Diagnostics.note('ia', { op: 'text', service: 'openai', status: 400 + (i % 99) });
            return Cronache.Core.Diagnostics.entries().length; })()""")
        check('registro circolare: al massimo 30 voci', st == 30, st)

        # ---------- 5. 390×844 ----------
        lay = await page.evaluate("""(() => { const d = document.querySelector('#rpd'), r = d.getBoundingClientRect(), small = [];
            ['#rpx', '#rpcopy', '#rpdl'].forEach(s => { const b = document.querySelector(s).getBoundingClientRect(); if (b.width < 44 || b.height < 44) small.push(s + ' ' + Math.round(b.width) + 'x' + Math.round(b.height)); });
            const out = [...d.querySelectorAll('*')].filter(e => { const b = e.getBoundingClientRect(); return b.width && (b.left < r.left - 1 || b.right > r.right + 1); }).map(e => e.id || e.className || e.tagName);
            return { inside: r.left >= 0 && r.right <= innerWidth, scroll: d.scrollWidth - d.clientWidth, page: document.documentElement.scrollWidth - innerWidth, out, small }; })()""")
        check('390×844: modale «Segnala problema» dentro lo schermo, senza sbordi orizzontali', lay['inside'] and lay['scroll'] <= 0 and lay['page'] <= 0 and not lay['out'], lay)
        check('390×844: comandi della modale ≥ 44×44 px', not lay['small'], lay['small'])
        await page.click('#rpx')
        await poll(page, "!document.querySelector('#rpd').open", 2000)
        await open_menu(page)
        lay = await page.evaluate("""(() => { const sec = document.querySelector('[aria-labelledby=ms5]'), sr = sec.getBoundingClientRect(), drawer = document.querySelector('#camps');
            const out = [], small = [];
            sec.querySelectorAll('*').forEach(e => { const r = e.getBoundingClientRect(); if (!r.width || !r.height) return;
              if (r.left < sr.left - 1 || r.right > sr.right + 1) out.push((e.id || e.className || e.tagName) + ':' + Math.round(r.right - sr.right)); });
            sec.querySelectorAll('button, select, summary').forEach(e => { if (e.closest('details:not([open])') && e.tagName !== 'SUMMARY') return; const r = e.getBoundingClientRect(); if (!r.width) return;
              if (r.height < 44 || r.width < 44) small.push((e.id || e.textContent.trim().slice(0, 20)) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height)); });
            const b = document.querySelector('#rpb').getBoundingClientRect(), v = document.querySelector('#appver').getBoundingClientRect();
            return { page: document.documentElement.scrollWidth - innerWidth, drawer: drawer.scrollWidth - drawer.clientWidth, out, small,
                     near: Math.abs((b.top + b.bottom) / 2 - (v.top + v.bottom) / 2) < 40 || v.top - b.bottom < 16 }; })()""")
        check('390×844: Impostazioni & Esporta con «Segnala problema» accanto alla versione, senza sbordi', lay['page'] <= 0 and lay['drawer'] <= 0 and not lay['out'] and lay['near'], lay)
        check('390×844: comandi di Impostazioni & Esporta ≥ 44×44 px', not lay['small'], lay['small'])
        await close_menu(page)
        await page.evaluate("(() => { const C = Cronache.Core; C.lobby.role = 'solo'; C.lobby.roomCode = ''; C.lobby.name = ''; sessionStorage.removeItem('cronache_lobby'); })()")
        st = await page.evaluate("""(async () => { Cronache.UI.mapOpen(true); await new Promise(r => setTimeout(r, 300));
            const open = Cronache.UI.Drawer.current; document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            await new Promise(r => setTimeout(r, 200)); const a = document.activeElement;
            return { open, closed: Cronache.UI.Drawer.current, id: a && a.id, mt: a && a.dataset && a.dataset.mt, visible: !!a && a !== document.body && a.getClientRects().length > 0 }; })()""")
        check('chiusura del cassetto della mappa: il fuoco torna su un comando visibile (Mappa della barra a schede), mai su #mapb',
              st['open'] == 'sb' and st['closed'] is None and st['id'] != 'mapb' and st['visible'], st)
        unexpected = [e for e in page_errors if 'SIMULATO11E' not in e and 'JSON' not in e]
        check('nessun errore di console o pageerror oltre a quelli simulati dal test', not console and not unexpected, (console + unexpected)[:4])
        check('nessuna richiesta di rete reale (tutte intercettate o bloccate dal test)', not ctx.unexpected, ctx.unexpected[:4])
    finally:
        await ctx.close()


# ------------------------------------------------------------------ 6. netAdapter + isolamento (ponte di runtime_fase3.py)
async def scenario_net(browser, tmp):
    argv = sys.argv[:]
    sys.argv = [argv[0], INDEX, os.path.join(tmp, 'fase3.json')]
    sys.path.insert(0, HERE)
    try:
        import runtime_fase3 as F3
    finally:
        sys.argv = argv
    secrets = ['SEGRETO11E-ANTAGONISTA', 'SEGRETO11E-OROLOGIO', 'SEGRETO11E-DMNOTES', 'SEGRETO11E-FILE.pdf', 'SEGRETO11E-CAPITOLO-DUE', 'SEGRETO11E-PIANO']
    book = {'id': 'libro', 'custom': True, 'title': 'Le Nebbie di Valdorn', 'subtitle': 'PDF di 6 pagine', 'category': 'Libro / PDF', 'synopsis': 'Libro: 2 capitoli.',
            'book': {'name': 'SEGRETO11E-FILE.pdf', 'kind': 'pdf', 'pages': 6, 'parser': 'pdf.js'},
            'scenes': [{'id': 'cap1', 'title': 'Capitolo 1: La cripta', 'readAloud': 'La cripta è fredda.', 'text': 'La cripta è fredda.', 'dmNotes': 'SEGRETO11E-DMNOTES: il sarcofago è vuoto.', 'pageStart': 1, 'pageEnd': 3},
                       {'id': 'cap2', 'title': 'SEGRETO11E-CAPITOLO-DUE', 'readAloud': 'Apertura.', 'text': 'La torre.', 'pageStart': 4, 'pageEnd': 6}]}
    campaign = {**F3.TABLE, 'master': {k: v for k, v in F3.TABLE['master'].items() if k != 'init'},
                'scriptCampaign': {'module': book, 'currentSceneIndex': 0, 'completedScenes': [], 'strictScript': True},
                'secretPlot': {'antagonist': 'SEGRETO11E-ANTAGONISTA', 'goal': 'x', 'currentAct': 1, 'clues': [], 'sown': [], 'twist': ''},
                'clocks': [{'name': 'SEGRETO11E-OROLOGIO', 'current': 2, 'max': 6}], 'regiaPlan': 'SEGRETO11E-PIANO'}
    run = F3.Run('netAdapter')
    bridge = F3.Bridge()
    try:
        ctxs, host, play, tv, code, ready = await F3.table(run, browser, bridge, campaign=campaign)
        check('netAdapter: Master, Giocatore e Schermo Tavolo collegati da un trasporto iniettato con Net.setTransport', ready)
        names = [await p.evaluate("({ name: Cronache.Net.adapter.name, custom: Cronache.Net.adapter.custom, kind: Cronache.Net.transportKind })") for p in (host, play, tv)]
        check('netAdapter: Net.setTransport registra il trasporto nel netAdapter su ogni dispositivo (nome «bridge», collegamento attivo)',
              all(n == {'name': 'bridge', 'custom': True, 'kind': 'bridge'} for n in names), names)
        st = await play.evaluate("""(async () => { const N = Cronache.Net.adapter; let threw = '', rejected = '';
            try { N.use({ name: 'senza-open' }); } catch (e) { threw = e.name; }
            const keep = N.name;
            const broken = { name: 'rotto', open: async () => ({ kind: 'x' }) };
            N.use(broken); try { await N.open({ code: 'X', id: 'y', isHost: false, onMessage() {}, onDown() {}, onStatus() {} }); } catch (e) { rejected = e.name; }
            const diag = JSON.stringify(Cronache.Core.Diagnostics.entries());
            N.use(null); const def = N.name; const custom = N.custom;
            return { threw, keep, rejected, def, custom, diag: /rete/.test(diag) && /apertura stanza/.test(diag) && !/CRONACHE-/.test(diag) }; })()""")
        check('netAdapter: contratto controllato (open mancante → TypeError; collegamento senza send/close rifiutato e annotato senza codice stanza); use(null) → auto',
              st == {'threw': 'TypeError', 'keep': 'bridge', 'rejected': 'TypeError', 'def': 'auto', 'custom': False, 'diag': True}, st)
        await F3.until(play, "document.querySelector('#log').textContent.length > 20", 6000)
        for name, page in (('Giocatore', play), ('Schermo Tavolo', tv)):
            found = await F3.everything(page)
            keys = await page.evaluate("['secretPlot', 'clocks', 'scriptCampaign', 'regiaPlan'].filter(k => k in Cronache.Core.game)")
            leaks = [x for x in secrets + F3.SECRETS if x in found]
            check(f'netAdapter, {name}: nessun segreto del Master nello stato, nel DOM o negli archivi', not leaks and not keys and 'dmNotes' not in found, [leaks, keys])
            wire = F3.wire(bridge, page, code)
            check(f'netAdapter, {name}: sul filo nessun segreto né campo privato (secretPlot, clocks, regiaPlan, scriptCampaign, dmNotes, nebbia, PF dei mostri)',
                  len(wire) > 200 and not [x for x in secrets + F3.SECRETS if x in wire] and not any(k in wire for k in ('dmNotes', 'secretPlot', '"clocks"', 'scriptCampaign', 'regiaPlan')),
                  [x for x in secrets + F3.SECRETS if x in wire])
        for e in run.errors: check('runtime del ponte: ' + e, False)
        for c in ctxs: await c.close()
    finally:
        bridge.stop()


# ------------------------------------------------------------------ 7. Service Worker attivo nel report (server HTTP locale)
async def scenario_http(browser):
    class Quiet(http.server.SimpleHTTPRequestHandler):
        extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.webmanifest': 'application/manifest+json', '.js': 'text/javascript', '.woff2': 'font/woff2'}

        def __init__(self, *a, **k):
            super().__init__(*a, directory=APP, **k)

        def log_message(self, *a):
            pass

    class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
        daemon_threads = True
        allow_reuse_address = True
    httpd = Server(('127.0.0.1', 0), Quiet)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    ctx = await browser.new_context(viewport={'width': 1280, 'height': 900}, reduced_motion='reduce')
    try:
        await ctx.route(lambda url: not url.startswith(('http://127.0.0.1', 'data:', 'blob:')), lambda route: route.abort('internetdisconnected'))
        await ctx.add_init_script(SEED)
        page = await ctx.new_page()
        base = f'http://127.0.0.1:{httpd.server_address[1]}/index.html'
        await page.goto(base, wait_until='load')
        ok = await poll(page, "(async () => { const r = await navigator.serviceWorker.getRegistration(); return !!(r && r.active && r.active.state === 'activated'); })()", 15000)
        await page.reload(wait_until='load')
        ok = ok and await poll(page, "!!navigator.serviceWorker.controller && !!window.Cronache && !!Cronache.UI.openReport", 8000)
        text = await page.evaluate("Cronache.UI.openReport()")
        version = await page.evaluate("Cronache.Core.APP_VERSION")
        line = next((l for l in text.splitlines() if l.startswith('Service Worker:')), '')
        check('server HTTP locale: il report mostra il Service Worker attivo che controlla la pagina e la cache della versione corrente',
              ok and line.startswith('Service Worker: attivo, controlla la pagina') and f'cache v{version}' in line and 'protocollo http' in text, line)
        check('server HTTP locale: report senza URL completi né porte del server', f':{httpd.server_address[1]}' not in text and '127.0.0.1' not in text, '')
    finally:
        await ctx.close()
        httpd.shutdown()


async def main_async(tmp):
    from playwright.async_api import async_playwright
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(args=['--allow-file-access-from-files'])
        try:
            print('== 2-5. chiavi API, aiAdapter, «Segnala problema», 390×844 e fuoco della mappa')
            await scenario_single(browser, tmp)
            print('== 6. netAdapter e isolamento dei segreti (tre dispositivi)')
            await scenario_net(browser, tmp)
            print('== 7. Service Worker nel report (server HTTP locale)')
            await scenario_http(browser)
        finally:
            await browser.close()


def main():
    t0 = time.perf_counter()
    print('GRIMORIO — check Fase 11E')
    before = git_status()
    print('== 1. statico')
    static_checks()
    tmp = tempfile.mkdtemp(prefix='grimorio11e-')
    try:
        asyncio.run(asyncio.wait_for(main_async(tmp), 300))
    except Exception as e:
        check('sessioni headless completate', False, f'{type(e).__name__}: {str(e).splitlines()[0][:300] if str(e) else ""}')
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    print('== repository pulito')
    after = git_status()
    if before is None or after is None:
        print('  ..  git non disponibile: controllo saltato')
    else:
        extra = sorted(set(after.splitlines()) - set(before.splitlines()))
        check('nessun file nuovo o modificato dal test (git status invariato)', not extra, extra[:5])
    print()
    print(f'Tempo totale: {time.perf_counter() - t0:.1f}s')
    if errors:
        print(f'CHECK 11E: {len(errors)} errori su {len(checks)} controlli.')
        for e in errors: print('  - ' + e)
        sys.exit(1)
    print(f'CHECK 11E OK: {len(checks)}/{len(checks)} controlli superati, 0 errori.')


if __name__ == '__main__':
    main()

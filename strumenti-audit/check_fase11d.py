#!/usr/bin/env python3
"""Verifica del Micro-step 11D di GRIMORIO: app installabile (manifest statico, icone PNG, Service Worker prudente),
font locali (zero CDN) e parità di versione. (smoke_check.py resta snello: questo script si lancia a parte.)

Controlli (Chromium headless su un server HTTP locale 127.0.0.1, nessuna rete esterna, nessun provider IA):
  1. parità esatta tra APP_VERSION di js/core/brand.js, Core.APP_VERSION in pagina e SW_VERSION di sw.js;
  2. Home da http://127.0.0.1/Cronache-DND/: zero richieste a domini esterni (Google Fonts sostituito dai .woff2
     locali, caricati davvero), zero errori di console, un solo <link rel="manifest"> statico e nessun manifest/icona
     generati in JS;
  3. manifest.webmanifest: 200, JSON valido, start_url e scope "./", icone any + maskable raggiungibili (200,
     image/png, dimensioni reali dei PNG uguali a "sizes"), apple-touch-icon 180×180;
  4. sw.js registrato con scope ./ e attivo, cache grimorio-v<versione> con tutta la precache, nessun 404 sul server,
     PDF.js assente dalla precache e salvato in cache al primo Engine.loadPdfLib();
  5. offline reale (context.set_offline dopo il primo caricamento + reload): la Home si apre dalla cache, portali e
     Avventura Rapida funzionano, font locali caricati, nessun errore bloccante;
  6. nuova versione di sw.js (il server la cambia) → banner «Nuova versione disponibile» visibile; «Dopo» lo chiude e
     torna al ricaricamento; a 390×844 in partita il banner sta nello schermo, senza sbordi, con comandi ≥ 44×44 px e
     senza coprire intestazione, composer e barra a schede; «Aggiorna» con il Narratore occupato rimanda e ricarica
     solo al controllerchange quando la partita è ferma;
  7. «Installa GRIMORIO» solo dopo beforeinstallprompt (nessun popup automatico), nel Menu ≡ → Impostazioni & Esporta;
  8. stessa app servita alla radice "/" (come su Cloudflare Pages): Service Worker e precache senza 404;
  9. file:// : nessuna registrazione, nessun errore di console, pulsanti PWA nascosti.
  Infine: git status invariato.

uso (dalla radice del repository):  python strumenti-audit/check_fase11d.py      (codice di uscita 0 solo con 0 errori)
"""
import asyncio, http.server, json, os, re, shutil, socketserver, struct, subprocess, sys, threading, time

sys.dont_write_bytecode = True
if os.name == 'nt' and not sys.flags.utf8_mode:
    sys.exit(subprocess.call([sys.executable, '-X', 'utf8', '-B'] + sys.argv))
if os.path.isdir('/opt/pw-browsers'): os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH', '/opt/pw-browsers')

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
APP = os.path.join(REPO, 'Cronache-DND')
INDEX = os.path.join(APP, 'index.html')

SEED = r"""
(() => {
  const gen = seed => { let s = seed; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s; }; };
  const rndMath = gen(987654321), rnd = gen(123456789);
  Math.random = () => rndMath() / 4294967296;
  crypto.getRandomValues = arr => { for (let i = 0; i < arr.length; i++) arr[i] = rnd() & (arr.BYTES_PER_ELEMENT === 1 ? 255 : arr.BYTES_PER_ELEMENT === 2 ? 65535 : 0xffffffff); return arr; };
  try { if (!localStorage.getItem('cr_voce')) localStorage.setItem('cr_voce', JSON.stringify({ on: false })); } catch (e) {}
})();
"""
# offline il browser segnala le richieste fallite: sono attese solo nello scenario offline
OFFLINE_NOISE = ('Failed to load resource', 'net::ERR_INTERNET_DISCONNECTED')
HOME_READY = "document.body.dataset.v === 'home' && !!window.Cronache && !!Cronache.UI && !!Cronache.Core.Pwa"
CACHE_KEYS = "(async () => { const out = {}; for (const k of await caches.keys()) out[k] = (await (await caches.open(k)).keys()).map(r => r.url); return out; })()"
SW_STATE = """(async () => { const r = await navigator.serviceWorker.getRegistration(); return r ? { scope: r.scope,
  active: r.active && r.active.state, waiting: !!r.waiting, controlled: !!navigator.serviceWorker.controller } : null; })()"""

errors, checks = [], []


def check(label, ok, detail=''):
    checks.append((label, bool(ok)))
    print(('  OK  ' if ok else '  KO  ') + label + ('' if ok or detail in ('', None) else f'  ({str(detail)[:300]})'))
    if not ok: errors.append(label)


def git_status():
    if not shutil.which('git'): return None
    res = subprocess.run(['git', 'status', '--porcelain', '--untracked-files=all'], cwd=REPO, capture_output=True, text=True, encoding='utf-8')
    return res.stdout if res.returncode == 0 else None


def versions():
    brand = open(os.path.join(APP, 'js', 'core', 'brand.js'), encoding='utf-8').read()
    sw = open(os.path.join(APP, 'sw.js'), encoding='utf-8').read()
    a = re.search(r"const APP_VERSION = '([^']+)'", brand)
    b = re.search(r"const SW_VERSION = '([^']+)'", sw)
    pre = re.findall(r"'([^']+)'", re.search(r'const PRECACHE = \[(.*?)\];', sw, re.S).group(1))
    return (a.group(1) if a else None), (b.group(1) if b else None), pre


def png_size(data):
    return struct.unpack('>II', data[16:24]) if data[:8] == b'\x89PNG\r\n\x1a\n' else None


# ------------------------------------------------------------------ server HTTP locale
class Server:
    """serve `root` su 127.0.0.1 (porta libera); annota ogni richiesta con lo stato; `bump` cambia i byte di sw.js"""

    def __init__(self, root):
        self.root, self.log, self.bump = root, [], 0
        outer = self

        class Handler(http.server.SimpleHTTPRequestHandler):
            extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.webmanifest': 'application/manifest+json',
                              '.woff2': 'font/woff2', '.js': 'text/javascript', '.png': 'image/png', '.css': 'text/css'}

            def __init__(self, *a, **k):
                super().__init__(*a, directory=outer.root, **k)

            def end_headers(self):
                self.send_header('Cache-Control', 'no-cache')
                super().end_headers()

            def do_GET(self):
                path = self.path.split('?')[0]
                if path.endswith('/sw.js') and outer.bump:
                    body = open(os.path.join(outer.root, path.lstrip('/').replace('/', os.sep)), 'rb').read() + f'\n// nuova versione di prova {outer.bump}\n'.encode()
                    self.send_response(200)
                    self.send_header('Content-Type', 'text/javascript')
                    self.send_header('Content-Length', str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)
                    outer.log.append((self.path, 200))
                    return
                super().do_GET()

            def log_request(self, code='-', size='-'):
                try: outer.log.append((self.path, int(code)))
                except (TypeError, ValueError): outer.log.append((self.path, 0))

            def log_message(self, *a):
                pass

        class TServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
            daemon_threads = True
            allow_reuse_address = True

        self.httpd = TServer(('127.0.0.1', 0), Handler)
        self.port = self.httpd.server_address[1]
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def url(self, path=''):
        return f'http://127.0.0.1:{self.port}/{path}'

    def missing(self):
        return [p for p, c in self.log if c == 404]

    def close(self):
        self.httpd.shutdown()
        self.httpd.server_close()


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


async def new_context(browser, server, console, external, viewport=(1280, 900)):
    ctx = await browser.new_context(viewport={'width': viewport[0], 'height': viewport[1]}, reduced_motion='reduce')
    own = f'http://127.0.0.1:{server.port}/'

    async def block(route):
        external.append(route.request.url)
        await route.abort('internetdisconnected')
    await ctx.route(lambda url: not url.startswith((own, 'data:', 'blob:')), block)
    ctx.on('request', lambda r: external.append(r.url) if not r.url.startswith((own, 'data:', 'blob:', 'chrome-extension:')) and r.url not in external else None)
    await ctx.add_init_script(SEED)
    return ctx


def watch(page, console, noise=()):
    page.on('console', lambda m: console.append(f'console.{m.type}: {m.text}') if m.type == 'error' and not any(n in m.text for n in noise) else None)
    page.on('pageerror', lambda e: console.append(f'pageerror {e.name}: {e.message}'))


async def overlap(page, sel_a, sel_b):
    return await page.evaluate("""([a, b]) => { const A = document.querySelector(a); const r = A && A.getBoundingClientRect();
      return [...document.querySelectorAll(b)].filter(e => e.offsetParent !== null || getComputedStyle(e).position === 'fixed').map(e => e.getBoundingClientRect())
        .filter(q => q.width && q.height && r && r.width && !(q.right <= r.left || q.left >= r.right || q.bottom <= r.top || q.top >= r.bottom)).length; }""", [sel_a, sel_b])


# ------------------------------------------------------------------ scenari
async def scenario_main(browser, server, app_v, sw_v, precache):
    base = server.url('Cronache-DND/')
    console, external = [], []
    ctx = await new_context(browser, server, console, external)
    page = await ctx.new_page()
    watch(page, console)
    await page.goto(base, wait_until='load')
    await poll(page, HOME_READY, 8000)

    # 1. versione
    runtime_v = await page.evaluate('Cronache.Core.APP_VERSION')
    check(f'parità di versione: APP_VERSION = Core.APP_VERSION = SW_VERSION ({sw_v})', app_v and app_v == sw_v == runtime_v, {'brand.js': app_v, 'pagina': runtime_v, 'sw.js': sw_v})

    # 2. Home: zero richieste esterne, font locali, link statici
    await page.evaluate('document.fonts.ready')
    st = await page.evaluate("""({
      fonts: [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family.replace(/"/g, '') + ' ' + f.weight).sort(),
      manifests: [...document.querySelectorAll('link[rel=manifest]')].map(l => l.getAttribute('href')),
      icons: [...document.querySelectorAll('link[rel~=icon], link[rel=apple-touch-icon]')].map(l => l.getAttribute('href')),
      sheets: [...document.querySelectorAll('link[rel=stylesheet]')].map(l => l.getAttribute('href')) })""")
    check('Home: zero richieste a domini esterni (nessun Google Fonts)', not external, external[:5])
    want = ['Cinzel 600', 'Cinzel 700', 'Cormorant Garamond 500', 'Cormorant Garamond 600', 'Figtree 400', 'Figtree 600']
    check('font locali .woff2 caricati (Cinzel, Cormorant Garamond, Figtree)', all(f in st['fonts'] for f in want), st['fonts'])
    check('fogli di stile solo locali e relativi', all(not re.match(r'^(https?:)?//|^/', h) for h in st['sheets']), st['sheets'])
    check('un solo <link rel="manifest"> statico e relativo, nessun manifest data: generato in JS', st['manifests'] == ['./manifest.webmanifest'], st['manifests'])
    check('icone statiche relative (nessuna icona data: generata in JS)', st['icons'] and all(h.startswith('./assets/icons/') for h in st['icons']), st['icons'])

    # 3. manifest e icone
    res = await page.request.get(base + 'manifest.webmanifest')
    mf = None
    try: mf = json.loads(await res.text())
    except ValueError: pass
    check('manifest.webmanifest: 200 e JSON valido', res.status == 200 and isinstance(mf, dict), res.status)
    mf = mf or {}
    check('manifest: start_url e scope relativi "./", display standalone, lang it, nome GRIMORIO',
          mf.get('start_url') == './' and mf.get('scope') == './' and mf.get('display') == 'standalone' and mf.get('lang') == 'it'
          and mf.get('name') == mf.get('short_name') == 'GRIMORIO' and mf.get('theme_color') and mf.get('background_color'), {k: mf.get(k) for k in ('start_url', 'scope', 'display', 'lang', 'name')})
    icons = list(mf.get('icons') or []) + [{'src': './assets/icons/apple-touch-icon-180.png', 'sizes': '180x180', 'purpose': 'apple-touch-icon'}]
    bad = []
    for icon in icons:
        r = await page.request.get(base + icon['src'].removeprefix('./'))
        size = png_size(await r.body()) if r.status == 200 else None
        w, h = (int(x) for x in icon['sizes'].split('x'))
        if r.status != 200 or not r.headers.get('content-type', '').startswith('image/png') or size != (w, h) or not icon['src'].startswith('./'):
            bad.append((icon['src'], r.status, size))
    purposes = {p for i in mf.get('icons') or [] for p in str(i.get('purpose', '')).split()}
    check(f'icone raggiungibili (200, PNG, dimensioni reali corrette): {len(icons)} file', not bad, bad)
    check('icone con purpose any e maskable', {'any', 'maskable'} <= purposes, purposes)

    # 4. Service Worker e precache
    ok = await poll(page, "navigator.serviceWorker.getRegistration().then(r => !!(r && r.active && r.active.state === 'activated'))", 15000, 200)
    sw = await page.evaluate(SW_STATE)
    check('sw.js registrato con scope ./ e attivo', ok and sw and sw['scope'] == base, sw)
    await poll(page, 'navigator.serviceWorker.controller !== null', 5000)
    cname = f'grimorio-v{sw_v}'
    keys = await page.evaluate(CACHE_KEYS)
    cached = {u.removeprefix(base) for u in keys.get(cname, [])}
    expect = {p.removeprefix('./') for p in precache}
    check(f'cache {cname} creata con tutta la precache ({len(expect)} voci)', cname in keys and expect <= cached, sorted(expect - cached)[:5] or list(keys))
    check('nessun 404 sul server (pagina, precache, manifest, icone)', not server.missing(), server.missing()[:5])
    pdf = {'vendor/pdf.min.js', 'vendor/pdf.worker.min.js'}
    check('PDF.js NON è nella precache iniziale', not (pdf & expect) and not (pdf & cached), sorted(pdf & cached))
    size = sum(os.path.getsize(os.path.join(APP, p.removeprefix('./').replace('/', os.sep))) for p in precache if p != './')
    print(f'  ..  precache: {len(precache)} voci, {size / 1024:.0f} KB (PDF.js escluso)')
    loaded = await page.evaluate("Cronache.Engine.loadPdfLib().then(() => true, e => String(e))")
    await poll(page, f"caches.open('{cname}').then(c => c.keys()).then(k => k.filter(r => /vendor\\/pdf(\\.worker)?\\.min\\.js$/.test(r.url)).length === 2)", 5000)
    keys = await page.evaluate(CACHE_KEYS)
    cached = {u.removeprefix(base) for u in keys.get(cname, [])}
    check('PDF.js salvato in cache al primo uso (Engine.loadPdfLib)', loaded is True and pdf <= cached, {'caricato': loaded, 'in cache': sorted(pdf & cached)})

    # 5. offline reale
    await ctx.set_offline(True)
    console.clear()
    await page.reload(wait_until='load')
    home = await poll(page, HOME_READY, 8000)
    watch_offline = [c for c in console if not any(n in c for n in OFFLINE_NOISE)]
    st = await page.evaluate("""document.fonts.ready.then(() => ({ v: document.body.dataset.v, h1: (document.querySelector('#home h1') || {}).textContent,
      fonts: [...document.fonts].filter(f => f.status === 'loaded').length, controlled: !!navigator.serviceWorker.controller }))""")
    check('offline: la Home di GRIMORIO si apre dalla cache del Service Worker', home and st['v'] == 'home' and st['h1'] == 'GRIMORIO' and st['controlled'], st)
    check('offline: font locali serviti dalla cache', st['fonts'] >= 6, st['fonts'])
    await page.click('#ptq')
    arch = await page.evaluate("(document.querySelector('#archg [data-arch]') || {dataset: {}}).dataset.arch || ''")
    await page.click(f'#archg [data-arch="{arch}"]')
    await page.click('#qgo')
    played = await poll(page, "document.body.dataset.v === 'play' && Cronache.Core.game && Cronache.Core.game.log.length > 0", 6000)
    check('offline: Avventura Rapida avviata senza rete', played, arch)
    check('offline: nessun errore bloccante (console.error / pageerror)', not watch_offline, watch_offline[:5])
    q = await page.evaluate("location.href")
    await page.goto(base + '?room=CRONACHE-TEST', wait_until='load')
    check('offline: un link con ?room=… apre comunque la app shell', await poll(page, "!!window.Cronache && !!Cronache.UI", 6000), q)
    await ctx.set_offline(False)
    await page.goto(base, wait_until='load')
    await poll(page, HOME_READY, 8000)
    await ctx.close()


async def scenario_update(browser, server):
    base = server.url('Cronache-DND/')
    console, external = [], []
    ctx = await new_context(browser, server, console, external, (390, 844))
    page = await ctx.new_page()
    watch(page, console)
    await page.goto(base, wait_until='load')
    await poll(page, HOME_READY, 8000)
    await poll(page, 'navigator.serviceWorker.controller !== null', 15000, 200)
    banner0 = await page.evaluate("document.querySelector('#pwaup').hidden")
    check('nessun banner di aggiornamento alla prima installazione', banner0 is True)

    # partita in corso (390×844) prima che arrivi la nuova versione
    await page.click('#ptq')
    arch = await page.evaluate("(document.querySelector('#archg [data-arch]') || {dataset: {}}).dataset.arch || ''")
    await page.click(f'#archg [data-arch="{arch}"]')
    await page.click('#qgo')
    await poll(page, "document.body.dataset.v === 'play' && Cronache.Core.game.log.length > 0", 6000)
    if await page.evaluate("(Cronache.UI.tourStep ?? -1) >= 0"):
        await page.click('#tourskip')
    await poll(page, "!Cronache.UI.busy && !Cronache.Engine.rolling", 8000)

    server.bump = 1
    await page.evaluate("Cronache.Core.Pwa.registration.update()")
    shown = await poll(page, "Cronache.Core.Pwa.updateWaiting && !document.querySelector('#pwaup').hidden", 15000, 200)
    check('nuova versione di sw.js → in attesa (nessun skipWaiting automatico) e banner «Nuova versione disponibile»',
          shown and (await page.evaluate(SW_STATE))['waiting'] and 'Nuova versione disponibile' in await page.inner_text('#pwaup'), await page.evaluate(SW_STATE))

    geo = await page.evaluate("""(() => { const b = document.querySelector('#pwaup').getBoundingClientRect();
      const btn = [...document.querySelectorAll('#pwaup button')].map(e => { const r = e.getBoundingClientRect(); return [e.id, Math.round(r.width), Math.round(r.height)]; });
      return { box: [b.left, b.top, b.right, b.bottom].map(Math.round), vw: innerWidth, vh: innerHeight, over: document.documentElement.scrollWidth - innerWidth, btn }; })()""")
    inside = geo['box'][0] >= 0 and geo['box'][1] >= 0 and geo['box'][2] <= geo['vw'] and geo['box'][3] <= geo['vh']
    check('390×844: banner dentro lo schermo e nessuno sbordo orizzontale', inside and geo['over'] <= 0, geo)
    check('390×844: «Aggiorna» e «Dopo» ≥ 44×44 px', len(geo['btn']) == 2 and all(w >= 44 and h >= 44 for _, w, h in geo['btn']), geo['btn'])
    covered = {sel: await overlap(page, '#pwaup', sel) for sel in ('.top #cmenu', '.top #sbt', '#in', '#go', '#qdice', '#mtab button')}
    check('390×844: il banner non copre intestazione, composer e barra a schede', not any(covered.values()), covered)

    # «Dopo»: si chiude, l'aggiornamento resta in attesa e il banner torna al ricaricamento
    await page.click('#pwalater')
    hidden = await page.evaluate("document.querySelector('#pwaup').hidden")
    await page.reload(wait_until='load')
    await poll(page, HOME_READY, 8000)
    back = await poll(page, "Cronache.Core.Pwa.updateWaiting && !document.querySelector('#pwaup').hidden", 8000)
    check('«Dopo» chiude il banner; la versione resta in attesa e il banner torna al ricaricamento', hidden is True and back, {'chiuso': hidden, 'di nuovo': back})

    # «Aggiorna» con il Narratore occupato: rinvio, nessuna ricarica finché la partita non è ferma
    await page.evaluate("window.__primaDellAggiornamento = true; Cronache.UI.busy = true")
    await page.click('#pwago')
    await page.wait_for_timeout(1500)
    st = await page.evaluate("({ same: window.__primaDellAggiornamento === true, waiting: Cronache.Core.Pwa.updateWaiting, toast: [...document.querySelectorAll('#toasts .toast')].some(t => /Aggiornamento in attesa/.test(t.textContent)) })")
    check('«Aggiorna» durante un turno del Narratore: avviso e nessuna ricarica', st['same'] and st['toast'], st)
    await page.evaluate("Cronache.UI.busy = false")
    reloaded = await poll(page, "window.__primaDellAggiornamento !== true && !!window.Cronache && !!Cronache.Core.Pwa", 10000, 200)
    await poll(page, HOME_READY + " || document.body.dataset.v === 'play'", 8000)
    sw = await page.evaluate(SW_STATE)
    after = await page.evaluate("({ hidden: document.querySelector('#pwaup').hidden, waiting: Cronache.Core.Pwa.updateWaiting })")
    check('partita ferma → SKIP_WAITING, ricarica al controllerchange e nuova versione attiva', reloaded and sw and not sw['waiting'] and sw['controlled'] and after['hidden'] and not after['waiting'], {'sw': sw, **after})

    # 7. installazione: pulsante solo dopo beforeinstallprompt, mai popup automatici
    await page.goto(base, wait_until='load')
    await poll(page, HOME_READY, 8000)
    pre = await page.evaluate("({ hidden: document.querySelector('#pwai').hidden, can: Cronache.Core.Pwa.canInstall })")
    await page.evaluate("""window.__prompted = 0; const e = new Event('beforeinstallprompt', { cancelable: true });
      e.prompt = async () => { window.__prompted++; }; e.userChoice = Promise.resolve({ outcome: 'accepted' }); window.__bip = e; dispatchEvent(e);""")
    st = await page.evaluate("({ hidden: document.querySelector('#pwai').hidden, prevented: window.__bip.defaultPrevented, prompted: window.__prompted, inMenu: !!document.querySelector('#ms5') && document.querySelector('#ms5').parentElement.contains(document.querySelector('#pwai')) })")
    check('«Installa GRIMORIO» nascosto finché il browser non lo consente', pre['hidden'] and not pre['can'], pre)
    check('beforeinstallprompt: nessun popup automatico, pulsante nel Menu ≡ → Impostazioni & Esporta', not st['hidden'] and st['prevented'] and st['prompted'] == 0 and st['inMenu'], st)
    await page.evaluate("Cronache.Core.Pwa.install()")
    st = await page.evaluate("({ prompted: window.__prompted, hidden: document.querySelector('#pwai').hidden })")
    check('il pulsante apre la richiesta del browser una sola volta e poi si nasconde', st['prompted'] == 1 and st['hidden'], st)
    check('nessun errore di console durante aggiornamento e installazione', not console, console[:5])
    await ctx.close()


async def scenario_root(browser):
    """l'app servita alla radice del dominio (come su Cloudflare Pages)"""
    server = Server(APP)
    try:
        console, external = [], []
        ctx = await new_context(browser, server, console, external)
        page = await ctx.new_page()
        watch(page, console)
        await page.goto(server.url(), wait_until='load')
        await poll(page, HOME_READY, 8000)
        ok = await poll(page, "navigator.serviceWorker.getRegistration().then(r => !!(r && r.active && r.active.state === 'activated'))", 15000, 200)
        sw = await page.evaluate(SW_STATE)
        keys = await page.evaluate(CACHE_KEYS)
        check('servita alla radice "/": Service Worker con scope "/" e precache senza 404',
              ok and sw['scope'] == server.url() and any(k.startswith('grimorio-v') for k in keys) and not server.missing(), {'sw': sw, '404': server.missing()[:5]})
        check('servita alla radice "/": zero richieste esterne e zero errori di console', not external and not console, (external + console)[:5])
        await ctx.close()
    finally:
        server.close()


async def scenario_file(browser):
    console = []
    ctx = await browser.new_context(viewport={'width': 1280, 'height': 900}, reduced_motion='reduce')
    await ctx.add_init_script(SEED)
    page = await ctx.new_page()
    watch(page, console)
    await page.goto('file:///' + INDEX.replace(os.sep, '/').lstrip('/'), wait_until='load')
    await poll(page, HOME_READY, 8000)
    await page.wait_for_timeout(600)
    st = await page.evaluate("""({ supported: Cronache.Core.Pwa.supported(), reg: Cronache.Core.Pwa.registration, pwai: document.querySelector('#pwai').hidden,
      pwaup: document.querySelector('#pwaup').hidden, ios: document.querySelector('#pwaios').hidden,
      manifests: document.querySelectorAll('link[rel=manifest]').length })""")
    check('file:// : nessuna registrazione del Service Worker, pulsanti PWA nascosti', not st['supported'] and st['reg'] is None and st['pwai'] and st['pwaup'] and st['ios'], st)
    check('file:// : zero errori di console (degradazione pulita)', not console, console[:5])
    await ctx.close()


async def main_async():
    from playwright.async_api import async_playwright
    app_v, sw_v, precache = versions()
    server = Server(REPO)
    try:
        async with async_playwright() as pw:
            browser = await pw.chromium.launch()
            try:
                print('== 1-5. versione, zero CDN, manifest e icone, Service Worker, offline')
                await scenario_main(browser, server, app_v, sw_v, precache)
                print('== 6-7. aggiornamento (banner) e installazione, 390×844')
                await scenario_update(browser, server)
                print('== 8. app servita alla radice "/"')
                await scenario_root(browser)
                print('== 9. file://')
                await scenario_file(browser)
            finally:
                await browser.close()
    finally:
        server.close()


def main():
    t0 = time.perf_counter()
    print('GRIMORIO — check Fase 11D')
    before = git_status()
    try:
        asyncio.run(asyncio.wait_for(main_async(), 240))
    except Exception as e:
        check('sessioni headless completate', False, f'{type(e).__name__}: {str(e).splitlines()[0][:300] if str(e) else ""}')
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
        print(f'FALLITO - {len(errors)} errori su {len(checks)} controlli:')
        for e in errors: print('  -', e)
        sys.exit(1)
    print(f'CHECK 11D OK: {len(checks)}/{len(checks)} controlli superati, 0 errori.')


if __name__ == '__main__':
    main()

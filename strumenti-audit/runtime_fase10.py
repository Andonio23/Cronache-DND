#!/usr/bin/env python3
"""Simulazione headless della Fase 10 (Rebranding «GRIMORIO» e rinnovamento cinematografico, sonoro e interattivo) via
file:// (Chromium, nessuna rete reale, casualità fissata):
a) home: marchio GRIMORIO (titolo, emblema SVG runico, motto, firma in fondo), i 4 portali nell'ordine nuovo con gli id
   della Fase 4, canvas d'atmosfera vivo solo sulla Home (fermo in partita e con prefers-reduced-motion), card «Storia in
   evidenza» che apre «Campagne & PDF», badge delle funzioni; eroe creato con l'Aspetto Fisico (capelli, occhi,
   corporatura, cicatrici, tratti) che arriva nel prompt del Narratore fin dal primo turno;
d) retry: un errore di rete transitorio seguito da una risposta valida non mostra errori (auto-retry silenzioso, una sola
   volta); due errori di fila danno un messaggio chiaro senza gergo e il pulsante «Riprova»; lo scheletro di attesa compare
   mentre il Narratore scrive.
uso: python -I runtime_fase10.py <index_progetto.html> <out.json> [cartella_screenshot]
(FASE10_ONLY=home,retry per un solo scenario)
"""
import json, os, sys, asyncio
if os.path.isdir('/opt/pw-browsers'): os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH', '/opt/pw-browsers')
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from runtime_test import INIT
from runtime_play import SEED, sse
from runtime_fase1 import Run

PROJ, OUT = sys.argv[1], sys.argv[2]
SHOTS = sys.argv[3] if len(sys.argv) > 3 else None
ONLY = set(filter(None, os.environ.get('FASE10_ONLY', '').split(',')))
# il browser annota in console le risposte di rete fallite simulate dal test: non sono errori dell'app
NET_NOISE = ('Failed to load resource', 'net::ERR_')


async def ev(page, js):
    return await page.evaluate(js)


async def shot(page, name):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        await page.screenshot(path=os.path.join(SHOTS, name + '.png'))


async def idle(page):
    for _ in range(120):
        await page.wait_for_timeout(150)
        if await ev(page, "!Cronache.UI.busy && !Cronache.Engine.rolling && !document.querySelector('#go').classList.contains('stop')"):
            await page.wait_for_timeout(250)
            if await ev(page, '!Cronache.UI.busy && !Cronache.Engine.rolling'): return


def prompt_of(body):
    try:
        data = json.loads(body)
        return '\n'.join(m.get('content', '') if isinstance(m.get('content'), str) else json.dumps(m.get('content')) for m in data.get('messages', []))
    except Exception:
        return body


async def setup(pw, run, plan=None, viewport=(1366, 900), motion='reduce', init_js=(), touch=False, delay=0):
    """plan: lista di risposte per le richieste del Narratore ('ABORT' = errore di rete, '502' = errore del server,
    altrimenti il testo in streaming); oltre la lista risponde con un testo neutro"""
    browser = await pw.chromium.launch(args=['--allow-file-access-from-files'])
    ctx = await browser.new_context(viewport={'width': viewport[0], 'height': viewport[1]}, reduced_motion=motion, has_touch=touch, is_mobile=touch)
    page = await ctx.new_page()
    page.on('console', lambda m: run.errors.append(f'{run.name}: console.error {m.text}') if m.type == 'error' and 'fonts.g' not in m.text and not any(n in m.text for n in NET_NOISE) else None)
    page.on('pageerror', lambda e: run.errors.append(f'{run.name}: {e.name}: {e.message}'))
    run.bodies, run.other = [], 0
    plan = list(plan or [])

    async def handle(route):
        req = route.request
        if req.method == 'OPTIONS':
            await route.fulfill(status=204, headers={'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
            return
        body = req.post_data or ''
        low = body[:8000].lower()
        if 'archivista' in low or 'lungo termine' in low or '"response_format"' in body or 'prepara la trama segreta' in body.lower():
            run.other += 1
            text = json.dumps({'place': 'Locanda del Cinghiale', 'time': 'sera', 'quests': [], 'npcs': [], 'foes': [], 'chronicle': 'Gli eroi arrivano.'})
            await route.fulfill(status=200, headers={'content-type': 'text/event-stream', 'access-control-allow-origin': '*'}, body=sse(text))
            return
        run.bodies.append(body)
        step = plan[run.n] if run.n < len(plan) else 'Il vento soffia tra le colonne spezzate. Cosa fai?'
        run.n += 1
        if delay: await asyncio.sleep(delay)
        if step == 'ABORT':
            await route.abort('connectionfailed')
        elif step == '502':
            await route.fulfill(status=502, headers={'content-type': 'application/json', 'access-control-allow-origin': '*'}, body='{"error":{"message":"bad gateway"}}')
        else:
            await route.fulfill(status=200, headers={'content-type': 'text/event-stream', 'access-control-allow-origin': '*'}, body=sse(step))
    await ctx.route('https://api.groq.com/**', handle)
    await ctx.add_init_script(SEED)
    for js in init_js: await ctx.add_init_script(js)
    await ctx.add_init_script(INIT)
    await page.goto('file://' + os.path.abspath(PROJ), wait_until='load')
    await page.wait_for_timeout(1200)
    return browser, ctx, page


async def skip_tour(page):
    await page.wait_for_timeout(500)
    if await ev(page, 'Cronache.UI.tourStep') >= 0:
        await page.click('#tourskip')
    await page.wait_for_timeout(150)


async def quick(page, arch='mistico'):
    await page.click('#ptq')
    await page.click(f'#archg [data-arch="{arch}"]')
    await page.click('#qgo')
    await page.wait_for_timeout(900)
    await skip_tour(page)


async def act(page, text):
    await page.fill('#in', text)
    await page.click('#go')
    await page.wait_for_timeout(250)
    await idle(page)


# ======================= a) Home GRIMORIO, portali, atmosfera, Aspetto Fisico nel prompt =======================
async def home_run(pw, run):
    browser, ctx, page = await setup(pw, run, motion='no-preference')
    await page.wait_for_timeout(600)
    st = await ev(page, """({ title: document.title, brand: Cronache.Core.APP_BRAND && { name: Cronache.Core.APP_BRAND.name, tag: Cronache.Core.APP_BRAND.tagline, svg: /<svg[^>]*viewBox/.test(Cronache.Core.APP_BRAND.crestSvg()) },
        h1: document.querySelector('#home h1').textContent, tag: document.querySelector('#home .tagl').textContent,
        crest: !!document.querySelector('#home .bcrest svg') && document.querySelector('#home .bcrest svg').getBBox().width > 0,
        sign: document.querySelector('#home .foot [data-brand=sign]').textContent, apple: document.querySelector('meta[name=apple-mobile-web-app-title]').content,
        paths: [...document.querySelectorAll('.paths [role=tab]')].map(t => t.id + ':' + t.dataset.path + ':' + t.querySelector('b').textContent),
        sel: document.querySelector('.paths [aria-selected=true]').dataset.path,
        badges: document.querySelectorAll('#home .hfb li').length,
        fx: Cronache.UI.HomeFx.running, frames: Cronache.UI.HomeFx.frames, canvas: !!document.querySelector('#hfx').getContext })""")
    run.check('marchio centralizzato: APP_BRAND «GRIMORIO» con motto ed emblema SVG; titolo, intestazione, firma e meta allineati',
              st['brand'] == {'name': 'GRIMORIO', 'tag': 'Il tuo tavolo, ovunque', 'svg': True} and st['title'] == 'GRIMORIO' and st['h1'] == 'GRIMORIO'
              and st['tag'] == 'Il tuo tavolo, ovunque' and st['crest'] and 'GRIMORIO' in st['sign'] and st['apple'] == 'GRIMORIO', st)
    run.check('4 portali in ordine (Avventura Rapida, Campagne & PDF, Crea il tuo Eroe, Tavolo & Amici) con gli id della Fase 4',
              st['paths'] == ['ptq:q:Avventura Rapida', 'pts:s:Campagne & PDF', 'ptc:c:Crea il tuo Eroe', 'ptm:m:Tavolo & Amici'] and st['sel'] == 'q' and st['badges'] >= 6, st)
    run.check('canvas d\'atmosfera vivo sulla Home (braci e polvere dorata)', st['fx'] and st['frames'] > 3, st)
    await shot(page, 'f10-01-home')
    # card «Storia in evidenza»
    feat = await ev(page, "document.querySelector('#hfeat [data-hfeat]').dataset.hfeat")
    await page.click('#hfeat [data-hfeat]')
    await page.wait_for_timeout(300)
    st = await ev(page, "({ sel: document.querySelector('.paths [aria-selected=true]').dataset.path, sc: document.querySelector('#scg [aria-checked=true]')?.dataset.sc, go: document.querySelector('#scgo')?.dataset.scgo })")
    run.check('«Storia in evidenza» apre «Campagne & PDF» con la storia già scelta', st == {'sel': 's', 'sc': feat, 'go': feat}, st)
    # in partita il canvas si ferma
    await quick(page)
    await page.wait_for_timeout(300)
    f1 = await ev(page, 'Cronache.UI.HomeFx.frames')
    await page.wait_for_timeout(500)
    st = await ev(page, "({ running: Cronache.UI.HomeFx.running, frames: Cronache.UI.HomeFx.frames, v: document.body.dataset.v })")
    run.check('in partita l\'animazione della Home è sospesa (risparmio batteria)', st['v'] == 'play' and not st['running'] and st['frames'] == f1, st)
    await ev(page, "Cronache.UI.navigate('home')")
    await page.wait_for_timeout(400)
    run.check('tornando alla Home l\'atmosfera riparte', await ev(page, 'Cronache.UI.HomeFx.running'))
    await browser.close()

    # prefers-reduced-motion: un solo fotogramma fermo
    run2 = Run('home-ridotto')
    browser, ctx, page = await setup(pw, run2, motion='reduce')
    st = await ev(page, "({ running: Cronache.UI.HomeFx.running, frames: Cronache.UI.HomeFx.frames })")
    run.check('con prefers-reduced-motion il canvas della Home non anima', not st['running'] and st['frames'] == 0, st)
    # Crea il tuo Eroe: Aspetto Fisico nel wizard e nel prompt del Narratore
    await page.click('#ptc')
    await page.click('#npg')
    await page.wait_for_timeout(300)
    fields = await ev(page, "['capelli', 'occhi', 'corporatura', 'cicatrici', 'tratti'].filter(k => document.querySelector(`#edb [data-e='${k}']`))")
    head = await ev(page, "[...document.querySelectorAll('#edb [data-et=id] h3')].map(h => h.textContent)")
    run.check('wizard «Crea il tuo Eroe»: sezione «Aspetto Fisico» con capelli, occhi, corporatura, cicatrici e tratti',
              fields == ['capelli', 'occhi', 'corporatura', 'cicatrici', 'tratti'] and 'Aspetto Fisico' in head, {'f': fields, 'h': head})
    for key, val in (('nome', 'Velia Corvonero'), ('capelli', 'corvini, raccolti in una treccia'), ('occhi', 'verde bottiglia'),
                     ('corporatura', 'asciutta e scattante'), ('cicatrici', 'tre graffi paralleli sul collo'), ('tratti', 'tatuaggio a forma di luna sul polso')):
        await page.fill(f"#edb [data-e='{key}']", val)
    await page.click('#edback')
    await page.wait_for_timeout(300)
    rid = await ev(page, "Cronache.Core.roster.find(p => p.nome === 'Velia Corvonero')?.id || ''")
    saved = await ev(page, "(() => { const p = Cronache.Core.roster.find(p => p.nome === 'Velia Corvonero'); return p ? [p.capelli, p.occhi, p.corporatura, p.cicatrici, p.tratti] : null; })()")
    run.check('l\'Aspetto Fisico resta nella scheda salvata', saved == ['corvini, raccolti in una treccia', 'verde bottiglia', 'asciutta e scattante', 'tre graffi paralleli sul collo', 'tatuaggio a forma di luna sul polso'], saved)
    await page.click('#pts')
    await page.select_option('#schero', 'r:' + rid)
    await page.select_option('#scmode', 'adattiva')
    await page.click('#scg [data-sc]')
    await page.click('#scgo')
    await page.wait_for_timeout(900)
    await skip_tour(page)
    await act(page, 'Mi guardo intorno con attenzione.')
    prompt = prompt_of(run2.bodies[0]) if run2.bodies else ''
    run.check('Aspetto Fisico nel prompt del Narratore fin dal primo turno',
              all(w in prompt for w in ('Aspetto fisico', 'corporatura asciutta e scattante', 'capelli corvini', 'occhi verde bottiglia', 'cicatrici tre graffi', 'tratti distintivi tatuaggio')), prompt[:200])
    run.errors += run2.errors
    await browser.close()


# ======================= d) auto-retry silenzioso e attese pulite =======================
async def retry_run(pw, run):
    browser, ctx, page = await setup(pw, run, plan=['ABORT', 'La porta cigola e si apre su un corridoio buio. Cosa fai?', '502', '502', 'Il silenzio torna. Cosa fai?'], delay=0.6)
    await quick(page)
    await page.fill('#in', 'Apro la porta della cripta.')
    await page.click('#go')
    await page.wait_for_timeout(350)
    st = await ev(page, "({ skel: !!document.querySelector('#log .live .skel i'), typ: !!document.querySelector('#log .live .typ, #log .typ') })")
    run.check('scheletro di attesa nella bolla del Narratore mentre arriva la risposta', st['skel'], st)
    await idle(page)
    st = await ev(page, """({ err: document.querySelector('#err').textContent, last: Cronache.Core.game.log.at(-1), retry: Cronache.AI.retryCount,
        toasts: document.querySelector('#toasts').innerText })""")
    run.check('errore di rete transitorio: un solo nuovo tentativo silenzioso e la risposta arriva senza errori',
              run.n == 2 and st['retry'] == 1 and not st['err'] and st['last']['r'] == 'dm' and 'corridoio buio' in st['last']['t'] and 'Riprova' not in st['toasts'], st)
    await act(page, 'Avanzo nel corridoio.')
    st = await ev(page, """({ err: document.querySelector('#err').textContent, retry: Cronache.AI.retryCount, last: Cronache.Core.game.log.at(-1).r,
        toast: [...document.querySelectorAll('#toasts .toast')].map(t => t.innerText).join(' | '), again: !!document.querySelector('#toasts .tacts .pri') })""")
    run.check('doppio fallimento: messaggio chiaro senza gergo tecnico (nessun nome di modello o codice) e pulsante «Riprova»',
              run.n == 4 and st['retry'] == 2 and st['err'] and not any(w in st['err'] for w in ('Groq', 'modello-test', '502', 'provider', 'HTTP')) and 'Riprova' in st['toast'] and st['again'], st)
    await page.click('#toasts .tacts .pri')
    await page.wait_for_timeout(300)
    await idle(page)
    st = await ev(page, "({ last: Cronache.Core.game.log.at(-1), err: document.querySelector('#err').textContent })")
    run.check('«Riprova» ripete la richiesta e la storia continua', run.n == 5 and st['last']['r'] == 'dm' and 'silenzio' in st['last']['t'] and not st['err'], st)
    await shot(page, 'f10-02-retry')
    await browser.close()


SCENARIOS = [('home', home_run), ('retry', retry_run)]


async def main():
    async with async_playwright() as pw:
        runs = []
        for name, fn in SCENARIOS:
            if ONLY and name not in ONLY: continue
            run = Run(name)
            try:
                await asyncio.wait_for(fn(pw, run), 240)
            except Exception as e:
                run.errors.append(f'{name}: simulazione interrotta: {type(e).__name__}: {str(e).splitlines()[0][:300] if str(e) else ""}')
            runs.append(run)
    out = {'controlli': [c for r in runs for c in r.checks], 'errori': [e for r in runs for e in r.errors]}
    json.dump(out, open(OUT, 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    ok = sum(c['ok'] for c in out['controlli'])
    print(f"Fase 10: {ok}/{len(out['controlli'])} controlli superati, {len(out['errori'])} errori")
    if os.environ.get('AUDIT_VERBOSE'):
        sys.stdout.reconfigure(errors='replace')
        for c in out['controlli']: print('  ', 'OK ' if c['ok'] else 'KO ', c['controllo'], c.get('dettaglio', ''))
    for e in out['errori']: print('  -', e)
    sys.exit(1 if out['errori'] else 0)

if __name__ == '__main__': asyncio.run(main())

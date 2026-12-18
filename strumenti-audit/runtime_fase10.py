#!/usr/bin/env python3
"""Simulazione headless della Fase 10 (Rebranding «GRIMORIO» e rinnovamento cinematografico, sonoro e interattivo) via
file:// (Chromium, nessuna rete reale, casualità fissata):
a) home: marchio GRIMORIO (titolo, emblema SVG runico, motto, firma in fondo), i 4 portali nell'ordine nuovo con gli id
   della Fase 4, canvas d'atmosfera vivo solo sulla Home (fermo in partita e con prefers-reduced-motion), card «Storia in
   evidenza» che apre «Campagne & PDF», badge delle funzioni; eroe creato con l'Aspetto Fisico (capelli, occhi,
   corporatura, cicatrici, tratti) che arriva nel prompt del Narratore fin dal primo turno;
b) dadi: d4–d20 atterrano esattamente sulla faccia estratta; sequenza in 3 battute (d20 → bonus uno alla volta → totale →
   verdetto contro la CD) con vibrazione [18, 25, 12], bagliore «Superata» / bordo cremisi «NAT 1 · Fallita»; un tiro vero
   dalla scheda passa dai dadi 3D con caratteristica e competenza; l'interruttore «Animazione 3D» e prefers-reduced-motion
   tornano al vassoio rapido;
c) suono: Sound Engine Web Audio (6 paesaggi, crossfade, volume salvato, auto-atmosfera battaglia ↔ ambiente, bioma dal
   testo, 10 effetti) senza errori; 6 profili voce con nome e «Ascolta anteprima» (timbro proprio, scelta invariata),
   velocità 2.0x salvata in localStorage, vecchi preset convertiti;
d) retry: un errore di rete transitorio seguito da una risposta valida non mostra errori (auto-retry silenzioso, una sola
   volta); due errori di fila danno un messaggio chiaro senza gergo e il pulsante «Riprova»; lo scheletro di attesa compare
   mentre il Narratore scrive.
uso: python -I runtime_fase10.py <index_progetto.html> <out.json> [cartella_screenshot]
(FASE10_ONLY=home,dadi,suono,retry per un solo scenario)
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


async def setup(pw, run, plan=None, viewport=(1366, 900), motion='reduce', init_js=(), touch=False, delay=0, seed=SEED):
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
    await ctx.add_init_script(seed)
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


# registratore delle vibrazioni e della sintesi vocale (con intonazione)
# il seme di runtime_play riscrive le preferenze a ogni caricamento: per provare la persistenza si applica solo al primo
_SEED_STORE = "  try {\n    localStorage.setItem('cr_cfg'"
assert _SEED_STORE in SEED, 'runtime_play.SEED è cambiato: aggiorna runtime_fase10.py'
SEED_ONCE = SEED.replace(_SEED_STORE, "  if (!sessionStorage.getItem('f10seed')) try {\n    sessionStorage.setItem('f10seed', '1');\n    localStorage.setItem('cr_cfg'")
VIBRATE = r"""(() => { window.__vib = []; try { Object.defineProperty(Navigator.prototype, 'vibrate', { configurable: true, value(p) { window.__vib.push(p); return true; } }); } catch (e) {} })();"""
TTS_PITCH = r"""(() => {
  window.__tts = []; let current = null, timer = 0;
  const finish = () => { const u = current; current = null; clearTimeout(timer); if (u && u.onend) u.onend({}); };
  const fake = { get speaking() { return !!current; }, pending: false, paused: false, onvoiceschanged: null,
    getVoices: () => [], addEventListener() {}, removeEventListener() {},
    speak(u) { window.__tts.push({ text: String(u.text || ''), rate: Math.round(u.rate * 100) / 100, pitch: Math.round(u.pitch * 100) / 100 });
      if (current) finish(); current = u; setTimeout(() => u.onstart && u.onstart({}), 5); timer = setTimeout(finish, 300); },
    cancel() { finish(); }, pause() {}, resume() {} };
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, get: () => fake });
  try { if (!sessionStorage.getItem('f10voce')) { sessionStorage.setItem('f10voce', '1');
    localStorage.setItem('cr_voce', JSON.stringify({ on: true, engine: 'browser', vol: 80, preset: 'oracolo' })); } } catch (e) {}
})();"""
# osservatore della sequenza dei dadi 3D: chip e verdetto con l'istante in cui compaiono
WATCH = """(() => { window.__d3 = []; const box = document.querySelector('#d3d');
  new MutationObserver(() => { const chips = [...box.querySelectorAll('.d3s .d3k')].map(c => c.firstChild.textContent), v = box.querySelector('.d3v');
    const last = window.__d3.at(-1), now = { chips, verdict: v ? v.textContent : '', cls: box.className, hidden: box.hidden, t: performance.now() };
    if (!last || last.chips.join() !== chips.join() || last.verdict !== now.verdict || last.hidden !== now.hidden || last.cls !== now.cls) window.__d3.push(now); })
    .observe(box, { subtree: true, childList: true, characterData: true, attributes: true }); })()"""


async def open_menu(page):
    if not await ev(page, "document.body.classList.contains('cl')"):
        await page.click('#cmenu')
        await page.wait_for_timeout(450)


async def close_menu(page):
    if await ev(page, "document.body.classList.contains('cl')"):
        await page.keyboard.press('Escape')
        await page.wait_for_timeout(400)


async def roll_seq(page, js):
    await ev(page, 'window.__d3.length = 0; window.__vib.length = 0')
    await ev(page, js)
    await page.wait_for_timeout(200)
    await idle(page)
    return await ev(page, "({ seq: window.__d3, vib: window.__vib, last: Cronache.UI.Dice3D.last, rolling: Cronache.Engine.rolling, hidden: document.querySelector('#d3d').hidden })")


def steps_of(seq):
    """ordine in cui le chip sono comparse (una alla volta) e il verdetto finale"""
    order, seen = [], []
    for item in seq:
        if len(item['chips']) == len(seen) + 1 and item['chips'][:len(seen)] == seen:
            seen = item['chips']; order.append(seen[-1])
    verdicts = [i for i in seq if i['verdict'] and ' v-' in i['cls']]
    return order, (verdicts[-1] if verdicts else {})


# ======================= b) dadi 3D teatrali =======================
async def dice_run(pw, run):
    browser, ctx, page = await setup(pw, run, motion='no-preference', init_js=(VIBRATE,))
    await quick(page)
    st = await ev(page, """(() => { const D = Cronache.UI.Dice3D, bad = [];
        for (const s of [4, 6, 8, 10, 12, 20]) { if (D.shapeFor(s).faces.length !== s) bad.push('facce d' + s); for (let v = 1; v <= s; v++) if (D.topFace(s, v) !== v) bad.push('d' + s + '=' + v); }
        return { bad, enabled: D.enabled(), canvas: !!document.querySelector('#d3d') }; })()""")
    run.check('d4, d6, d8, d10, d12 e d20 sono poliedri veri e a dado fermo mostrano esattamente la faccia estratta (tutte le facce)',
              not st['bad'] and st['enabled'] and st['canvas'], st)
    await ev(page, WATCH)
    r = await roll_seq(page, "void Cronache.Engine.showDice([{ s: 20, v: 14 }], 'Prova di Furtività', '19 · successo', false, { natural: 14, mods: [['DES', 3], ['Competenza', 2]], total: 19, dc: 15 })")
    order, verdict = steps_of(r['seq'])
    times = [i['t'] for i in r['seq'] if i['chips']]
    run.check('sequenza a 3 battute: «d20: 14» → «+3» → «+2» → «= 19», una chip alla volta',
              order == ['d20: 14', '+3', '+2', '= 19'] and len(times) >= 4 and times == sorted(times), {'order': order})
    run.check('verdetto «Superata · CD 15» con bagliore d\'oro, vibrazione [18, 25, 12] al lancio e overlay chiuso a fine sequenza',
              verdict.get('verdict') == 'Superata · CD 15' and 'v-ok' in verdict.get('cls', '') and [18, 25, 12] in r['vib'] and r['hidden'] and not r['rolling'],
              {'verdict': verdict, 'vib': r['vib']})
    r = await roll_seq(page, "void Cronache.Engine.showDice([{ s: 20, v: 1 }], 'Tiro salvezza', '4 · fallimento', false, { natural: 1, mods: [['COS', 1], ['Competenza', 2]], total: 4, dc: 15 })")
    order, verdict = steps_of(r['seq'])
    run.check('NAT 1 contro CD 15: «NAT 1 · Fallita · CD 15» con bordo cremisi e vibrazione d\'errore',
              order == ['d20: 1', '+1', '+2', '= 4'] and verdict.get('verdict') == 'NAT 1 · Fallita · CD 15' and 'v-fumble' in verdict.get('cls', '') and [70, 40, 70] in r['vib'],
              {'order': order, 'verdict': verdict, 'vib': r['vib']})
    await ev(page, "window.__shotD3 = true")
    await ev(page, "void Cronache.UI.Dice3D.play({ dice: [{ s: 20, v: 20 }], label: 'Attacco con Spada lunga', info: { natural: 20, mods: [['FOR', 3], ['Competenza', 2]], total: 25, dc: 13, target: 'CA', success: true, okText: 'Colpo critico' }, speed: 0.5, hold: true })")
    await page.wait_for_timeout(1500)
    await shot(page, 'f10-03-dadi3d')
    st = await ev(page, "({ v: document.querySelector('#d3d .d3v').textContent, cls: document.querySelector('#d3d').className })")
    run.check('NAT 20 su un attacco: «NAT 20! Colpo critico · CA 13» con bagliore e scintille', st['v'] == 'NAT 20! Colpo critico · CA 13' and 'v-crit' in st['cls'], st)
    await page.mouse.click(683, 450)
    await page.wait_for_timeout(300)
    # tiro vero dalla scheda: caratteristica + competenza scomposte, stesso totale del registro
    r = await roll_seq(page, "void Cronache.UI.freeRoll({ pg: 0, ref: 'sk:arcano', adv: 0 })")
    order, _ = steps_of(r['seq'])
    line = await ev(page, "Cronache.Core.game.log.at(-1).t")
    import re as _re
    m = _re.search(r'd20 \[(\d+)\] ([+−-]) ?(\d+) = (\d+)', line or '')
    run.check('un tiro vero dalla scheda («Arcano») passa dai dadi 3D: d20, INT, Competenza e lo stesso totale del registro',
              m and order and order[0] == f'd20: {m.group(1)}' and order[-1] == f'= {m.group(4)}' and len(order) >= 3 and r['last']['steps'] == order, {'order': order, 'line': line})
    # interruttore «Animazione 3D» nel Menu ≡ → Impostazioni & Esporta
    await open_menu(page)
    st = await ev(page, """(() => { const b = document.querySelector('#d3dt'), r = b.getBoundingClientRect();
        return { sec: b.closest('.msec').querySelector('h4').textContent, pressed: b.getAttribute('aria-pressed'), state: b.querySelector('.d3dst').textContent, big: r.height >= 43.5 && r.width >= 43.5 }; })()""")
    await page.click('#d3dt')
    st2 = await ev(page, "({ pressed: document.querySelector('#d3dt').getAttribute('aria-pressed'), saved: localStorage.getItem('grimorio_dadi3d'), enabled: Cronache.UI.Dice3D.enabled() })")
    run.check('interruttore «Animazione 3D dei dadi» nel Menu ≡ → Impostazioni & Esporta (≥ 44px), salvato in localStorage',
              st['sec'] == 'Impostazioni & Esporta' and st['pressed'] == 'true' and st['state'] == 'Attiva' and st['big']
              and st2 == {'pressed': 'false', 'saved': '0', 'enabled': False}, [st, st2])
    await close_menu(page)
    plays = await ev(page, 'Cronache.UI.Dice3D.plays')
    await ev(page, "window.__tray = 0; new MutationObserver(() => document.querySelector('#tray').classList.contains('on') && window.__tray++).observe(document.querySelector('#tray'), { attributes: true })")
    await ev(page, "void Cronache.UI.freeRoll({ pg: 0, ref: 'ab:FOR', adv: 0 })")
    await page.wait_for_timeout(200)
    await idle(page)
    st = await ev(page, "({ plays: Cronache.UI.Dice3D.plays, tray: window.__tray, line: Cronache.Core.game.log.at(-1).t })")
    run.check('con l\'animazione spenta il tiro usa il vassoio rapido e scrive comunque il registro',
              st['plays'] == plays and st['tray'] > 0 and 'Prova di Forza' in st['line'], st)
    await ev(page, "Cronache.UI.Dice3D.setEnabled(true)")
    await page.emulate_media(reduced_motion='reduce')
    await page.wait_for_timeout(200)
    st = await ev(page, "({ enabled: Cronache.UI.Dice3D.enabled(), pref: Cronache.UI.Dice3D.pref, state: document.querySelector('#d3dt .d3dst').textContent })")
    await ev(page, "void Cronache.UI.freeRoll({ pg: 0, ref: 'ab:SAG', adv: 0 })")
    await page.wait_for_timeout(200)
    await idle(page)
    st['plays'] = await ev(page, 'Cronache.UI.Dice3D.plays') == plays
    run.check('con prefers-reduced-motion torna da solo alla versione rapida (preferenza conservata)',
              not st['enabled'] and st['pref'] and st['state'].startswith('Ridotta') and st['plays'], st)
    await browser.close()


# ======================= c) Sound Engine, profili voce e 2.0x =======================
async def sound_run(pw, run):
    browser, ctx, page = await setup(pw, run, init_js=(TTS_PITCH,), seed=SEED_ONCE)
    await quick(page)
    await open_menu(page)
    await page.click('#sed > summary')
    await page.wait_for_timeout(150)
    st = await ev(page, """(() => { const sed = document.querySelector('#sed');
        return { sec: sed.closest('.msec').querySelector('h4').textContent, scapes: [...sed.querySelectorAll('[data-scape]')].map(b => b.dataset.scape + ':' + b.querySelector('b').textContent),
          small: [...sed.querySelectorAll('button, input')].filter(e => { const r = e.getBoundingClientRect(); return r.height < 43.5 || r.width < 43.5; }).map(e => e.id || e.dataset.scape),
          playing: Cronache.Engine.SoundEngine.st.playing }; })()""")
    run.check('Menu ≡ → Regia IA & Voce/Musica: 6 paesaggi sonori (Taverna, Foresta, Dungeon, Pioggia, Battaglia, Cripta), comandi ≥ 44px, nessun paesaggio prima di un tocco',
              st['sec'] == 'Regia IA & Voce/Musica' and st['scapes'] == ['taverna:Taverna', 'foresta:Foresta', 'dungeon:Dungeon', 'pioggia:Pioggia', 'battaglia:Battaglia', 'cripta:Cripta']
              and not st['small'] and not st['playing'], st)
    await page.click('[data-scape="taverna"]')
    await page.wait_for_timeout(400)
    st = await ev(page, "(() => { const s = Cronache.Engine.SoundEngine.st; return { playing: s.playing, scape: s.scape, state: s.state, pressed: document.querySelector('[data-scape=taverna]').getAttribute('aria-pressed') }; })()")
    run.check('un tocco su «Taverna» avvia il paesaggio con la Web Audio API (contesto attivo)', st == {'playing': True, 'scape': 'taverna', 'state': 'running', 'pressed': 'true'}, st)
    await page.click('[data-scape="pioggia"]')
    await page.wait_for_timeout(300)
    await ev(page, "(() => { const s = document.querySelector('#ssvol'); s.value = '30'; s.dispatchEvent(new Event('input', { bubbles: true })); })()")
    st = await ev(page, "({ scape: Cronache.Engine.SoundEngine.st.scape, vol: Cronache.Engine.SoundEngine.st.vol, label: document.querySelector('#ssvv').textContent, saved: JSON.parse(localStorage.getItem('grimorio_suono')) })")
    run.check('crossfade su «Pioggia» e volume dedicato (30%) salvato in localStorage',
              st['scape'] == 'pioggia' and st['vol'] == 30 and st['label'] == '30%' and st['saved']['vol'] == 30 and st['saved']['scape'] == 'pioggia', st)
    await close_menu(page)
    await ev(page, "Cronache.Engine.startEncounter([{ name: 'Goblin', mod: 2 }])")
    await page.wait_for_timeout(300)
    s1 = await ev(page, 'Cronache.Engine.SoundEngine.st.scape')
    await ev(page, "Cronache.Engine.endCombat()")
    await page.wait_for_timeout(300)
    s2 = await ev(page, 'Cronache.Engine.SoundEngine.st.scape')
    run.check('auto-atmosfera: lo scontro passa a «Battaglia», la fine dello scontro torna a «Pioggia»', (s1, s2) == ('battaglia', 'pioggia'), (s1, s2))
    st = await ev(page, """(() => { const SE = Cronache.Engine.SoundEngine;
        return { det: [SE.detect('Scendete nella cripta: sarcofagi coperti di polvere.'), SE.detect('Il sentiero entra nel bosco fitto.'), SE.detect('Entrate nella taverna fumosa.'),
                       SE.detect('Lui ti guarda e sorride.')],
                 sfx: SE.SFX.map(n => SE.sfx(n)), played: SE.st.played }; })()""")
    run.check('bioma riconosciuto dal testo del Narratore (cripta, foresta, taverna; nel dubbio nulla)', st['det'] == ['cripta', 'foresta', 'taverna', ''], st['det'])
    run.check('libreria di 10 effetti tattili sintetizzati senza errori (dado, NAT 20, NAT 1, fendente, incantesimo, cura, pergamena, clic, turno)',
              all(st['sfx']) and len(st['sfx']) == 10 and {'roll', 'land', 'nat20', 'nat1', 'slash', 'spell', 'heal', 'page', 'click', 'alert'} <= set(st['played']), st)
    await ev(page, "Cronache.Engine.SoundEngine.setSfx(false)")
    st = await ev(page, "({ off: Cronache.Engine.SoundEngine.sfx('nat20') === false, saved: JSON.parse(localStorage.getItem('grimorio_suono')).sfx })")
    run.check('l\'interruttore «Effetti tattili» spegne gli effetti', st == {'off': True, 'saved': False}, st)
    await ev(page, "Cronache.Engine.SoundEngine.stop()")
    # 6 profili voce
    st = await ev(page, """(() => { const p = document.querySelector('[data-vopanel]');
        return { names: [...p.querySelectorAll('[data-vprof]')].map(b => b.querySelector('b').textContent), prev: p.querySelectorAll('[data-vprev]').length,
                 preset: Cronache.Media.VoceBardo.st.preset, checked: [...p.querySelectorAll('[data-vprof][aria-checked=true]')].map(b => b.dataset.vprof) }; })()""")
    run.check('6 profili voce con nome (Brando, Selene, Corvo, Alba, Vespera, Bram) e «Ascolta anteprima»; il vecchio «oracolo» diventa Vespera',
              st['names'] == ['Brando', 'Selene', 'Corvo', 'Alba', 'Vespera', 'Bram'] and st['prev'] == 6 and st['preset'] == 'vespera' and st['checked'] == ['vespera'], st)
    await ev(page, "document.querySelector('[data-vopanel] [data-vprof=selene]').click()")
    await ev(page, "window.__tts.length = 0; document.querySelector('[data-vopanel] [data-vprev=corvo]').click()")
    await page.wait_for_timeout(450)
    st = await ev(page, "({ tts: window.__tts.filter(u => u.text.trim()), preset: Cronache.Media.VoceBardo.st.preset, saved: JSON.parse(localStorage.getItem('cr_voce')).preset })")
    corvo = st['tts'][0] if st['tts'] else {}
    await ev(page, "window.__tts.length = 0; Cronache.Media.VoceBardo.speakText(Cronache.Media.VoceBardo.SAMPLE)")
    await page.wait_for_timeout(450)
    selene = await ev(page, "window.__tts.filter(u => u.text.trim())[0] || {}")
    run.check('«Ascolta anteprima» di Corvo usa il suo timbro (voce più grave) senza cambiare il profilo scelto (Selene)',
              st['preset'] == 'selene' and st['saved'] == 'selene' and corvo.get('pitch') and selene.get('pitch') and corvo['pitch'] < selene['pitch'], {'corvo': corvo, 'selene': selene, 'st': st})
    await open_menu(page)
    await page.click('[data-vrate="2"]')
    st = await ev(page, "({ rate: Cronache.Media.VoceBardo.st.rate, label: document.querySelector('#vrv').textContent, max: document.querySelector('#vrs').max, saved: JSON.parse(localStorage.getItem('cr_voce')).rate })")
    run.check('preset «2.0x Rapida»: velocità 2.0 (slider fino a 2.0) salvata in localStorage', st == {'rate': 2, 'label': '2.0x', 'max': '2.0', 'saved': 2}, st)
    await shot(page, 'f10-04-suono-voce')
    await page.reload(wait_until='load')
    await page.wait_for_timeout(1000)
    st = await ev(page, "({ rate: Cronache.Media.VoceBardo.st.rate, preset: Cronache.Media.VoceBardo.st.preset, slider: document.querySelector('#vrs').value, playing: Cronache.Engine.SoundEngine.st.playing, vol: Cronache.Engine.SoundEngine.st.vol })")
    run.check('dopo il ricaricamento restano 2.0x e Selene; il Sound Engine riparte in silenzio con il volume scelto',
              st == {'rate': 2, 'preset': 'selene', 'slider': '2', 'playing': False, 'vol': 30}, st)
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


SCENARIOS = [('home', home_run), ('dadi', dice_run), ('suono', sound_run), ('retry', retry_run)]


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

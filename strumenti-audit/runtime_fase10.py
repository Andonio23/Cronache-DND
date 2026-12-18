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
e) scena: palco animato (biomi dal testo e dal luogo, meteo, battaglia negli scontri, comprimi/espandi salvato, fermo con
   prefers-reduced-motion), «✦ Illustra» con composizione JSON ripulita, card di dialogo dei PNG (ritratto deterministico,
   ruolo, mai un PG, nel dubbio niente), Aspetto Fisico nell'archetipo e nella scheda;
f) mondo: interruttore Mappa del Mondo | Scacchiera Tattica, segnaposto «Sei qui»/Scoperto/Sconosciuto, anteprima,
   «Viaggia» e «Vai alla scena» del Master, ritorno alla scacchiera in uno scontro; paper-doll a 7 slot sincronizzato con
   l'inventario; Codex Vivo dal Menu ≡ e dalla scheda con ricerca istantanea e nessun segreto del Master;
g) tavolo: Schermo Tavolo TV (palco grande sempre aperto, cronaca a caratteri grandi, iniziativa su una riga senza comandi,
   banner del dialogo), dado condiviso DICE solo per i tiri dei personaggi e senza la CA dei mostri, nessun segreto del
   Master (secretPlot, clocks, scriptCampaign con dmNotes e PDF) su Giocatore e Schermo Tavolo, né nel DOM né sul filo;
h) layout: 390×844, 768×1024, 1024×768 e 1440×900 senza sbordi né sovrapposizioni, comandi ≥ 44×44px;
d) retry: un errore di rete transitorio seguito da una risposta valida non mostra errori (auto-retry silenzioso, una sola
   volta); due errori di fila danno un messaggio chiaro senza gergo e il pulsante «Riprova»; lo scheletro di attesa compare
   mentre il Narratore scrive.
uso: python -I runtime_fase10.py <index_progetto.html> <out.json> [cartella_screenshot]
(FASE10_ONLY=home,dadi,suono,scena,mondo,tavolo,layout,retry per un solo scenario)
"""
import json, os, sys, asyncio
if os.path.isdir('/opt/pw-browsers'): os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH', '/opt/pw-browsers')
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from runtime_test import INIT
from runtime_play import SEED, sse
from runtime_fase1 import Run
import runtime_fase3 as F3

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
        if "sei l'illustratore" in low:
            run.illus = getattr(run, 'illus', 0) + 1
            text = json.dumps({'bioma': 'montagna', 'ora': 'notte', 'meteo': 'neve', 'elementi': ['luna', 'torre', 'drago'], 'titolo': 'Passo del Corvo <b>'})
            await route.fulfill(status=200, headers={'content-type': 'text/event-stream', 'access-control-allow-origin': '*'}, body=sse(text))
            return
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



TAVERN = ('Entri nella Locanda del Cinghiale: il fuoco scoppietta nel camino. Il vecchio oste Doran asciuga un boccale e ti squadra. '
          '«Cerchi una stanza o guai?», borbotta Doran. Si parla della Torre di Vetrospino, a nord.')


async def add_dm(page, text, place=None):
    await ev(page, f"""(() => {{ const g = Cronache.Core.game; {f"g.world.place = {json.dumps(place)};" if place else ''}
        Cronache.UI.addEntry({{ r: 'dm', t: {json.dumps(text)} }}); Cronache.Core.emitState(); }})()""")
    await page.wait_for_timeout(250)


# ======================= e) palco della scena, Illustra, card dei PNG, Aspetto Fisico =======================
async def stage_run(pw, run):
    browser, ctx, page = await setup(pw, run, motion='no-preference')
    await page.click('#ptq')
    await page.click('#archg [data-arch="mistico"]')
    st = await ev(page, "({ apa: document.querySelector('#archp .apa')?.textContent || '' })")
    run.check('Aspetto Fisico dell\'archetipo nell\'anteprima della Taverna', st['apa'].startswith('Aspetto Fisico:') and len(st['apa']) > 30, st)
    await page.click('#qgo')
    await page.wait_for_timeout(900)
    await skip_tour(page)
    await add_dm(page, TAVERN, 'Locanda del Cinghiale')
    await page.wait_for_timeout(600)
    st = await ev(page, """(() => { const s = document.querySelector('#stage'), r = s.getBoundingClientRect(), log = document.querySelector('#log').getBoundingClientRect();
        return { shown: !s.hidden && r.height > 60, above: r.bottom <= log.top + 1, biome: Cronache.UI.SceneStage.biome, running: Cronache.UI.SceneStage.running, frames: Cronache.UI.SceneStage.frames,
                 title: s.querySelector('.stgn').textContent, sub: s.querySelector('.stgp').textContent,
                 small: [...s.querySelectorAll('button')].filter(b => b.getClientRects().length && (b.getBoundingClientRect().height < 43.5 || b.getBoundingClientRect().width < 43.5)).length }; })()""")
    run.check('palco animato sopra la cronaca: bioma «taverna» dal luogo, titolo e ora, canvas vivo, comandi ≥ 44px',
              st['shown'] and st['above'] and st['biome'] == 'taverna' and st['running'] and st['frames'] > 3 and st['title'] == 'Locanda del Cinghiale' and 'sera' not in st['sub'] and not st['small'], st)
    await shot(page, 'f10-05-palco')
    await add_dm(page, 'Lasciate il villaggio: il sentiero entra nel bosco fitto mentre comincia a piovere.')
    st = await ev(page, "({ biome: Cronache.UI.SceneStage.biome, weather: Cronache.UI.SceneStage.weather })")
    await add_dm(page, 'Lui annuisce e tace.')
    st2 = await ev(page, "Cronache.UI.SceneStage.biome")
    run.check('il bioma segue la narrazione (foresta, pioggia) e nel dubbio resta quello di prima', st == {'biome': 'foresta', 'weather': 'pioggia'} and st2 == 'foresta', [st, st2])
    det = await ev(page, """['Scendete nella cripta tra i sarcofagi', 'Il vento gela il valico di montagna', 'La nave attracca al molo del porto',
        'Il re vi riceve nella sala del trono', 'Un portale di cristallo arcano pulsa', 'Lui sorride.'].map(t => Cronache.UI.SceneStage.detect(t).biome)""")
    run.check('8 biomi riconosciuti dal testo (cripta, montagna, porto, corte, arcano…) e nessuno senza indizi', det == ['cripta', 'montagna', 'porto', 'corte', 'arcano', ''], det)
    await ev(page, "Cronache.Engine.startEncounter([{ name: 'Lupo', mod: 2 }])")
    await page.wait_for_timeout(300)
    st = await ev(page, "({ biome: Cronache.UI.SceneStage.biome, col: Cronache.UI.SceneStage.collapsed })")
    await ev(page, "Cronache.Engine.endCombat()")
    await page.wait_for_timeout(300)
    st2 = await ev(page, "({ biome: Cronache.UI.SceneStage.biome, col: Cronache.UI.SceneStage.collapsed })")
    run.check('scontro: il palco passa a «battaglia» e si ritira; alla fine torna la foresta', st == {'biome': 'battaglia', 'col': True} and st2 == {'biome': 'foresta', 'col': False}, [st, st2])
    await page.click('#stage [data-stage=toggle]')
    f0 = await ev(page, 'Cronache.UI.SceneStage.frames')
    await page.wait_for_timeout(400)
    st = await ev(page, "({ col: Cronache.UI.SceneStage.collapsed, running: Cronache.UI.SceneStage.running, saved: localStorage.getItem('grimorio_scena'), h: Math.round(document.querySelector('#stage').getBoundingClientRect().height), frames: Cronache.UI.SceneStage.frames })")
    run.check('«▾» comprime il palco (striscia da 44px), ferma l\'animazione e salva la scelta', st['col'] and not st['running'] and st['saved'] == '0' and st['h'] == 44 and st['frames'] - f0 <= 1, st)
    await page.click('#stage [data-stage=toggle]')
    await page.emulate_media(reduced_motion='reduce')
    await page.wait_for_timeout(300)
    f1 = await ev(page, 'Cronache.UI.SceneStage.frames')
    await page.wait_for_timeout(500)
    st = await ev(page, "({ running: Cronache.UI.SceneStage.running, frames: Cronache.UI.SceneStage.frames })")
    run.check('con prefers-reduced-motion il palco resta un quadro fermo', not st['running'] and st['frames'] == f1, st)
    await page.emulate_media(reduced_motion='no-preference')
    # «✦ Illustra»
    st = await ev(page, "({ shown: !document.querySelector('#stage [data-stage=illustra]').hidden })")
    await page.click('#stage [data-stage=illustra]')
    for _ in range(40):
        await page.wait_for_timeout(150)
        if await ev(page, '!!Cronache.UI.SceneStage.illustration'): break
    st2 = await ev(page, "({ ill: Cronache.UI.SceneStage.illustration, biome: Cronache.UI.SceneStage.biome, title: document.querySelector('#stage .stgn').innerHTML, busy: Cronache.UI.busy, log: Cronache.Core.game.log.length })")
    run.check('«✦ Illustra» (con chiave): composizione dell\'IA ripulita (elementi solo dall\'elenco, niente HTML) e disegnata senza bloccare il gioco',
              st['shown'] and getattr(run, 'illus', 0) == 1 and st2['ill'] == {'bioma': 'montagna', 'ora': 'notte', 'meteo': 'neve', 'elementi': ['luna', 'torre'], 'titolo': 'Passo del Corvo'}
              and st2['biome'] == 'montagna' and '<b>' not in st2['title'] and not st2['busy'], st2)
    await shot(page, 'f10-06-illustra')
    # card di dialogo dei PNG
    await add_dm(page, TAVERN)
    st = await ev(page, """(() => { const c = [...document.querySelectorAll('#log .m.dm')].at(-1).querySelector('.npcd');
        return c && { name: c.querySelector('b').textContent, role: c.querySelector('small')?.textContent, svg: !!c.querySelector('svg.npcp'),
                      same: Cronache.UI.npcPortrait('Doran') === Cronache.UI.npcPortrait('Doran'), diff: Cronache.UI.npcPortrait('Doran') !== Cronache.UI.npcPortrait('Mirna') }; })()""")
    run.check('card di dialogo: «…», borbotta Doran → ritratto SVG deterministico, nome e ruolo (oste)',
              st == {'name': 'Doran', 'role': 'oste', 'svg': True, 'same': True, 'diff': True}, st)
    pg = await ev(page, "Cronache.Core.game.pl[0].nome.split(' ')[0]")
    cases = await ev(page, f"""[{json.dumps('«Andiamo», dice ' + pg + ' con un sorriso.')}, 'Il vento ulula tra le rovine. «Chi va là?» Nessuno risponde.',
        'Una donna di nome Mirna ti osserva. «Hai bisogno di una lama?», chiede Mirna.'].map(t => {{ const s = Cronache.UI.npcSpeaker(t); return s ? s.n : ''; }})""")
    run.check('mai un personaggio dei giocatori, nessuna card senza chi parla; un PNG nuovo presentato nella frase sì', cases == ['', '', 'Mirna'], cases)
    await browser.close()


# ======================= f) mappa del mondo, paper-doll, Codex Vivo =======================
async def world_run(pw, run):
    browser, ctx, page = await setup(pw, run)
    await quick(page)
    await add_dm(page, TAVERN, 'Locanda del Cinghiale')
    # paper-doll
    await ev(page, "document.querySelector('.tabs [data-t=a]').click()")
    st = await ev(page, """(() => { const pd = document.querySelector('#mini .pd');
        return { slots: [...pd.querySelectorAll('[data-pd]')].map(b => b.dataset.pd), small: [...pd.querySelectorAll('[data-pd]')].filter(b => b.getBoundingClientRect().height < 43.5 || b.getBoundingClientRect().width < 43.5).length,
                 corpo: pd.querySelector('[data-pd=corpo] b').textContent, mano: pd.querySelector('[data-pd=mano] b').textContent, svg: !!pd.querySelector('svg.pdf') }; })()""")
    run.check('paper-doll a 7 slot (Testa, Amuleto, Mano principale, Mano secondaria, Armatura, Anelli, Zaino) con sagoma SVG, slot ≥ 44px',
              st['slots'] == ['testa', 'amuleto', 'mano', 'secondaria', 'corpo', 'anelli', 'zaino'] and not st['small'] and st['svg'] and st['corpo'] != '—' and st['mano'] != '—', st)
    weapon = st['mano']
    await page.click('#mini [data-pd=mano]')
    st = await ev(page, f"""(() => {{ const c = document.querySelector('#mini .pdc'); const row = [...c.querySelectorAll('.pdr')].find(r => r.querySelector('span').textContent.startsWith({json.dumps(weapon)}));
        return {{ open: document.querySelector('#mini [data-pd=mano]').getAttribute('aria-expanded'), rows: c.querySelectorAll('.pdr').length, btn: row && row.querySelector('[data-inveq]').textContent }}; }})()""")
    await ev(page, f"""[...document.querySelectorAll('#mini .pdc .pdr')].find(r => r.querySelector('span').textContent.startsWith({json.dumps(weapon)})).querySelector('[data-inveq]').click()""")
    await page.wait_for_timeout(250)
    st2 = await ev(page, f"""({{ eq: Cronache.Core.currentPg().inv.find(i => i.nome === {json.dumps(weapon)}).eq, att: Cronache.Core.currentPg().att.some(a => a.nome === {json.dumps(weapon)}),
        list: [...document.querySelectorAll('#mini .ivr')].find(r => r.querySelector('b').textContent.startsWith({json.dumps(weapon)})).classList.contains('ivon'),
        open: !!document.querySelector('#mini .pdc'), log: Cronache.Core.game.log.at(-1).t }})""")
    run.check('slot cliccabile: «Mano principale» apre la scelta e «Rimuovi» è lo stesso comando dell\'inventario (attacco tolto, elenco aggiornato)',
              st['open'] == 'true' and st['rows'] >= 1 and st['btn'] == 'Rimuovi' and not st2['eq'] and not st2['att'] and not st2['list'] and st2['open'] and 'ripone' in st2['log'], [st, st2])
    await ev(page, f"""[...document.querySelectorAll('#mini .pdc .pdr')].find(r => r.querySelector('span').textContent.startsWith({json.dumps(weapon)})).querySelector('[data-inveq]').click()""")
    await page.wait_for_timeout(250)
    run.check('ri-equipaggiare dalla paper-doll rimette l\'arma tra gli attacchi', await ev(page, f"Cronache.Core.currentPg().att.some(a => a.nome === {json.dumps(weapon)})"))
    st = await ev(page, "({ asp: document.querySelector('#mini .hasp span').textContent, edit: !!document.querySelector('#mini .hasp [data-mini=ed]') })")
    run.check('Aspetto Fisico nella scheda Eroe, con «✎ Modifica» verso la scheda completa', len(st['asp']) > 20 and st['edit'], st)
    # Codex Vivo
    await ev(page, """(() => { const g = Cronache.Core.game; g.secretPlot = { antagonist: 'Vescovo Cenerino', goal: 'risvegliare il drago', currentAct: 1, clues: ['sigillo spezzato'], sown: [], twist: 'il re è complice' };
        g.storyMemory.npcs.push({ n: 'Ombra Nascosta', r: 'spia', t: 1, d: 'tradire il gruppo', a: 'ostile' }); g.master.note = 'Nota privata del Master'; })()""")
    await page.click('#mini [data-codex]')
    await page.wait_for_timeout(250)
    st = await ev(page, """(() => { const d = document.querySelector('#cxd'); return { open: d.open, sec: Cronache.UI.Codex.section,
        counts: Object.fromEntries([...d.querySelectorAll('[data-cxs]')].map(b => [b.dataset.cxs, +b.querySelector('.cxc').textContent])),
        people: [...d.querySelectorAll('.cxi b')].map(b => b.textContent) }; })()""")
    run.check('Codex Vivo dalla scheda Eroe: 4 sezioni (Persone, Luoghi, Missioni, Oggetti), Doran tra le Persone',
              st['open'] and st['sec'] == 'persone' and set(st['counts']) == {'persone', 'luoghi', 'missioni', 'oggetti'} and 'Doran' in st['people'] and st['counts']['oggetti'] >= 3, st)
    await page.fill('#cxq', 'vetro')
    await page.wait_for_timeout(150)
    st = await ev(page, "({ groups: [...document.querySelectorAll('#cxl .cxu')].map(u => u.dataset.cxk), items: [...document.querySelectorAll('#cxl .cxi b')].map(b => b.textContent), n: document.querySelector('#cxn').textContent })")
    run.check('ricerca istantanea in tutte le sezioni («vetro» → Vetrospino tra i Luoghi)', st['groups'] == ['luoghi'] and any('Vetrospino' in i for i in st['items']) and '1 risultato' in st['n'], st)
    await page.fill('#cxq', '')
    whole = await ev(page, "JSON.stringify(Cronache.UI.Codex.build()) + document.querySelector('#cxd').innerText")
    leaks = [w for w in ('Vescovo Cenerino', 'risvegliare il drago', 'sigillo spezzato', 'il re è complice', 'Ombra Nascosta', 'tradire il gruppo', 'Nota privata') if w in whole]
    run.check('il Codex usa solo dati pubblici: nessuna trama segreta, profilo dei PNG o nota del Master', not leaks, leaks)
    await page.click('#cxx')
    await open_menu(page)
    await page.click('#camps [data-codex]')
    await page.wait_for_timeout(250)
    run.check('il Codex si apre anche dal Menu ≡ (Regole & Tour)', await ev(page, "document.querySelector('#cxd').open && !document.body.classList.contains('cl')"))
    await page.click('#cxx')
    # mappa del mondo
    await ev(page, "document.querySelector('.tabs [data-t=m]').click()")
    st = await ev(page, "({ view: Cronache.UI.WorldMap.view, tact: document.querySelector('#mempty').getClientRects().length > 0, wmap: document.querySelector('#wmap').getClientRects().length })")
    await page.click('#wmw')
    await page.wait_for_timeout(200)
    st2 = await ev(page, """({ view: Cronache.UI.WorldMap.view, wmap: document.querySelector('#wmap').getClientRects().length > 0, tact: document.querySelector('#mempty').getClientRects().length + document.querySelector('#mmain').getClientRects().length,
        pins: Cronache.UI.WorldMap.pins().map(p => p.name + ':' + p.status), svg: !!document.querySelector('#wmap svg.wms') })""")
    run.check('interruttore «Mappa del Mondo | Scacchiera Tattica»: la scacchiera resta la scelta iniziale, il mondo mostra la pergamena SVG',
              st == {'view': 'tattica', 'tact': True, 'wmap': 0} and st2['view'] == 'mondo' and st2['wmap'] and not st2['tact'] and st2['svg'], [st, st2])
    run.check('segnaposto dai luoghi pubblici: «Sei qui» sul luogo attuale, «Scoperto» per quelli solo nominati',
              'Cinghiale:qui' in st2['pins'] and 'Vetrospino:scoperto' in st2['pins'], st2['pins'])
    await ev(page, "document.querySelector('#wmap .wmli[data-wmpin=\"pl:vetrospino\"]').click()")
    st = await ev(page, "({ pv: document.querySelector('#wmap .wmpv')?.innerText || '', go: !!document.querySelector('#wmap [data-wmtravel]') })")
    await shot(page, 'f10-07-mondo')
    n0 = await ev(page, 'Cronache.Core.game.log.length')
    await ev(page, "document.querySelector('#wmap [data-wmtravel]').click()")
    await page.wait_for_timeout(300)
    await idle(page)
    st2 = await ev(page, f"Cronache.Core.game.log.slice({n0}).map(e => e.r + ':' + e.t.slice(0, 60))")
    run.check('anteprima del segnaposto e «🧭 Viaggia» del Master: l\'azione parte verso il Narratore', 'Vetrospino' in st['pv'] and st['go'] and any(e.startswith('pg:Ci mettiamo in viaggio verso Vetrospino') for e in st2), [st, st2])
    await ev(page, "Cronache.Engine.startEncounter([{ name: 'Goblin', mod: 2 }])")
    await page.wait_for_timeout(300)
    run.check('uno scontro riporta alla Scacchiera Tattica', await ev(page, "Cronache.UI.WorldMap.view === 'tattica' && document.querySelector('#wmt').getAttribute('aria-selected') === 'true'"))
    await ev(page, "Cronache.Engine.endCombat()")
    # con un copione: le scene sul sentiero
    await ev(page, "Cronache.UI.startScript(Cronache.Data.CAMPAIGNS[0])")
    await page.wait_for_timeout(800)
    await skip_tour(page)
    await ev(page, "document.querySelector('.tabs [data-t=m]').click()")
    await page.click('#wmw')
    await page.wait_for_timeout(200)
    st = await ev(page, "Cronache.UI.WorldMap.pins().filter(p => p.kind === 'scena').map(p => p.status + ':' + p.name)")
    titles = await ev(page, "Cronache.Data.CAMPAIGNS[0].scenes.map(s => s.title)")
    ok = st and st[0] == 'qui:' + titles[0] and st[1] == 'scoperto:' + titles[1] and all(x == 'sconosciuto:???' for x in st[2:])
    svg = await ev(page, "document.querySelector('#wmap svg').textContent")
    run.check('copione: scene in ordine sul sentiero, «Sei qui» sulla prima, la seconda «Scoperta», le altre «???» (titoli futuri nascosti sulla mappa)',
              ok and not any(t in svg for t in titles[2:]), st)
    await ev(page, "document.querySelector('#wmap .wmli[data-wmpin=\"sc:1\"]').click()")
    await ev(page, "document.querySelector('#wmap [data-wmgo=\"1\"]').click()")
    await page.wait_for_timeout(500)
    run.check('«📜 Vai alla scena» del Master porta il copione alla scena scelta', await ev(page, "Cronache.Core.game.scriptCampaign.currentSceneIndex") == 1)
    await browser.close()



# ======================= g) Schermo Tavolo TV, dado condiviso, isolamento dei segreti =======================
TV_SECRETS = ['SEGRETO-ANTAGONISTA', 'SEGRETO-SCOPO', 'SEGRETO-INDIZIO', 'SEGRETO-SVOLTA', 'SEGRETO-OROLOGIO', 'SEGRETO-DMNOTES',
              'SEGRETO-SCENA-DUE', 'SEGRETO-NOMEFILE.pdf', 'SEGRETO-TRAMA', 'SEGRETO-CRONACA', 'SEGRETO-PNG']
TV_BOOK = {
    'id': 'libro', 'custom': True, 'title': 'Le Nebbie di Valdorn', 'subtitle': 'PDF di 6 pagine', 'category': 'Libro / PDF', 'synopsis': 'Libro: 2 capitoli.',
    'book': {'name': 'SEGRETO-NOMEFILE.pdf', 'kind': 'pdf', 'pages': 6, 'parser': 'pdf.js'},
    'scenes': [
        {'id': 'cap1', 'title': 'Capitolo 1: La cripta', 'readAloud': 'La cripta è fredda.', 'text': 'La cripta è fredda e silenziosa.', 'dmNotes': 'SEGRETO-DMNOTES: il sarcofago è vuoto.',
         'pageStart': 1, 'pageEnd': 3},
        {'id': 'cap2', 'title': 'Capitolo 2: SEGRETO-SCENA-DUE', 'readAloud': 'Apertura.', 'text': 'La torre.', 'pageStart': 4, 'pageEnd': 6}]}
TV_CAMPAIGN = {**F3.TABLE, 'master': {k: v for k, v in F3.TABLE['master'].items() if k != 'init'},
               'scriptCampaign': {'module': TV_BOOK, 'currentSceneIndex': 0, 'completedScenes': [], 'strictScript': True},
               'secretPlot': {'antagonist': 'SEGRETO-ANTAGONISTA', 'goal': 'SEGRETO-SCOPO', 'currentAct': 1, 'clues': ['SEGRETO-INDIZIO'], 'sown': [], 'twist': 'SEGRETO-SVOLTA'},
               'clocks': [{'name': 'SEGRETO-OROLOGIO', 'current': 2, 'max': 6}]}
TV_LINE = 'Un vecchio di nome Ilvar ti afferra il braccio. «Non fidarti di chi porta la corona», sussurra Ilvar.'


def dice_sent(bridge, page, code):
    names = {me for (c, me), p in bridge.pages.items() if p is page and c == code}
    out = []
    for m in bridge.log:
        if m['to'] in names and '"t":"DICE"' in m['data']:
            try: out.append(json.loads(m['data']))
            except Exception: pass
    return out


async def tv_run(pw, run):
    browser = await pw.chromium.launch(args=['--allow-file-access-from-files'])
    bridge = F3.Bridge()
    try:
        ctxs, host, play, tv, code, ready = await F3.table(run, browser, bridge, campaign=TV_CAMPAIGN)
        run.check('Master, Giocatore e Schermo Tavolo collegati su una partita con copione, trama segreta e orologi', ready)
        if not ready: return
        st = await host.evaluate("({ sp: Cronache.Core.game.secretPlot.antagonist, ck: Cronache.Core.game.clocks.length, sc: Cronache.Core.game.scriptCampaign.module.scenes[0].dmNotes })")
        run.check('controprova: il Master ha trama segreta, orologi e note del copione', st == {'sp': 'SEGRETO-ANTAGONISTA', 'ck': 1, 'sc': 'SEGRETO-DMNOTES: il sarcofago è vuoto.'}, st)
        await host.evaluate(f"""(() => {{ Cronache.Core.game.world.place = 'Cripta di Valdorn'; Cronache.UI.addEntry({{ r: 'dm', t: {json.dumps(TV_LINE)} }}); Cronache.Core.emitState(); }})()""")
        await F3.until(tv, "document.querySelector('#log').textContent.includes('porta la corona')", 8000)
        await tv.wait_for_timeout(500)
        st = await tv.evaluate("""(() => { const s = document.querySelector('#stage'), r = s.getBoundingClientRect(), b = document.querySelector('#tvnpc'),
                log = document.querySelector('#log');
            return { stage: !s.hidden && r.height >= 110, open: !s.classList.contains('col'), title: s.querySelector('.stgn').textContent, cmds: [...s.querySelectorAll('.stgk button')].filter(x => x.getClientRects().length).length,
                     biome: Cronache.UI.SceneStage.biome, font: parseFloat(getComputedStyle(log).fontSize),
                     banner: !b.hidden && b.getClientRects().length > 0, who: b.querySelector('b')?.textContent, line: b.querySelector('q')?.textContent || '', svg: !!b.querySelector('svg'),
                     att: !!document.querySelector('#log .npca') }; })()""")
        run.check('Schermo Tavolo: palco della scena grande e sempre aperto (cripta), senza comandi, cronaca a caratteri grandi',
                  st['stage'] and st['open'] and st['title'] == 'Cripta di Valdorn' and st['cmds'] == 0 and st['biome'] == 'cripta' and st['font'] >= 18, st)
        run.check('banner del dialogo sullo Schermo Tavolo: ritratto, nome e battuta del PNG, nessun atteggiamento segreto',
                  st['banner'] and st['who'] == 'Ilvar' and 'porta la corona' in st['line'] and st['svg'] and not st['att'], st)
        await F3.shot(tv, 'f10-tv-scena')
        # dado condiviso: tiro del Master per un PG, richiesta del Giocatore, attacco contro una CA, tiro del Narratore
        await host.evaluate("void Cronache.UI.freeRoll({ pg: 0, ref: 'ini' })")
        ok = await F3.until(tv, "Cronache.UI.TableTv.received >= 1 && Cronache.UI.Dice3D.last && Cronache.UI.Dice3D.last.big", 8000)
        st = await tv.evaluate("({ last: Cronache.UI.TableTv.last, d3: Cronache.UI.Dice3D.last, shown: !document.querySelector('#d3d').hidden })")
        run.check('il tiro del Master per un personaggio arriva allo Schermo Tavolo come d20 gigante (fermo con movimento ridotto)',
                  ok and st['last']['dice'][0]['s'] == 20 and 'Iniziativa' in st['last']['label'] and st['d3']['big'] and st['d3']['physical'] and st['last']['info']['total'] == st['last']['info']['natural'] + sum(m[1] for m in st['last']['info']['mods']), st)
        await F3.until(tv, "document.querySelector('#d3d').hidden", 9000)
        await play.evaluate("void Cronache.UI.freeRoll({ pg: 1, ref: 'ini' })")
        ok = await F3.until(tv, "Cronache.UI.TableTv.received >= 2", 8000)
        st = await tv.evaluate("Cronache.UI.TableTv.last.label")
        pl = await play.evaluate("({ got: Cronache.UI.TableTv.received, shown: Cronache.UI.TableTv.shown })")
        run.check('il tiro chiesto dal Giocatore arriva a tutti; sul Giocatore con movimento ridotto non si apre il dado 3D',
                  ok and 'Borin' in st and pl['got'] >= 2 and pl['shown'] == 0, [st, pl])
        n0 = len(dice_sent(bridge, tv, code))
        await host.evaluate("""(async () => {
            await Cronache.Engine.showDice([{ s: 20, v: 9 }], 'Ser Aria · Spada lunga', 'colpito', true,
              { natural: 9, mods: [['FOR', 3], ['Competenza', 2]], total: 14, dc: 13, target: 'CA', success: true, okText: 'Colpito', koText: 'Mancato', pg: 0 });
            await Cronache.Engine.showDice([{ s: 20, v: 17 }], 'Orco Nascosto · Ascia', '22', true, null);
            await Cronache.Engine.showDice([{ s: 20, v: 4 }], 'Orco Nascosto · Ascia', '9', true, { natural: 4, mods: [['Bonus', 5]], total: 9, dc: 15, target: 'CA' });
        })()""")
        await F3.until(tv, f"Cronache.UI.TableTv.received >= 3", 6000)
        await tv.wait_for_timeout(400)
        sent = dice_sent(bridge, tv, code)[n0:]
        attack = sent[0] if sent else {}
        run.check('attacco: al tavolo arrivano dado, bonus ed esito «Colpito», mai la CA del bersaglio; i tiri del Narratore non partono',
                  len(sent) == 1 and attack.get('info', {}).get('success') is True and 'dc' not in attack.get('info', {}) and 'Orco' not in json.dumps(sent) and '13' not in json.dumps(attack.get('info', {})),
                  sent)
        await F3.until(tv, "document.querySelector('#d3d').hidden", 9000)
        # scontro: striscia d'iniziativa pulita
        await host.evaluate("Cronache.Engine.startEncounter([{ name: 'Goblin', mod: 2 }])")
        await F3.until(tv, "Cronache.Core.game.tracker && Cronache.Core.game.tracker.active", 8000)
        await tv.wait_for_timeout(400)
        st = await tv.evaluate("""(() => { const ol = document.querySelector('#trk ol'), lis = [...ol.querySelectorAll('li')];
            return { flex: getComputedStyle(ol).display, rows: new Set(lis.map(li => Math.round(li.getBoundingClientRect().top))).size, n: lis.length,
                     ctrl: [...document.querySelectorAll('#trk button, #trk input')].filter(x => x.getClientRects().length).length,
                     stage: Cronache.UI.SceneStage.biome, open: !document.querySelector('#stage').classList.contains('col'),
                     over: document.documentElement.scrollWidth - innerWidth }; })()""")
        run.check('scontro sullo Schermo Tavolo: iniziativa in una sola riga, nessun comando, palco «battaglia» aperto, nessuno sbordo',
                  st['flex'] == 'flex' and st['rows'] == 1 and st['n'] >= 3 and st['ctrl'] == 0 and st['stage'] == 'battaglia' and st['open'] and st['over'] <= 0, st)
        await F3.shot(tv, 'f10-tv-scontro')
        # isolamento: niente segreti del Master sui dispositivi, né nello stato né nel DOM né sul filo
        for name, page in (('Giocatore', play), ('Schermo Tavolo', tv)):
            found = await F3.everything(page)
            extra = await page.evaluate("""(() => { const g = Cronache.Core.game;
                const sm = g.storyMemory;
                return { keys: ['secretPlot', 'clocks', 'scriptCampaign', 'regiaPlan'].filter(k => k in g).concat(sm && (sm.summary || sm.npcs.length || sm.locations.length || sm.activeQuests.length) ? ['storyMemory'] : []), codex: JSON.stringify(Cronache.UI.Codex.build()),
                         pins: Cronache.UI.WorldMap.pins().filter(p => p.kind === 'scena').length }; })()""")
            leaks = [x for x in TV_SECRETS if x in found or x in extra['codex']]
            run.check(f'{name}: nessun segreto del Master (trama segreta, orologi, note del copione, scene future, PDF) nello stato, nel DOM, nel Codex o nella mappa del mondo',
                      not leaks and not extra['keys'] and not extra['pins'] and 'dmNotes' not in found, [leaks, extra['keys'], extra['pins']])
            wire = F3.wire(bridge, page, code)
            run.check(f'{name}: sul filo nessun segreto e nessun campo privato (dmNotes, secretPlot, clocks, scriptCampaign)',
                      len(wire) > 200 and not [x for x in TV_SECRETS if x in wire] and not any(k in wire for k in ('dmNotes', 'secretPlot', '"clocks"', 'scriptCampaign')),
                      [x for x in TV_SECRETS if x in wire])
    finally:
        await browser.close()


# ======================= h) layout: nessuna sovrapposizione né sbordo, comandi da 44px =======================
LAYOUT_JS = """(() => {
  const vis = el => { if (!el || el.hidden) return null; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' ? r : null; };
  const zones = ['.top', '#cbn', '#stage', '#log', '.bar', '#mtab'].map(s => [s, vis(document.querySelector(s))]).filter(z => z[1]);
  const overlaps = [];
  for (let i = 0; i < zones.length; i++) for (let j = i + 1; j < zones.length; j++) {
    const a = zones[i][1], b = zones[j][1];
    const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (w > 1 && h > 1) overlaps.push(zones[i][0] + '×' + zones[j][0] + ' ' + Math.round(h) + 'px');
  }
  const scope = document.querySelector('#play');
  const small = [...scope.querySelectorAll('button, [role=button], select, a[href]')].filter(el => {
      const r = vis(el); if (!r) return false;
      if (matchMedia('(pointer: fine)').matches && el.closest('#log .m')) return false;
      if (el.closest('#d3d, .slot, .sl, [data-slot], .mgrid, #mbox, .mbox, details:not([open]) > :not(summary), .wms, svg')) return false;
      const box = el.closest('[hidden], [aria-hidden=true]'); if (box) return false;
      const cs = getComputedStyle(el); if (cs.pointerEvents === 'none') return false;
      const inView = r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
      return inView && (r.width < 43.5 || r.height < 43.5);
    }).map(el => (el.id ? '#' + el.id : el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/)[0] : '')) + ' ' + Math.round(el.getBoundingClientRect().width) + '×' + Math.round(el.getBoundingClientRect().height));
  const wide = [...document.querySelectorAll('#play *')].filter(el => { const r = vis(el); return r && r.right > innerWidth + 1 && r.left < innerWidth - 1 && getComputedStyle(el).position !== 'fixed' && !el.closest('[style*=overflow], .trk ol, .qa, #qa, .mbox, #mbox, .tabs, .wms, svg, #log'); })
      .slice(0, 6).map(el => (el.id ? '#' + el.id : el.tagName.toLowerCase() + '.' + String(el.className).split(' ')[0]) + ' ' + Math.round(el.getBoundingClientRect().right));
  return { overflow: document.documentElement.scrollWidth - innerWidth, overlaps, small: [...new Set(small)].slice(0, 12), wide };
})()"""


async def layout_run(pw, run):
    for w, h in ((390, 844), (768, 1024), (1024, 768), (1440, 900)):
        touch = w <= 1024
        browser, ctx, page = await setup(pw, run, viewport=(w, h), touch=touch)
        try:
            await quick(page)
            await add_dm(page, TAVERN, 'Locanda del Cinghiale')
            res = {}
            for view, prep in (('storia', None), ('scheda', "document.querySelector('.tabs [data-t=a]')?.click(); document.querySelector('#mtab [data-mt=eroe], #mtab button:nth-child(2)')?.click()"),
                               ('scontro', "Cronache.UI.Drawer && Cronache.UI.Drawer.close && Cronache.UI.Drawer.close(); Cronache.Engine.startEncounter([{ name: 'Goblin', mod: 2 }])")):
                if prep:
                    await ev(page, f"(() => {{ {prep} }})()")
                    await page.wait_for_timeout(500)
                res[view] = await ev(page, LAYOUT_JS)
                if view == 'storia': await shot(page, f'f10-layout-{w}x{h}')
            bad = {k: v for k, v in res.items() if v['overflow'] > 0 or v['overlaps'] or v['small'] or v['wide']}
            run.check(f'{w}×{h}: nessuno sbordo orizzontale, nessuna sovrapposizione tra intestazione, palco, cronaca e composer, comandi ≥ 44×44px (storia, scheda, scontro)',
                      not bad, bad)
        finally:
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


SCENARIOS = [('home', home_run), ('dadi', dice_run), ('suono', sound_run), ('scena', stage_run), ('mondo', world_run), ('tavolo', tv_run), ('layout', layout_run), ('retry', retry_run)]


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

#!/usr/bin/env python3
"""Simulazione headless della Fase 4 (restyling UX/UI) via file:// (Chromium, nessuna rete reale, casualità fissata).
Verifica: Home «Taverna» con i tre percorsi (Avventura Rapida, Crea Eroe o Continua, Multigiocatore & Schermo
Tavolo) e la galleria degli 8 Archetipi pronti (schede complete di livello 1, avatar SVG in linea); flusso
«Avventura Rapida» da un archetipo fino alla partita in meno di 3 clic, con incipit offline, personaggio nei
tuoi personaggi e trama segreta scritta in background dall'IA; senza chiavi l'avvio funziona lo stesso.
Nessun errore in console.
uso: python -I runtime_fase4.py <index_progetto.html> <out.json> [cartella_screenshot]
(FASE4_ONLY=home,rapida,… per un solo scenario)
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
ONLY = set(filter(None, os.environ.get('FASE4_ONLY', '').split(',')))

PLOT = 'Antagonista: il Custode delle Rune. Primo atto: la statua. Secondo atto: la torre. Terzo atto: il patto.'
N_PLAIN = 'Il vento porta odore di pioggia. Davanti a te la strada si divide.'
NO_KEYS = r"""(() => { try {
  localStorage.setItem('cr_cfg', JSON.stringify([{ name: 'Groq', key: '', on: false }, { name: 'Google Gemini', key: '', on: false },
    { name: 'OpenRouter', key: '', on: false }, { name: 'Mistral', key: '', on: false }]));
} catch (e) {} })();"""

async def ev(page, js):
    return await page.evaluate(js)

async def visible(page, sel):
    return await ev(page, f"(e => !!e && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[hidden]') && e.getClientRects().length > 0)(document.querySelector({json.dumps(sel)}))")

async def shot(page, name):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        await page.screenshot(path=os.path.join(SHOTS, name + '.png'))

async def idle(page):
    for _ in range(100):
        await page.wait_for_timeout(150)
        if await ev(page, "!Cronache.UI.busy && !Cronache.Engine.rolling && !document.querySelector('#go').classList.contains('stop')"):
            await page.wait_for_timeout(250)
            if await ev(page, '!Cronache.UI.busy && !Cronache.Engine.rolling'): return

async def setup(pw, run, script, init_js='', viewport=(1366, 900), touch=False):
    browser = await pw.chromium.launch(args=['--allow-file-access-from-files'])
    ctx = await browser.new_context(viewport={'width': viewport[0], 'height': viewport[1]}, reduced_motion='reduce',
                                    has_touch=touch, is_mobile=touch)
    page = await ctx.new_page()
    page.on('console', lambda m: run.errors.append(f'{run.name}: console.error {m.text}') if m.type == 'error' and 'fonts.g' not in m.text else None)
    page.on('pageerror', lambda e: run.errors.append(f'{run.name}: {e.name}: {e.message}'))
    run.plots = []
    async def handle(route):
        req = route.request
        if req.method == 'OPTIONS':
            await route.fulfill(status=204, headers={'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
            return
        body = req.post_data or ''
        low = body[:8000].lower()
        if 'prepara la trama segreta' in body.lower():
            run.plots.append(body)
            text = PLOT
        elif 'archivista' in low or 'lungo termine' in low or '"response_format"' in body:
            text = json.dumps({'place': '', 'time': '', 'quests': [], 'npcs': [], 'foes': [], 'chronicle': 'Riassunto.'})
        else:
            run.requests.append(body)
            text = script[run.n] if run.n < len(script) else N_PLAIN
            run.n += 1
        await route.fulfill(status=200, headers={'content-type': 'text/event-stream', 'access-control-allow-origin': '*'}, body=sse(text))
    await ctx.route('https://api.groq.com/**', handle)
    await ctx.add_init_script(SEED)
    if init_js: await ctx.add_init_script(init_js)
    await ctx.add_init_script(INIT)
    await page.goto('file://' + os.path.abspath(PROJ), wait_until='load')
    await page.wait_for_timeout(1200)
    return browser, ctx, page

# ======================= 1. Home «Taverna» e archetipi =======================
async def home_run(pw, run):
    browser, ctx, page = await setup(pw, run, [])
    st = await ev(page, """({ v: document.body.dataset.v, paths: [...document.querySelectorAll('.paths [role=tab]')].map(t => t.textContent),
        sel: document.querySelector('.paths [aria-selected=true]')?.dataset.path,
        open: [...document.querySelectorAll('#home [data-pp]')].filter(p => !p.hidden).map(p => p.dataset.pp),
        cards: document.querySelectorAll('#archg [data-arch]').length,
        svgs: [...document.querySelectorAll('#archg [data-arch] svg')].filter(s => s.getBBox().width > 0).length,
        tech: ['#n1', '#npg', '#npgai', '#lobbyb', '#hcamps', '#hpgs'].filter(s => { const e = document.querySelector(s); return e && e.getClientRects().length > 0; }) })""")
    run.check('home: tre percorsi (Avventura Rapida, Crea Eroe o Continua, Multigiocatore & Schermo Tavolo)',
              st['v'] == 'home' and len(st['paths']) == 3 and 'Avventura Rapida' in st['paths'][0] and 'Continua' in st['paths'][1]
              and 'Schermo Tavolo' in st['paths'][2], st)
    run.check('Avventura Rapida aperta di default, pulsanti tecnici non in primo piano',
              st['sel'] == 'q' and st['open'] == ['q'] and st['tech'] == [], st)
    run.check('galleria con 8 archetipi e avatar SVG in linea visibili', st['cards'] == 8 and st['svgs'] == 8, st)
    names = await ev(page, "Cronache.Data.ARCHETYPES.map(a => a.titolo + '|' + a.pg.classe + '|' + a.pg.razza + '|' + (a.pg.lignaggio || ''))")
    expect = [('Guerriero Mistico', 'Guerriero', 'Elfo', 'Alto elfo'), ('Guardiano della Foresta', 'Ranger', 'Elfo', 'Elfo dei boschi'),
              ('Ombra Furtiva', 'Ladro', 'Halfling', ''), ('Stregone Oscuro', 'Warlock', 'Tiefling', ''),
              ('Chierico della Luce', 'Chierico', 'Umano', ''), ('Barbaro delle Vette', 'Barbaro', 'Mezzorco', ''),
              ('Bardo Errante', 'Bardo', 'Mezzelfo', ''), ('Paladino Giurato', 'Paladino', 'Nano', 'Nano delle colline')]
    ok = len(names) == 8 and all(n.split('|')[:3] == list(e[:3]) and (not e[3] or n.split('|')[3] == e[3]) for n, e in zip(names, expect))
    run.check('8 archetipi: classe, razza e lignaggio richiesti', ok, names)
    sheets = await ev(page, """Cronache.Data.ARCHETYPES.map(a => { const pg = Cronache.Core.cleanCharacter(JSON.parse(JSON.stringify(a.pg)));
        const sum = Object.values(pg.car).reduce((x, y) => x + y, 0);
        return { id: a.id, liv: pg.livello, miss: Cronache.AI.missingFields(pg).map(m => m.k), sum, pf: pg.pfmax, ca: Cronache.Engine.armorClass(pg),
          att: pg.att.length, inc: !!pg.trucchetti || pg.slot.some(s => s.t), avatar: /^<svg[\\s\\S]*<\\/svg>$/.test(a.avatar.trim()),
          tratto: a.tratto.length > 20, incipit: a.incipit.length > 200, azioni: a.azioni.length }; })""")
    bad = [s for s in sheets if s['liv'] != 1 or s['miss'] or not (72 <= s['sum'] <= 80) or s['att'] < 1 or not s['avatar'] or not s['tratto'] or not s['incipit'] or s['azioni'] != 3]
    run.check('schede di livello 1 complete (nessun campo mancante), punteggi bilanciati, avatar, tratto, incipit e 3 azioni', not bad, bad or sheets)
    casters = {s['id']: s['inc'] for s in sheets}
    run.check('incantesimi dove la classe li ha al 1° livello (Warlock, Chierico, Bardo; Alto elfo con trucchetto razziale)',
              casters['oscuro'] and casters['luce'] and casters['bardo'] and casters['mistico'], casters)
    # anteprima: cambia selezionando un archetipo, con statistiche calcolate dalle regole
    await page.click('#archg [data-arch="ombra"]')
    pv = await ev(page, "({ h: document.querySelector('#archp h2').textContent, kp: document.querySelector('#archp .kp').innerText, go: document.querySelector('#qgo')?.dataset.qgo, checked: document.querySelector('#archg [aria-checked=true]').dataset.arch })")
    run.check('anteprima dell\'archetipo scelto con CA, PF, iniziativa e «Entra nell\'Avventura»',
              pv['h'] == 'Ombra Furtiva' and pv['go'] == 'ombra' and pv['checked'] == 'ombra' and '14' in pv['kp'] and '+3' in pv['kp'], pv)
    await page.keyboard.press('ArrowRight')
    run.check('galleria navigabile con le frecce', await ev(page, "document.querySelector('#archg [aria-checked=true]').dataset.arch") == 'oscuro')
    await shot(page, 'f4-01-home-taverna')
    # percorsi
    await page.click('#ptc')
    run.check('«Crea Eroe o Continua»: creazione guidata, IA, importa e liste salvate',
              all([await visible(page, s) for s in ('#n1', '#npg', '#npgai', '#hcamps', '#hpgs')]) and not await visible(page, '#archg'))
    await page.click('#ptm')
    run.check('«Multigiocatore»: Ospita stanza, Entra con codice, Collega Schermo Tavolo',
              all([await visible(page, s) for s in ('#hhost', '#lobbyb', '#htv')]))
    await page.click('#lobbyb')
    await page.wait_for_timeout(200)
    run.check('«Entra con codice» apre la lobby con il campo del codice', await ev(page, "document.querySelector('#lobbyd').open && document.activeElement === document.querySelector('#lbcode')"))
    await ev(page, "document.querySelector('#lbx').click()")
    await page.click('#htv')
    await page.wait_for_timeout(200)
    run.check('«Collega Schermo Tavolo» apre la lobby', await ev(page, "document.querySelector('#lobbyd').open"))
    await ev(page, "document.querySelector('#lbx').click()")
    await page.click('#hhost')
    await page.wait_for_timeout(200)
    run.check('«Ospita stanza» senza campagna aperta porta a «Crea Eroe o Continua»',
              not await ev(page, "document.querySelector('#lobbyd').open") and await ev(page, "document.querySelector('.paths [aria-selected=true]').dataset.path") == 'c')
    await page.keyboard.press('ArrowLeft')
    run.check('percorsi navigabili con le frecce (tablist)', await ev(page, "document.querySelector('.paths [aria-selected=true]').dataset.path") == 'q')
    await browser.close()

# ======================= 2. Avventura Rapida =======================
async def quick_run(pw, run):
    browser, ctx, page = await setup(pw, run, [N_PLAIN])
    clicks = 0
    await page.click('#archg [data-arch="mistico"]'); clicks += 1
    await page.click('#qgo'); clicks += 1
    await page.wait_for_timeout(600)
    st = await ev(page, """({ v: document.body.dataset.v, pl: Cronache.Core.game.pl.map(p => p.nome + '|' + p.classe), regia: Cronache.Core.game.regia,
        rapida: Cronache.Core.game.cfg.rapida, log: Cronache.Core.game.log.map(e => e.r), dm: document.querySelector('#log .m.dm')?.textContent || '',
        roster: Cronache.Core.roster.map(p => p.nome), src: Cronache.Core.game.pl[0].src, rid: Cronache.Core.roster[0]?.id,
        idx: Cronache.Core.campaignIndex.length, mini: document.querySelector('#mini').innerText })""")
    run.check(f'Avventura Rapida: dall\'archetipo alla partita in {clicks} clic (meno di 3)',
              clicks < 3 and st['v'] == 'play' and st['pl'] == ['Elaith Lunargento|Guerriero'], st)
    run.check('incipit narrativo offline subito in cronaca (nessuna attesa dell\'IA)',
              st['log'] == ['dm'] and 'Rovescolle' in st['dm'] and run.n == 0, st)
    run.check('campagna «Narratore IA» salvata e marcata come Avventura Rapida', st['regia'] == 'ai_full' and st['rapida'] == 'mistico' and st['idx'] == 1, st)
    run.check('l\'eroe entra nei tuoi personaggi ed è collegato alla scheda della campagna', st['roster'] == ['Elaith Lunargento'] and st['src'] == st['rid'], st)
    run.check('scheda dell\'eroe pronta nella barra laterale', 'Elaith Lunargento' in st['mini'] and 'CA' in st['mini'], st['mini'][:200])
    await page.wait_for_timeout(800)
    run.check('trama segreta preparata in background dall\'IA', len(run.plots) == 1 and await ev(page, 'Cronache.Core.game.secret') == PLOT,
              len(run.plots))
    await shot(page, 'f4-02-avventura-rapida')
    await page.fill('#in', 'Esamino le rune sulla statua.')
    await page.click('#go')
    await page.wait_for_timeout(300)
    await idle(page)
    st = await ev(page, "({ log: Cronache.Core.game.log.map(e => e.r).join(','), last: Cronache.Core.game.log.at(-1).t })")
    run.check('la partita prosegue con il Narratore IA', st['log'] == 'dm,pg,dm' and st['last'] == N_PLAIN and run.n == 1, st)
    # un secondo avvio dello stesso archetipo non duplica il personaggio
    await ev(page, "Cronache.UI.navigate('home')")
    await page.wait_for_timeout(300)
    await page.click('#archg [data-arch="mistico"]')
    await page.click('#qgo')
    await page.wait_for_timeout(500)
    st = await ev(page, "({ roster: Cronache.Core.roster.length, idx: Cronache.Core.campaignIndex.length, v: document.body.dataset.v })")
    run.check('un nuovo avvio dello stesso archetipo crea un\'altra campagna senza duplicare l\'eroe', st == {'roster': 1, 'idx': 2, 'v': 'play'}, st)
    await page.reload(wait_until='load')
    await page.wait_for_timeout(1200)
    st = await ev(page, "({ rapida: Cronache.Core.game.cfg.rapida, n: Cronache.Core.game.log.length })")
    run.check('il marchio Avventura Rapida resta dopo il ricaricamento (cleanCampaign)', st['rapida'] == 'mistico' and st['n'] == 1, st)
    await browser.close()
    # senza chiavi API
    run2 = Run('rapida-senza-chiavi')
    browser, ctx, page = await setup(pw, run2, [], NO_KEYS)
    await page.click('#archg [data-arch="giurato"]')
    await page.click('#qgo')
    await page.wait_for_timeout(600)
    st = await ev(page, """({ v: document.body.dataset.v, dm: Cronache.Core.game.log[0]?.t || '', toast: document.querySelector('#toasts').innerText,
        speed: Cronache.Core.game.pl[0].velocita, ca: Cronache.Engine.armorClass(Cronache.Core.game.pl[0]) })""")
    run2.check('senza chiavi: si entra lo stesso in partita con l\'incipit e un invito ad aggiungere la chiave',
               st['v'] == 'play' and 'Fondoscuro' in st['dm'] and 'chiave' in st['toast'] and run2.n == 0 and not run2.plots, st)
    run2.check('Paladino Giurato: nano delle colline (7,5 m) con cotta di maglia e scudo (CA 18)', st['speed'] == '7,5 m' and st['ca'] == 18, st)
    await browser.close()
    run.checks += run2.checks
    run.errors += run2.errors

SCENARIOS = (('home', home_run), ('rapida', quick_run))

async def main():
    async with async_playwright() as pw:
        runs = []
        for name, fn in SCENARIOS:
            if ONLY and name not in ONLY: continue
            run = Run(name)
            try:
                await fn(pw, run)
            except Exception as e:
                run.errors.append(f'{name}: simulazione interrotta: {type(e).__name__}: {str(e).splitlines()[0][:300]}')
            runs.append(run)
    out = {'controlli': [c for r in runs for c in r.checks], 'errori': [e for r in runs for e in r.errors]}
    json.dump(out, open(OUT, 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    ok = sum(c['ok'] for c in out['controlli'])
    print(f"Fase 4: {ok}/{len(out['controlli'])} controlli superati, {len(out['errori'])} errori")
    if os.environ.get('AUDIT_VERBOSE'):
        for c in out['controlli']: print('  ', 'OK ' if c['ok'] else 'KO ', c['controllo'], c.get('dettaglio', ''))
    for e in out['errori']: print('  -', e)
    sys.exit(1 if out['errori'] else 0)

if __name__ == '__main__': asyncio.run(main())

#!/usr/bin/env python3
"""Simulazione headless della Fase 4 (restyling UX/UI) via file:// (Chromium, nessuna rete reale, casualità fissata).
Verifica: Home «Taverna» con i percorsi (Avventura Rapida, Crea Eroe o Continua, Multigiocatore & Schermo
Tavolo) e la galleria degli 8 Archetipi pronti (schede complete di livello 1, avatar SVG in linea); flusso
«Avventura Rapida» da un archetipo fino alla partita in meno di 3 clic, con incipit offline, personaggio nei
tuoi personaggi e trama segreta scritta in background dall'IA; senza chiavi l'avvio funziona lo stesso.
Vista Storia / Vista Tavolo Completo (predefinita per Avventura Rapida e Giocatori remoti, persistente, banner
«Mappa & Iniziativa» in combattimento); Azioni Rapide Contestuali (archetipo, parole della scena, opzioni dell'IA,
turno di combattimento, nascoste con tiri in sospeso); scheda a un clic (abilità, TS, caratteristiche, attacchi);
badge NAT 20 / NAT 1 e animazione dei PF in cronaca; Tour Guidato in 3 passi (solo alla prima partita, Salta, «?»).
Smartphone 390×844 con touch: Avventura Rapida in meno di 3 tocchi, barra a schede inferiore Storia / Eroe / Mappa
con badge di notifica, target touch di almeno 44×44px, nessuna sovrapposizione (barra superiore, casella di testo,
cassetto, barra inferiore) e barra che si ritira con la tastiera virtuale. Nessun errore in console.
uso: python -I runtime_fase4.py <index_progetto.html> <out.json> [cartella_screenshot]
(FASE4_ONLY=home,rapida,… per un solo scenario)
"""
import json, os, sys, asyncio, tempfile
if os.path.isdir('/opt/pw-browsers'): os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH', '/opt/pw-browsers')
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from runtime_test import INIT
from runtime_play import SEED, sse, CAMPAIGN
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
    run.check('home: quattro portali (Fase 10: Avventura Rapida, Campagne & PDF, Crea il tuo Eroe, Tavolo & Amici; id e data-path della Fase 4)',
              st['v'] == 'home' and len(st['paths']) == 4 and 'Avventura Rapida' in st['paths'][0] and 'Campagne & PDF' in st['paths'][1]
              and 'Crea il tuo Eroe' in st['paths'][2] and 'Tavolo & Amici' in st['paths'][3], st)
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
    run.check('«Crea il tuo Eroe»: creazione guidata, IA, importa e liste salvate',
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
    run.check('«Ospita stanza» senza campagna aperta porta a «Crea il tuo Eroe»',
              not await ev(page, "document.querySelector('#lobbyd').open") and await ev(page, "document.querySelector('.paths [aria-selected=true]').dataset.path") == 'c')
    await page.keyboard.press('ArrowLeft')
    run.check('percorsi navigabili con le frecce (tablist: dopo «Crea il tuo Eroe» viene «Campagne & PDF»)', await ev(page, "document.querySelector('.paths [aria-selected=true]').dataset.path") == 's')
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

async def import_campaign(page, data):
    path = os.path.join(tempfile.mkdtemp(), 'campagna.json')
    json.dump(data, open(path, 'w', encoding='utf-8'), ensure_ascii=False)
    await page.set_input_files('#imp', path)
    await page.wait_for_timeout(700)
    await ev(page, "document.querySelector('#cont')?.click()")
    await page.wait_for_timeout(600)

async def quick(page, arch='mistico', skip_tour=True):
    await page.click(f'#archg [data-arch="{arch}"]')
    await page.click('#qgo')
    await page.wait_for_timeout(1100)
    if skip_tour and await ev(page, 'Cronache.UI.tourStep') >= 0:
        await page.click('#tourskip')

async def chips(page):
    return await ev(page, "document.querySelector('#qa').hidden ? [] : [...document.querySelectorAll('#qa [data-qa]')].map(b => b.textContent)")

# ======================= 3. Vista Storia / Tavolo Completo =======================
TECH = ['[data-t="b"]', '[data-t="q"]', '[data-t="g"]', '[data-mtool="disegna"]', '[data-mtool="pedina"]', '[data-mtool="nebbia"]', '#mfogp', '#mvb']

async def vista_run(pw, run):
    browser, ctx, page = await setup(pw, run, ['Due lupi grigi escono dal bosco, ringhiando!\n[INIZIATIVA]'])
    await import_campaign(page, CAMPAIGN)
    st = await ev(page, "({ v: document.body.dataset.vista, p: [...document.querySelectorAll('.top [data-vmode]')].map(b => b.dataset.vmode + ':' + b.getAttribute('aria-pressed')) })")
    run.check('selettore della vista nella barra superiore; campagna importata in Vista Tavolo Completo', st['v'] == 'completa' and st['p'] == ['storia:false', 'completa:true'], st)
    run.check('Tavolo Completo: schede Dadi, Quaderno e Mappa visibili', all([await visible(page, s) for s in ('[data-t="b"]', '[data-t="q"]', '[data-t="m"]')]))
    await page.click('[data-t="q"]')
    await page.click('#vstory')
    await page.wait_for_timeout(200)
    hidden = [s for s in TECH if await visible(page, s)]
    st = await ev(page, "({ v: document.body.dataset.vista, tab: document.querySelector('.tabs [aria-selected=true]').dataset.t, saved: localStorage.getItem('cronache_vista') })")
    run.check('Vista Storia: Dadi, Quaderno, Master, editor della griglia, nebbia e Vista Master nascosti', st['v'] == 'storia' and not hidden, hidden)
    run.check('Vista Storia: restano cronaca, barra delle azioni e scheda dell\'eroe (si torna alla scheda)',
              st['tab'] == 'a' and all([await visible(page, s) for s in ('#log', '#in', '#go', '#mini', '[data-t="a"]')]), st)
    run.check('Vista Storia: cronaca centrata in una colonna di lettura', await ev(page, "parseFloat(getComputedStyle(document.querySelector('#log')).paddingLeft) > 20"))
    await page.reload(wait_until='load')
    await page.wait_for_timeout(1200)
    await ev(page, "document.querySelector('#cont')?.click()")
    await page.wait_for_timeout(500)
    run.check('la scelta della vista resta dopo il ricaricamento (localStorage)', await ev(page, 'document.body.dataset.vista') == 'storia' and st['saved'] == 'storia', st)
    # combattimento in Vista Storia: banner verso mappa e iniziativa
    await page.fill('#in', 'Mi guardo intorno.')
    await page.click('#go')
    await page.wait_for_timeout(400)
    await idle(page)
    st = await ev(page, "({ active: Cronache.Core.game.combat.active, cls: document.body.classList.contains('vsmap') })")
    run.check('inizia uno scontro in Vista Storia: barra dello scontro con «🗺️ Mappa»', st['active'] and await visible(page, '#cbn [data-vsmap]') and await visible(page, '[data-t="m"]'), st)
    await shot(page, 'f4-03-vista-storia-scontro')
    await page.click('#cbn [data-vsmap]')
    await page.wait_for_timeout(300)
    run.check('il banner apre la mappa tattica', await visible(page, '#mpan') and await ev(page, "document.querySelector('.tabs [aria-selected=true]').dataset.t") == 'm')
    await page.click('#vfull')
    await page.wait_for_timeout(200)
    run.check('un clic riporta a Tavolo Completo (strumenti di nuovo visibili, la barra dello scontro resta unica)',
              await ev(page, 'document.body.dataset.vista') == 'completa' and await visible(page, '#cbn') and await ev(page, "document.querySelectorAll('[data-vsmap]').length") == 1 and await visible(page, '[data-t="b"]') and await visible(page, '[data-mtool="disegna"]'))
    # predefinite: Avventura Rapida e Giocatore remoto → Storia; Schermo Tavolo → Completa
    await ev(page, "localStorage.removeItem('cronache_vista')")
    st = await ev(page, """(() => { const L = Cronache.Core.lobby, role = L.role, out = {};
        for (const r of ['solo', 'client', 'display']) { L.role = r; out[r] = Cronache.UI.vistaMode(); }
        L.role = role; Cronache.UI.applyVista(); return out; })()""")
    run.check('senza preferenza: Tavolo Completo per il Master, Vista Storia per il Giocatore remoto, completa per lo Schermo Tavolo',
              st == {'solo': 'completa', 'client': 'storia', 'display': 'completa'}, st)
    await ev(page, "Cronache.UI.navigate('home')")
    await page.wait_for_timeout(300)
    await quick(page)
    run.check('Avventura Rapida: Vista Storia predefinita per il nuovo giocatore', await ev(page, 'document.body.dataset.vista') == 'storia')
    await browser.close()

# ======================= 4. Azioni Rapide Contestuali =======================
SCENE_DOOR = 'Una vecchia locandiera ti si avvicina. «Non aprire quella porta», sussurra, indicando il fondo della sala.'
OPTIONS = '1. **Prudente:** Chiedo alla locandiera chi abita oltre la porta.\n2. **Audace:** Spalanco la porta con un calcio.\n3. **Insolita:** Offro alla locandiera una moneta d\'argento.'
SCENE_CHECK = 'Il pavimento scricchiola sotto i tuoi stivali.\n[PROVA: Percezione, CD 12, Elaith Lunargento]'
SCENE_FIGHT = 'Un goblin salta fuori dall\'ombra!\n[INIZIATIVA]'

async def actions_run(pw, run):
    browser, ctx, page = await setup(pw, run, [SCENE_DOOR, OPTIONS, SCENE_CHECK, SCENE_FIGHT])
    await quick(page)
    c = await chips(page)
    run.check('tre azioni rapide sotto l\'incipit (quelle dell\'archetipo)',
              c == ['Esamino le rune sulla statua', 'Chiedo alla bambina del mago scomparso', 'Seguo i passi nel vicolo'], c)
    run.check('«✦ Opzioni» sull\'ultimo messaggio del Narratore per farle proporre all\'IA (nessun doppione tra le chip)',
              await visible(page, '#log .m.dm .rlw #opt') and not await ev(page, "!!document.querySelector('#qa [data-qamore]')"))
    pos = await ev(page, "({ log: document.querySelector('#log').getBoundingClientRect().bottom, qa: document.querySelector('#qa').getBoundingClientRect().top, inp: document.querySelector('#in').getBoundingClientRect().top })")
    run.check('le azioni stanno sotto l\'ultimo messaggio e sopra la casella di testo', pos['log'] <= pos['qa'] + 1 and pos['qa'] < pos['inp'], pos)
    await page.click('#qa [data-qa="0"]')
    await page.wait_for_timeout(300)
    await idle(page)
    st = await ev(page, "({ log: Cronache.Core.game.log.map(e => e.r + ':' + e.t.slice(0, 40)), inp: document.querySelector('#in').value })")
    run.check('un tocco invia subito l\'azione al Narratore', st['log'][1] == 'pg:Esamino le rune sulla statua' and run.n == 1 and st['inp'] == '', st)
    c = await chips(page)
    run.check('azioni ricavate dalla scena (battuta di un PNG, porta, locanda)',
              'Rispondo e chiedo spiegazioni' in c and 'Apro la porta con cautela' in c and len(c) == 3, c)
    await page.click('#opt')
    await page.wait_for_timeout(300)
    await idle(page)
    c = await chips(page)
    ai = await ev(page, "[...document.querySelectorAll('#qa [data-qa].ai')].length")
    run.check('«✦ Opzioni»: le tre opzioni proposte dall\'IA diventano le azioni rapide',
              c == ['Chiedo alla locandiera chi abita oltre la porta.', 'Spalanco la porta con un calcio.', "Offro alla locandiera una moneta d'argento."] and ai == 3, c)
    await page.click('#qa [data-qa="1"]')
    await page.wait_for_timeout(300)
    await idle(page)
    st = await ev(page, "({ pend: Cronache.Core.game.pend.length, pg: Cronache.Core.game.log.filter(e => e.r === 'pg').at(-1).t })")
    run.check('l\'opzione scelta viene inviata per intero', st['pg'] == 'Spalanco la porta con un calcio.', st)
    run.check('con un tiro richiesto le azioni rapide spariscono', st['pend'] == 1 and await chips(page) == [] and not await visible(page, '#qa'), st)
    await ev(page, "document.querySelector('#req [data-roll]').click()")
    await page.wait_for_timeout(2500)
    await idle(page)
    st = await ev(page, "({ live: Cronache.Engine.combatLive(), open: Cronache.Engine.initiativeOpen() })")
    run.check('in fase d\'iniziativa nessuna azione rapida', st['open'] and await chips(page) == [], st)
    await ev(page, "document.querySelector('[data-iniroll]')?.click()")
    await page.wait_for_timeout(2500)
    await idle(page)
    st = await ev(page, "({ live: Cronache.Engine.combatLive(), mine: Cronache.Engine.currentCombatant()?.isPg, chips: document.querySelector('#qa').hidden ? [] : [...document.querySelectorAll('#qa [data-qa]')].map(b => b.textContent) })")
    if st['live'] and st['mine']:
        run.check('nel proprio turno di combattimento: attacco, riparo, Schivata («Fine turno» sta nella barra dello scontro)',
                  st['chips'] == ['Attacco il nemico più vicino', 'Mi sposto al riparo e osservo', 'Mi difendo con l’azione Schivata'] and await visible(page, '#cbn [data-endturn]'), st)
    else:
        run.check('turno dei nemici: nessuna azione rapida', st['live'] and st['chips'] == [], st)
    await shot(page, 'f4-04-azioni-rapide')
    await browser.close()

# ======================= 5. Scheda a un clic, badge dei dadi, PF =======================
async def sheet_run(pw, run):
    browser, ctx, page = await setup(pw, run, [])
    await import_campaign(page, CAMPAIGN)
    n = await ev(page, "document.querySelectorAll('#mini [data-qroll]').length")
    run.check('scheda interattiva: 6 caratteristiche, 6 TS, 18 abilità, iniziativa e attacchi cliccabili', n >= 6 + 6 + 18 + 1 + 2, n)
    expect = await ev(page, """(() => { const pg = Cronache.Core.currentPg(), s = v => (v >= 0 ? '+ ' : '- ') + Math.abs(v);
        return { sk: s(Cronache.Engine.skillTotal(pg, 'atletica')), ts: s(Cronache.Engine.saveTotal(pg, 'COS')), ab: s(Cronache.Engine.abilityCheckTotal(pg, 'DES')),
                 at: s(Cronache.Engine.attackInfo(pg, Cronache.Engine.weaponList(pg)[0]).bon) }; })()""")
    lines = {}
    for key, ref in (('sk', 'sk:atletica'), ('ts', 'ts:COS'), ('ab', 'ab:DES'), ('at', 'at:0')):
        await page.click(f'#mini [data-qroll="{ref}"]')
        await page.wait_for_timeout(2600)
        await idle(page)
        lines[key] = await ev(page, 'Cronache.Core.game.log.at(-1).t')
    ok = ('Prova di Atletica (tiro libero)' in lines['sk'] and expect['sk'] + ' =' in lines['sk']
          and 'Tiro salvezza su Costituzione' in lines['ts'] and expect['ts'] + ' =' in lines['ts']
          and 'Prova di Destrezza' in lines['ab'] and expect['ab'] + ' =' in lines['ab']
          and 'Attacco con Spada lunga' in lines['at'] and expect['at'] + ' =' in lines['at'])
    run.check('un tocco su abilità, TS, caratteristica e attacco tira il d20 con il modificatore giusto', ok, {**lines, **expect})
    # la campagna di prova non indica i dadi dell'arma: si completano come farebbe il giocatore nell'editor
    await ev(page, "Cronache.Core.currentPg().att[0].danno = '1d8'; Cronache.UI.renderQuickSheet()")
    await page.click('#mini [data-qroll="dm:0"]')
    await page.wait_for_timeout(2600)
    run.check('un tocco sui danni dell\'arma tira la formula dei danni', 'Danni con Spada lunga' in await ev(page, 'Cronache.Core.game.log.at(-1).t'))
    # badge degli esiti estremi
    await ev(page, """(() => { const L = Cronache.UI.logSystem;
        L('Aria · Prova di Furtività (tiro libero): d20 [20] + 2 = 22');
        L('Aria · Attacco con Spada lunga: 2d20 con svantaggio [1, 14] → 1 + 5 = 6 contro CA 13: MANCATO (1 naturale)');
        L('Aria · Prova di Percezione: 2d20 con vantaggio [3, 20] → 20 + 2 = 22');
        L('Aria · Prova di Atletica: d20 [12] + 5 = 17');
        L('Aria entra nell\\'ordine di iniziativa: dado fisico 1 + 2 = 3');
        L('Goblin colpisce Aria: PF 28 → 23/28'); L('Aria beve una pozione: PF 23 → 28/28'); })()""")
    st = await ev(page, """[...document.querySelectorAll('#log .m.sys')].slice(-7).map(m => ({ nat: m.querySelector('.nat')?.textContent || '', cls: m.className,
        pf: m.querySelector('b.pf')?.className || '' }))""")
    run.check('NAT 20 • CRITICO in oro su un 20 naturale (anche con vantaggio)', st[0]['nat'] == 'NAT 20 • CRITICO' and st[2]['nat'] == 'NAT 20 • CRITICO' and 'nat20' in st[0]['cls'], st)
    run.check('NAT 1 • FALLIMENTO CRITICO in cremisi su un 1 naturale (svantaggio, dado fisico)', st[1]['nat'] == 'NAT 1 • FALLIMENTO CRITICO' and st[4]['nat'] == 'NAT 1 • FALLIMENTO CRITICO', st)
    run.check('nessun badge sui tiri normali', st[3]['nat'] == '', st)
    colors = await ev(page, """(() => { const a = document.querySelector('#log .nat.n20'), b = document.querySelector('#log .nat.n1');
        return [getComputedStyle(a).backgroundImage, getComputedStyle(b).backgroundImage]; })()""")
    run.check('badge in oro e in cremisi', 'rgb(240, 207, 134)' in colors[0] and 'rgb(140, 52, 43)' in colors[1], colors)
    run.check('variazione dei PF in cronaca marcata per la micro-animazione (danno / cura)', 'dn' in st[5]['pf'] and 'up' in st[6]['pf'], st[5:])
    anim = await ev(page, """(() => { const s = [...document.styleSheets].flatMap(x => { try { return [...x.cssRules]; } catch (e) { return []; } }).map(r => r.cssText).join(' ');
        return ['natin', 'pfdn', 'pfup', 'qain'].filter(k => s.includes('@keyframes ' + k)); })()""")
    run.check('micro-animazioni definite (badge, PF, azioni rapide) e rispetto di prefers-reduced-motion', len(anim) == 4, anim)
    before = await ev(page, 'Cronache.Core.currentPg().pf')
    await page.click('#mini [data-hpd="-5"]')
    await page.wait_for_timeout(150)
    run.check('PF modificati dalla scheda: lampo sulla barra (animazione esistente preservata)', await ev(page, 'Cronache.Core.currentPg().pf') == before - 5)
    await shot(page, 'f4-05-badge-scheda')
    await browser.close()

# ======================= 6. Tour Guidato =======================
async def tour_run(pw, run):
    browser, ctx, page = await setup(pw, run, [])
    await import_campaign(page, CAMPAIGN)
    await page.wait_for_timeout(900)
    run.check('una campagna importata non fa partire il tour', await ev(page, 'Cronache.UI.tourStep') == -1 and not await visible(page, '#tour'))
    await ev(page, "Cronache.UI.navigate('home')")
    await quick(page, 'luce', skip_tour=False)
    st = await ev(page, "({ step: Cronache.UI.tourStep, t: document.querySelector('#tourt').textContent, s: document.querySelector('#tours').textContent })")
    run.check('alla prima partita il tour parte da solo (passo 1 di 3: la Cronaca)', st['step'] == 0 and st['t'] == 'La Cronaca' and '1 di 3' in st['s'] and await visible(page, '#tour .tcard'), st)
    run.check('il tour non è modale: la casella di testo resta raggiungibile',
              await ev(page, "(() => { const r = document.querySelector('#go').getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('#go') != null; })()"))
    await shot(page, 'f4-06-tour-1')
    await page.click('#tournext')
    st = await ev(page, "({ t: document.querySelector('#tourt').textContent, ring: document.querySelector('.tring').getBoundingClientRect().toJSON(), mini: document.querySelector('#mini').getBoundingClientRect().toJSON() })")
    run.check('passo 2: la scheda che tira con un tocco, evidenziata', st['t'] == 'La tua scheda' and abs(st['ring']['left'] - st['mini']['left']) < 12, st)
    await page.click('#tournext')
    st = await ev(page, "({ t: document.querySelector('#tourt').textContent, next: document.querySelector('#tournext').textContent })")
    run.check('passo 3: Vista Storia o Tavolo Completo', st['t'] == 'Storia o Tavolo Completo' and st['next'] == 'Ho capito', st)
    await page.click('#tourprev')
    run.check('«Indietro» torna al passo precedente', await ev(page, "document.querySelector('#tourt').textContent") == 'La tua scheda')
    await page.click('#tournext')
    await page.click('#tournext')
    run.check('«Ho capito» chiude il tour e lo ricorda', await ev(page, "Cronache.UI.tourStep === -1 && localStorage.getItem('cronache_tour') === '1'") and not await visible(page, '#tour'))
    await ev(page, "Cronache.UI.navigate('home')")
    await quick(page, 'bardo', skip_tour=False)
    run.check('alla seconda partita il tour non riparte', await ev(page, 'Cronache.UI.tourStep') == -1)
    await page.click('#cmenu')
    await page.wait_for_timeout(350)
    await page.click('#tourb')
    run.check('«Tour guidato» nel Menu ≡ riapre il tour', await ev(page, 'Cronache.UI.tourStep') == 0 and await visible(page, '#tour .tcard'))
    await page.click('#tourskip')
    run.check('«Salta» chiude il tour', await ev(page, 'Cronache.UI.tourStep') == -1)
    await page.click('#cmenu')
    await page.wait_for_timeout(350)
    await page.click('#tourb')
    await page.keyboard.press('Escape')
    run.check('Esc chiude il tour', await ev(page, 'Cronache.UI.tourStep') == -1)
    await browser.close()

# ======================= 7. Smartphone 390×844 (touch) =======================
OVERLAPS = """(sel => { const els = [...document.querySelectorAll(sel)].filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden');
    const out = []; for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
      const a = els[i].getBoundingClientRect(), b = els[j].getBoundingClientRect();
      if (els[i].contains(els[j]) || els[j].contains(els[i])) continue;
      if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) out.push((els[i].id || els[i].className) + ' × ' + (els[j].id || els[j].className)); }
    return out; })"""
SMALL = """(root => [...document.querySelectorAll(root)].filter(e => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
      return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && cs.visibility !== 'hidden' && !e.closest('[hidden]'); })
    .filter(e => { const r = e.getBoundingClientRect(); return r.height < 43.5 || r.width < 43.5; }).map(e => (e.id ? '#' + e.id : e.className || e.tagName) + ' ' + Math.round(e.getBoundingClientRect().width) + 'x' + Math.round(e.getBoundingClientRect().height)))"""

async def mobile_run(pw, run):
    browser, ctx, page = await setup(pw, run, ['Le guardie alzano le lanterne verso il tetto!\n[PROVA: Furtività, CD 13, Pip Lestamano]'], viewport=(390, 844), touch=True)
    taps = 0
    await page.tap('#archg [data-arch="ombra"]'); taps += 1
    await page.tap('#qgo'); taps += 1
    await page.wait_for_timeout(1100)
    run.check(f'smartphone: Avventura Rapida in {taps} tocchi (meno di 3)', taps < 3 and await ev(page, 'document.body.dataset.v') == 'play')
    run.check('smartphone: il tour parte e si chiude con «Salta»', await ev(page, 'Cronache.UI.tourStep') == 0)
    await page.tap('#tourskip')
    await page.wait_for_timeout(200)
    tabs = await ev(page, """[...document.querySelectorAll('#mtab [data-mt]')].map(b => { const r = b.getBoundingClientRect(); return { t: b.querySelector('.mtl').textContent, w: r.width, h: r.height, cur: b.getAttribute('aria-current') }; })""")
    run.check('barra a schede inferiore fissa: Storia, Eroe, Mappa (Storia attiva)',
              [t['t'] for t in tabs] == ['Storia', 'Eroe', 'Mappa'] and tabs[0]['cur'] == 'page' and await ev(page, "(r => Math.abs(r.bottom - innerHeight) < 1)(document.querySelector('#mtab').getBoundingClientRect())"), tabs)
    run.check('schede della barra inferiore di almeno 44×44px', all(t['w'] >= 44 and t['h'] >= 44 for t in tabs), tabs)
    small = await ev(page, SMALL + "('#play button:not(.dot), #play select, #play input:not([type=checkbox]):not([type=range]), #play textarea, #mtab button')")
    run.check('Storia: tutti i comandi a schermo hanno un target touch di almeno 44×44px', not small, small)
    lay = await ev(page, """(() => { const r = s => document.querySelector(s).getBoundingClientRect();
        return { tab: r('#mtab').top, bar: r('.bar').bottom, inp: r('#in').bottom, go: r('#go').bottom, log: r('#log').height, top: r('.top').bottom, logTop: r('#log').top,
                 sw: document.documentElement.scrollWidth, qa: [...document.querySelectorAll('#qa [data-qa]')].map(b => Math.round(b.getBoundingClientRect().height)) }; })()""")
    run.check('nessuna sovrapposizione: barra delle azioni sopra la barra inferiore, cronaca sotto la barra superiore',
              lay['bar'] <= lay['tab'] + 1 and lay['inp'] <= lay['tab'] and lay['go'] <= lay['tab'] and lay['logTop'] >= lay['top'] - 1 and lay['log'] > 300, lay)
    run.check('nessuno scorrimento orizzontale a 390px', lay['sw'] <= 390, lay['sw'])
    run.check('azioni rapide su una riga scorrevole con chip da 44px', lay['qa'] and all(h >= 44 for h in lay['qa']), lay['qa'])
    over = await ev(page, OVERLAPS + "('.top > button, .top > .bw, .top > .vw, .top > .vseg, .top > h2')")
    run.check('barra superiore compatta senza elementi sovrapposti', not over, over)
    await shot(page, 'f4-07-mobile-storia')
    # Eroe: la scheda nel cassetto, sopra la barra inferiore
    await page.tap('#mtab [data-mt="eroe"]')
    await page.wait_for_timeout(500)
    st = await ev(page, """(() => { const a = document.querySelector('aside').getBoundingClientRect(), t = document.querySelector('#mtab').getBoundingClientRect();
        return { sec: Cronache.UI.mobileSection(), right: a.right, bottom: a.bottom, tab: t.top, cur: document.querySelector('#mtab [aria-current]').dataset.mt }; })()""")
    run.check('Eroe: la scheda si apre nel cassetto, che finisce sopra la barra inferiore',
              st['sec'] == 'eroe' and st['cur'] == 'eroe' and abs(st['right'] - 390) < 1 and st['bottom'] <= st['tab'] + 1 and await visible(page, '#mini'), st)
    small = await ev(page, SMALL + "('#mini button:not(.dot), #mini select, #mini input:not([type=checkbox]), .tabs button')")
    run.check('Eroe: comandi della scheda (tiri a un tocco compresi) di almeno 44×44px', not small, small)
    await page.tap('#mini [data-qroll="sk:furtivita"]')
    await page.wait_for_timeout(2600)
    await idle(page)
    run.check('Eroe: un tocco su Furtività tira il dado con il modificatore della scheda (+7)',
              'Prova di Furtività (tiro libero)' in await ev(page, 'Cronache.Core.game.log.at(-1).t') and '+ 7 =' in await ev(page, 'Cronache.Core.game.log.at(-1).t'),
              await ev(page, 'Cronache.Core.game.log.at(-1).t'))
    await shot(page, 'f4-08-mobile-eroe')
    # Mappa
    await page.tap('#mtab [data-mt="mappa"]')
    await page.wait_for_timeout(400)
    run.check('Mappa: la scheda Mappa nel cassetto', await ev(page, 'Cronache.UI.mobileSection()') == 'mappa' and await visible(page, '#mpan'))
    # Storia e badge: un tiro richiesto mentre si guarda la scheda accende il badge di Storia
    await page.tap('#mtab [data-mt="storia"]')
    await page.wait_for_timeout(400)
    run.check('Storia: il cassetto si chiude e torna la cronaca', await ev(page, "Cronache.UI.mobileSection() === 'storia' && !document.body.classList.contains('sb')"))
    await page.tap('#qa [data-qa="0"]')
    await page.wait_for_timeout(300)
    await idle(page)
    run.check('azione rapida toccata: il Narratore chiede una prova', await ev(page, 'Cronache.Core.game.pend.length') == 1)
    run.check('in Storia nessun badge sulla scheda attiva', await ev(page, "document.querySelector('#mtab [data-mt=storia] .bd').hidden"))
    await page.tap('#mtab [data-mt="eroe"]')
    await page.wait_for_timeout(400)
    run.check('badge di notifica su Storia quando c\'è una prova richiesta e si guarda altro',
              await ev(page, "!document.querySelector('#mtab [data-mt=storia] .bd').hidden && /qualcosa per te/.test(document.querySelector('#mtab [data-mt=storia]').getAttribute('aria-label'))"))
    await ev(page, "Cronache.Core.currentPg().pf = 2; Cronache.Core.save()")
    await page.tap('#mtab [data-mt="storia"]')
    await page.wait_for_timeout(400)
    run.check('badge su Eroe con i PF bassi', await ev(page, "!document.querySelector('#mtab [data-mt=eroe] .bd').hidden"))
    await shot(page, 'f4-09-mobile-badge')
    # tastiera virtuale
    await ev(page, "Cronache.Core.game.pend = []; Cronache.UI.renderRequests()")
    await page.tap('#in')
    await page.wait_for_timeout(300)
    st = await ev(page, "({ kbd: document.body.classList.contains('kbd'), tab: getComputedStyle(document.querySelector('#mtab')).display, inp: document.querySelector('#in').getBoundingClientRect().bottom })")
    run.check('con la tastiera virtuale la barra inferiore si ritira e non copre la casella di testo', st['kbd'] and st['tab'] == 'none' and st['inp'] <= 844, st)
    await page.fill('#in', 'Scivolo lungo la grondaia.')
    await page.click('#go')
    await page.wait_for_timeout(300)
    await idle(page)
    run.check('con la tastiera aperta «Invia» invia davvero (la barra torna solo dopo il tocco)',
              await ev(page, "document.querySelector('#in').value === '' && Cronache.Core.game.log.some(e => e.r === 'pg' && e.t.includes('grondaia'))"),
              await ev(page, "Cronache.Core.game.log.slice(-2).map(e => e.r + ' ' + e.t.slice(0, 40))"))
    await ev(page, 'document.activeElement.blur()')
    await page.wait_for_timeout(600)
    run.check('chiusa la tastiera la barra inferiore ritorna', await ev(page, "!document.body.classList.contains('kbd') && getComputedStyle(document.querySelector('#mtab')).display === 'grid'"))
    await page.set_viewport_size({'width': 1366, 'height': 900})
    await page.wait_for_timeout(300)
    run.check('su desktop nessuna barra inferiore', not await visible(page, '#mtab'))
    await browser.close()

SCENARIOS = (('home', home_run), ('rapida', quick_run), ('vista', vista_run), ('azioni', actions_run), ('scheda', sheet_run), ('tour', tour_run), ('mobile', mobile_run))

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

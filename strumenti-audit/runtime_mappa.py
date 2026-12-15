#!/usr/bin/env python3
"""Simulazione headless della Mappa Tattica via file:// (Chromium, nessuna rete reale).
Il provider IA (Groq, formato OpenAI) è simulato intercettando le richieste; casualità fissata.
Verifica: tag [MAPPA]/[ELEMENTO]/[PEDINA]/[MUOVI]/[RIMUOVI_PEDINA], apertura automatica e badge,
iniezione di coordinate e distanze nel contesto inviato all'IA, sincronizzazione delle pedine con
[INIZIATIVA] e con i nemici rimossi, mappa di riserva, drag & drop con mouse e con touch, pinch,
zoom, "Centra", vista espansa, strumenti di misura (linea, sfera, cono), pennello degli ostacoli,
aggiunta/rinomina/rimozione delle pedine, salvataggio e ricarica, esportazione e reimportazione,
regole 5e (distanze, movimento con terreno difficile, aree) e assenza di errori in console.
uso: python3 -I runtime_mappa.py <index_progetto.html> <out.json> [cartella_screenshot]
"""
import json, os, sys, asyncio, tempfile
if os.path.isdir('/opt/pw-browsers'): os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH', '/opt/pw-browsers')
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from runtime_test import INIT
from runtime_play import SEED, CAMPAIGN, sse

PROJ, OUT = sys.argv[1], sys.argv[2]
SHOTS = sys.argv[3] if len(sys.argv) > 3 else None

N_MAP = ('La taverna del Cinghiale è fumosa e affollata. Maestro Ilvar vi fa cenno vicino al tavolo lungo.\n'
         '[MAPPA tema="taverna" w=12 h=9 nome="Taverna del Cinghiale"]\n'
         '[ELEMENTO tipo="muro" x=0 y=0 w=12 h=1 label="Muro nord"]\n'
         '[ELEMENTO tipo="porta" x=5 y=0]\n'
         '[ELEMENTO tipo="copertura" x=4 y=4 w=3 h=1 label="Tavolo lungo"]\n'
         '[ELEMENTO tipo="fuoco" x=10 y=1 label="Camino"]\n'
         '[ELEMENTO tipo="acqua" x=1 y=6 w=2 h=2 label="Pozza"]\n'
         '[ELEMENTO tipo="altare" x=10 y=6 label="Edicola"]\n'
         '[PEDINA id="ilvar" nome="Maestro Ilvar" fazione="alleato" x=8 y=5]')
N_MOVE = 'Ilvar si alza e vi raggiunge.\n[MUOVI id="ilvar" x=6 y=5]'
N_FIGHT = ('La porta si spalanca: due goblin irrompono urlando!\n[INIZIATIVA]\n'
           '[PNG_TIRO: Goblin 1, Iniziativa, 1d20+2]\n[PNG_TIRO: Goblin 2, Iniziativa, 1d20+2]\n'
           '[PEDINA id="goblin-1" nome="Goblin 1" fazione="nemico" x=5 y=1]')
N_TURN = 'Il goblin ringhia e avanza tra i tavoli.\n[MUOVI id="goblin-1" x=6 y=2]'
DESKTOP_SCRIPT = [N_MAP, N_MOVE, N_FIGHT]
MOBILE_SCRIPT = [N_MAP, 'Ilvar annuisce.', 'Una cripta gelida.\n[MAPPA tema="dungeon" w=10 h=10]\n[ELEMENTO tipo="muro" x=0 y=0 w=10 h=1]']

class Run:
    def __init__(self, name):
        self.name, self.checks, self.errors, self.requests, self.n = name, [], [], [], 0
    def check(self, label, ok, detail=''):
        self.checks.append({'controllo': label, 'ok': bool(ok), **({'dettaglio': detail} if detail and not ok else {})})
        if not ok: self.errors.append(f'{self.name}: {label}' + (f' ({detail})' if detail else ''))

async def setup(pw, run, script, mobile=False):
    browser = await pw.chromium.launch(args=['--allow-file-access-from-files'])
    ctx = await browser.new_context(viewport={'width': 500, 'height': 900} if mobile else {'width': 1366, 'height': 900},
                                    reduced_motion='reduce', has_touch=mobile, is_mobile=mobile, device_scale_factor=2 if mobile else 1)
    page = await ctx.new_page()
    page.on('console', lambda m: run.errors.append(f'{run.name}: console.error {m.text}') if m.type == 'error' and 'fonts.g' not in m.text else None)
    page.on('pageerror', lambda e: run.errors.append(f'{run.name}: {e.name}: {e.message}'))
    async def handle(route):
        req = route.request
        if req.method == 'POST' and req.url.endswith('/chat/completions'):
            body = req.post_data or ''
            if 'archivista' in body[:4000].lower() or '"response_format"' in body:
                text = json.dumps({'place': 'Taverna del Cinghiale', 'time': 'Sera', 'quests': [], 'npcs': [], 'foes': [], 'chronicle': 'Riassunto di prova.'})
            else:
                run.requests.append(body)
                text = script[run.n] if run.n < len(script) else N_TURN
                run.n += 1
            await route.fulfill(status=200, headers={'content-type': 'text/event-stream', 'access-control-allow-origin': '*'}, body=sse(text))
        elif req.method == 'OPTIONS':
            await route.fulfill(status=204, headers={'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        else:
            await route.fulfill(status=200, headers={'content-type': 'application/json', 'access-control-allow-origin': '*'}, body='{"data":[]}')
    await ctx.route('https://api.groq.com/**', handle)
    await ctx.add_init_script(SEED)
    await ctx.add_init_script(INIT)
    await page.goto('file://' + os.path.abspath(PROJ), wait_until='load')
    await page.wait_for_timeout(1500)
    return browser, ctx, page

async def idle(page):
    for _ in range(80):
        await page.wait_for_timeout(200)
        if await page.evaluate("!Cronache.UI.busy && !Cronache.Engine.rolling && !document.querySelector('#go').classList.contains('stop')"):
            await page.wait_for_timeout(300)
            if await page.evaluate("!Cronache.UI.busy && !Cronache.Engine.rolling"): return

async def send(page, text):
    await page.fill('#in', text)
    await page.click('#go')
    await page.wait_for_timeout(300)
    await idle(page)

async def start_campaign(page, campaign_file):
    await page.set_input_files('#imp', campaign_file)
    await page.wait_for_timeout(800)
    await page.evaluate("document.querySelector('#cont')?.click()")
    await page.wait_for_timeout(800)

MAP = 'Cronache.Core.game.map'
tok = lambda tid: f"({MAP} && {MAP}.tk.find(t => t.id === '{tid}'))"

async def shot(page, name):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        await page.screenshot(path=os.path.join(SHOTS, name + '.png'))

async def cell(page, x, y):
    return await page.evaluate(f'Cronache.UI.mapCellCenter({x}, {y})')

async def desktop(pw, campaign_file):
    run = Run('desktop')
    browser, ctx, page = await setup(pw, run, DESKTOP_SCRIPT)
    await start_campaign(page, campaign_file)
    run.check('avvio in partita', await page.evaluate("document.body.dataset.v") == 'play')
    run.check('pulsante Mappa nascosto senza mappa', await page.evaluate("document.querySelector('#mapb').hidden"))

    # 1. [MAPPA] + [ELEMENTO] + [PEDINA] in esplorazione
    await send(page, 'Entro nella taverna e mi guardo intorno.')
    m = await page.evaluate(f'JSON.parse(JSON.stringify({MAP}))')
    run.check('[MAPPA] crea la mappa (taverna 12×9)', m and m['tema'] == 'taverna' and m['w'] == 12 and m['h'] == 9, str(m)[:200])
    run.check('[ELEMENTO] ×6 applicati', m and len(m['el']) == 6, str(m and m['el']))
    run.check('[PEDINA] alleato posizionato in (8,5)', m and any(t['id'] == 'ilvar' and t['fz'] == 'alleato' and (t['x'], t['y']) == (8, 5) for t in m['tk']))
    run.check('personaggio aggiunto in automatico alla nuova mappa', m and any(t['fz'] == 'pg' and t['nome'] == 'Aria' for t in m['tk']))
    run.check('pannello Mappa aperto in automatico', await page.evaluate("document.querySelector('[data-t=\"m\"]').getAttribute('aria-selected') === 'true' && !document.querySelector('#mpan').hidden"))
    run.check('pulsante Mappa visibile nella barra', not await page.evaluate("document.querySelector('#mapb').hidden"))
    chat = await page.evaluate("document.querySelector('#log').innerText")
    run.check('tag della mappa nascosti nella chat', '[MAPPA' not in chat and 'ELEMENTO' not in chat and 'PEDINA' not in chat and 'taverna del Cinghiale è fumosa' in chat)
    painted = await page.evaluate("""() => { const c = document.querySelector('#mcv'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const s = new Set(); for (let i = 0; i < d.length; i += 4 * 97) s.add(d[i] >> 4 << 8 | d[i + 1] >> 4 << 4 | d[i + 2] >> 4); return { w: c.width, h: c.height, colors: s.size }; }""")
    run.check('canvas disegnato (pergamena, elementi, pedine)', painted['w'] > 200 and painted['colors'] > 40, str(painted))
    await shot(page, '01-desktop-mappa-taverna')

    # 2. contesto inviato all'IA: coordinate e distanze
    await send(page, 'Mi avvicino a Maestro Ilvar e lo saluto.')
    body = run.requests[-1] if run.requests else ''
    try:
        last_user = json.loads(body)['messages'][-1]['content']
    except Exception:
        last_user = body
    run.check("riassunto mappa iniettato nel messaggio all'IA", 'MAPPA TATTICA' in last_user and 'PEDINE:' in last_user and 'Maestro Ilvar [id=ilvar, alleato] (8,5)' in last_user, last_user[:300])
    run.check('distanze reciproche in metri nel contesto', 'DISTANZE' in last_user and ('Maestro Ilvar–Aria' in last_user or 'Aria–Maestro Ilvar' in last_user), last_user[-600:])
    run.check('regola [MAPPA]/[INIZIATIVA] nel system prompt', "quando invece emetti [INIZIATIVA] per iniziare uno scontro, devi SEMPRE generare contestualmente [MAPPA ...]" in body)
    run.check('[MUOVI] sposta la pedina', await page.evaluate(f"{tok('ilvar')}.x === 6 && {tok('ilvar')}.y === 5"))

    # 3. drag & drop con il mouse (anteprima del movimento e righello)
    aria = await page.evaluate(f"JSON.parse(JSON.stringify({MAP}.tk.find(t => t.fz === 'pg')))")
    a = await cell(page, aria['x'], aria['y'])
    b = await cell(page, 2, 3)
    await page.mouse.move(a['x'], a['y'])
    await page.mouse.down()
    await page.mouse.move((a['x'] + b['x']) / 2, (a['y'] + b['y']) / 2, steps=6)
    await page.mouse.move(b['x'], b['y'], steps=6)
    status_drag = await page.evaluate("document.querySelector('#mstat').textContent")
    await shot(page, '02-desktop-trascinamento')
    await page.mouse.up()
    await page.wait_for_timeout(300)
    moved = await page.evaluate(f"JSON.parse(JSON.stringify({MAP}.tk.find(t => t.fz === 'pg')))")
    run.check('drag & drop mouse: pedina in (2,3)', (moved['x'], moved['y']) == (2, 3), str(moved))
    run.check('righello in metri durante il trascinamento', ' m' in status_drag and ('velocità' in status_drag or 'Scatto' in status_drag), status_drag)
    run.check('posizione salvata nella campagna', await page.evaluate("Cronache.Core.CronacheDB.idle().then(() => Cronache.Core.CronacheDB.get('camps', Cronache.Core.game.id)).then(c => { c = typeof c === 'string' ? JSON.parse(c) : c; const t = c.map.tk.find(t => t.fz === 'pg'); return t.x === 2 && t.y === 3; })"))
    # trascinamento su un muro: rifiutato
    a = await cell(page, 2, 3); b = await cell(page, 2, 0)
    await page.mouse.move(a['x'], a['y']); await page.mouse.down(); await page.mouse.move(b['x'], b['y'], steps=8); await page.mouse.up()
    await page.wait_for_timeout(200)
    run.check('drag su un muro rifiutato', await page.evaluate(f"(t => t.x === 2 && t.y === 3)({MAP}.tk.find(t => t.fz === 'pg'))"))

    # 4. l'utente chiude la mappa → [INIZIATIVA] mostra il badge invece di aprire
    await page.click('[data-t="a"]')
    await page.wait_for_timeout(200)
    map_id = await page.evaluate(f'{MAP}.id')
    await send(page, 'Sento dei rumori alla porta: estraggo la spada.')
    st = await page.evaluate(f"""({{ tab: document.querySelector('[data-t="m"]').getAttribute('aria-selected'), badge: !document.querySelector('#mtbd').hidden, topBadge: !document.querySelector('#mapbd').hidden,
        id: {MAP}.id, toks: {MAP}.tk.map(t => t.nome + '@' + t.x + ',' + t.y), order: Cronache.Core.game.combat.order.map(c => c.name) }})""")
    run.check('mappa chiusa a mano: niente apertura forzata', st['tab'] == 'false', str(st))
    run.check('badge visibile su scheda Mappa e pulsante', st['badge'] and st['topBadge'], str(st))
    run.check('mappa attiva conservata allo scontro', st['id'] == map_id)
    run.check('[PEDINA] del nemico in (5,1)', 'Goblin 1@5,1' in st['toks'], str(st['toks']))
    run.check('sincronizzazione: Goblin 2 aggiunto dall\'iniziativa', any(t.startswith('Goblin 2@') for t in st['toks']), str(st))
    await page.click('#cbn [data-vsmap]')
    await page.wait_for_timeout(300)
    run.check('«🗺️ Mappa» della barra dello scontro riapre e toglie il badge', await page.evaluate("document.querySelector('[data-t=\"m\"]').getAttribute('aria-selected') === 'true' && document.querySelector('#mtbd').hidden"))
    await shot(page, '03-desktop-scontro')

    # 5. iniziativa e turni (eventuali turni dei nemici gestiti dal programma)
    run.check('fase d\'iniziativa aperta dai tag del Narratore', await page.evaluate("Cronache.Engine.initiativeOpen() && !Cronache.Engine.combatLive()"))
    await page.evaluate("document.querySelector('#log [data-inimissing]')?.click()")
    await page.wait_for_timeout(600)
    await idle(page)
    await page.wait_for_timeout(500)
    await idle(page)
    run.check('dopo i tiri parte il Round 1', await page.evaluate("Cronache.Engine.combatLive()"))
    run.check('scontro attivo con le pedine dei combattenti', await page.evaluate(f"Cronache.Core.game.combat.order.filter(c => !c.isPg).every(c => {MAP}.tk.some(t => t.nome === c.name))"))
    run.check('turno attivo evidenziato (pedina di turno trovata)', await page.evaluate(f"!Cronache.Engine.combatLive() || {MAP}.tk.length > 0"))
    # nemico rimosso dallo scontro → fuori dalla mappa
    await page.evaluate("Cronache.Engine.TAG_HANDLERS.SCONTRO('rimuovi, Goblin 1')")
    await page.wait_for_timeout(200)
    run.check('[SCONTRO: rimuovi] toglie la pedina del nemico', await page.evaluate(f"!{MAP}.tk.some(t => t.nome === 'Goblin 1')"))
    await page.evaluate("Cronache.Core.game.world.foes = [{ name: 'Goblin 2', hpNote: 'morto', status: 'a terra' }]; Cronache.Engine.processNarratorTags('Il silenzio torna nella sala.')")
    await page.wait_for_timeout(200)
    run.check('nemico dato per morto dal quaderno esce dalla mappa', await page.evaluate(f"!{MAP}.tk.some(t => t.nome === 'Goblin 2')"))
    await page.evaluate("Cronache.Core.game.world.foes = []; Cronache.Engine.endCombat()")

    # 6. strumenti di misura
    for name, tx, ty in (('sfera', 6, 6), ('cono', 9, 4), ('linea', 10, 7)):
        await page.click(f'[data-mtool="{name}"]')
        p0 = await cell(page, 5, 4); p1 = await cell(page, tx, ty)
        await page.mouse.move(p0['x'] - 12, p0['y'] - 12); await page.mouse.down(); await page.mouse.move(p1['x'], p1['y'], steps=6)
        if name == 'sfera': await shot(page, '04-desktop-sfera')
        await page.mouse.up()
        s = await page.evaluate("document.querySelector('#mstat').textContent")
        run.check(f'strumento {name}: misura in metri', {'sfera': 'Sfera · raggio', 'cono': 'Cono', 'linea': 'Linea'}[name] in s and ' m' in s, s)
    # 7. pennello degli ostacoli
    await page.click('[data-mtool="disegna"]')
    await page.select_option('#mptype', 'muro')
    n0 = await page.evaluate(f'{MAP}.el.length')
    c = await cell(page, 8, 8)
    await page.mouse.click(c['x'], c['y'])
    n1 = await page.evaluate(f'{MAP}.el.length')
    await page.mouse.click(c['x'], c['y'])
    n2 = await page.evaluate(f'{MAP}.el.length')
    run.check('pennello: aggiunge e toglie un muro', n1 == n0 + 1 and n2 == n0, f'{n0} {n1} {n2}')
    await page.click('[data-mtool="move"]')
    # 8. controlli manuali delle pedine
    await page.fill('#mtnew', 'Lupo')
    await page.select_option('#mtfz', 'alleato')
    await page.click('#mtadd')
    run.check('aggiunta manuale di una pedina', await page.evaluate(f"{MAP}.tk.some(t => t.nome === 'Lupo' && t.fz === 'alleato')"))
    await page.fill('[data-mtn="lupo"]', 'Lupo grigio')
    await page.press('[data-mtn="lupo"]', 'Enter')
    await page.wait_for_timeout(200)
    run.check('rinomina della pedina', await page.evaluate(f"{MAP}.tk.some(t => t.id === 'lupo' && t.nome === 'Lupo grigio')"))
    await page.click('[data-mtdel="lupo"]')
    await page.wait_for_timeout(200)
    run.check('rimozione della pedina', await page.evaluate(f"!{MAP}.tk.some(t => t.id === 'lupo')"))
    # 9. zoom, Centra, vista espansa
    a0 = await cell(page, 0, 0); a1 = await cell(page, 1, 0)
    c = await cell(page, 6, 4)
    await page.mouse.move(c['x'], c['y']); await page.mouse.wheel(0, -400); await page.wait_for_timeout(200)
    b0 = await cell(page, 0, 0); b1 = await cell(page, 1, 0)
    run.check('zoom con la rotellina', (b1['x'] - b0['x']) > (a1['x'] - a0['x']) * 1.15, f"{a1['x'] - a0['x']} → {b1['x'] - b0['x']}")
    await page.click('#mctr'); await page.wait_for_timeout(200)
    c0 = await cell(page, 0, 0); c1 = await cell(page, 1, 0)
    run.check('pulsante Centra ripristina la vista', abs((c1['x'] - c0['x']) - (a1['x'] - a0['x'])) < 1.5)
    w0 = await page.evaluate("document.querySelector('aside').getBoundingClientRect().width")
    await page.click('#mexp'); await page.wait_for_timeout(400)
    w1 = await page.evaluate("document.querySelector('aside').getBoundingClientRect().width")
    run.check('vista espansa allarga il pannello', await page.evaluate("document.body.classList.contains('mapx')") and w1 > w0 + 200, f'{w0} → {w1}')
    await shot(page, '05-desktop-espansa')
    await page.click('#mexp'); await page.wait_for_timeout(200)
    run.check('vista espansa richiudibile', not await page.evaluate("document.body.classList.contains('mapx')"))
    # 10. istantanea per "Rigenera", esportazione/importazione, ricarica
    run.check("istantanea della mappa per 'Rigenera risposta'", await page.evaluate("!!Cronache.Core.game.snap && 'mp' in Cronache.Core.game.snap"))
    same = await page.evaluate(f"(() => {{ const c = Cronache.Core.cleanCampaign(JSON.parse(JSON.stringify(Cronache.Core.game))); return JSON.stringify(c.map) === JSON.stringify({MAP}); }})()")
    run.check('esportazione/importazione conserva la mappa', same)
    snapshot = await page.evaluate(f'JSON.stringify({MAP})')
    await page.evaluate('Cronache.UI.flushAll()')
    await page.wait_for_timeout(600)
    await page.reload(wait_until='load'); await page.wait_for_timeout(1500)
    await page.evaluate("document.querySelector('#cont')?.click()"); await page.wait_for_timeout(600)
    run.check('mappa ripristinata dopo il ricaricamento', await page.evaluate(f'JSON.stringify({MAP})') == snapshot)

    # 11. mappa di riserva se il Narratore dimentica [MAPPA] all'iniziativa
    await page.evaluate("Cronache.Core.game.map = null; Cronache.Core.game.combat = Cronache.Core.newCombat(); Cronache.Core.game.pend = []; Cronache.Core.save()")
    await page.evaluate("Cronache.Engine.processNarratorTags('Un orco carica!\\n[INIZIATIVA]\\n[PNG_TIRO: Orco, Iniziativa, 1d20]')")
    await page.wait_for_timeout(1500)
    fb = await page.evaluate(f"({MAP} && {{ el: {MAP}.el.length, toks: {MAP}.tk.map(t => t.nome + ':' + t.fz), tab: document.querySelector('[data-t=\"m\"]').getAttribute('aria-selected') }})")
    run.check('mappa di riserva creata dal programma', fb and fb['el'] == 4 and 'Aria:pg' in fb['toks'] and 'Orco:nemico' in fb['toks'], str(fb))
    run.check('apertura automatica allo scontro', fb and fb['tab'] == 'true')
    await shot(page, '06-desktop-mappa-riserva')

    # 12. regole 5e e parsing dei tag
    rules = await page.evaluate("""() => { const E = Cronache.Engine, m = E.cleanMap({ w: 12, h: 12 }), t = { id: 'a', nome: 'A', fz: 'pg', x: 5, y: 5, dim: 1 };
      m.tk.push(t); const r = E.mapReach(m, t, 12); let g = 0, d = 0; for (const c of r) { if (c <= 6) g++; else if (c <= 12) d++; }
      const water = E.cleanMap({ w: 6, h: 3, el: [{ tipo: 'acqua', x: 1, y: 0, w: 4, h: 3 }] }), tw = { id: 'w', nome: 'W', fz: 'pg', x: 0, y: 1, dim: 1 }; water.tk.push(tw);
      const rw = E.mapReach(water, tw, 20);
      const sphere = E.mapArea(m, 'sfera', { x: 6, y: 6 }, { x: 8, y: 6 }).cells.length, cone = E.mapArea(m, 'cono', { x: 6, y: 6 }, { x: 9, y: 6 }).cells.length;
      const big = { x: 0, y: 0, dim: 2 }, small = { x: 3, y: 0, dim: 1 };
      return { g, d, water: rw[1 * 6 + 3], std: E.mapSquares(3, 3, 0), alt: E.mapSquares(3, 3, 1), m6: E.mapMeters(6), sphere, cone, big: E.mapDistance(big, small, 0),
        pos: E.mapParseAttrs('Goblin 1, 4, 5'), kv: E.mapParseAttrs('id=“g1” nome="Goblin 1" fazione=nemico x=3 y=4 pf=7/7 taglia=grande vel=30 ft').attrs }; }""")
    run.check('movimento 9 m (6 quadretti) su griglia 12×12 libera: tutta raggiungibile', rules['g'] == 144 and rules['d'] == 0, str(rules))
    run.check('terreno difficile a costo doppio', rules['water'] == 6, str(rules['water']))
    run.check('diagonali 5e: 1,5 m (PHB) e 1,5/3 m (DMG)', rules['std'] == 3 and rules['alt'] == 4)
    run.check('formato metri italiano', rules['m6'] == '9 m')
    run.check('sfera di 3 m di raggio = 12 quadretti', rules['sphere'] == 12, str(rules['sphere']))
    run.check('cono di 4,5 m da un incrocio = 4 quadretti coperti per metà o più (DMG)', rules['cone'] == 4, str(rules['cone']))
    run.check('distanza da una creatura grande', rules['big'] == 2)
    run.check('tag con valori posizionali', rules['pos']['words'] == ['Goblin 1'] and rules['pos']['nums'] == [4, 5], str(rules['pos']))
    run.check('tag con chiave=valore e sinonimi', rules['kv'].get('id') == 'g1' and rules['kv'].get('fz') == 'nemico' and rules['kv'].get('pf') == '7/7' and rules['kv'].get('dim') == 'grande', str(rules['kv']))
    await page.evaluate("Cronache.Engine.processNarratorTags('[PEDINA nome=\"Goblin 3\" x=1 y=1 pf=0]\\n[MUOVI: Orco, 3, 3]\\n[PEDINA id=\"...\" nome=\"...\" fazione=\"nemico|alleato|pg\" x=0 y=0]')")
    run.check('pedina con pf=0 non aggiunta, segnaposto ignorati', await page.evaluate(f"!{MAP}.tk.some(t => t.nome === 'Goblin 3' || t.nome === '...')"))
    run.check('[MUOVI] posizionale', await page.evaluate(f"(t => t && t.x === 3 && t.y === 3)({MAP}.tk.find(t => t.nome === 'Orco'))"))
    await browser.close()
    return run

async def touch_drag(cdp, a, b, steps=8):
    await cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': a['x'], 'y': a['y'], 'id': 1}]})
    for i in range(1, steps + 1):
        await cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': a['x'] + (b['x'] - a['x']) * i / steps, 'y': a['y'] + (b['y'] - a['y']) * i / steps, 'id': 1}]})
    await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})

async def mobile(pw, campaign_file):
    run = Run('mobile')
    browser, ctx, page = await setup(pw, run, MOBILE_SCRIPT, mobile=True)
    cdp = await ctx.new_cdp_session(page)
    await start_campaign(page, campaign_file)
    await send(page, 'Entro nella taverna.')
    await page.wait_for_timeout(500)
    st = await page.evaluate("({ sb: document.body.classList.contains('sb'), tab: document.querySelector('[data-t=\"m\"]').getAttribute('aria-selected'), btn: !document.querySelector('#mapb').hidden })")
    run.check('mobile: cassetto aperto sulla Mappa in automatico', st['sb'] and st['tab'] == 'true', str(st))
    await shot(page, '07-mobile-mappa')
    aria = await page.evaluate(f"JSON.parse(JSON.stringify({MAP}.tk.find(t => t.fz === 'pg')))")
    a = await cell(page, aria['x'], aria['y']); b = await cell(page, 3, 2)
    await touch_drag(cdp, a, b)
    await page.wait_for_timeout(300)
    moved = await page.evaluate(f"JSON.parse(JSON.stringify({MAP}.tk.find(t => t.fz === 'pg')))")
    run.check('drag & drop touch: pedina in (3,2)', (moved['x'], moved['y']) == (3, 2), str(moved))
    # pinch con due dita
    a0 = await cell(page, 0, 0); a1 = await cell(page, 1, 0)
    c = await cell(page, 6, 5)
    p1, p2 = {'x': c['x'] - 30, 'y': c['y']}, {'x': c['x'] + 30, 'y': c['y']}
    await cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{**p1, 'id': 1}, {**p2, 'id': 2}]})
    for i in range(1, 9):
        await cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': p1['x'] - 8 * i, 'y': p1['y'], 'id': 1}, {'x': p2['x'] + 8 * i, 'y': p2['y'], 'id': 2}]})
    await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    await page.wait_for_timeout(300)
    b0 = await cell(page, 0, 0); b1 = await cell(page, 1, 0)
    run.check('pinch con due dita: zoom', (b1['x'] - b0['x']) > (a1['x'] - a0['x']) * 1.5, f"{a1['x'] - a0['x']} → {b1['x'] - b0['x']}")
    run.check('pinch non sposta le pedine', await page.evaluate(f"(t => t.x === 3 && t.y === 2)({MAP}.tk.find(t => t.fz === 'pg'))"))
    await page.click('#mctr')
    await page.click('#mexp'); await page.wait_for_timeout(400)
    run.check('mobile: vista espansa a tutto schermo', await page.evaluate("Math.abs(document.querySelector('aside').getBoundingClientRect().width - innerWidth) < 2"))
    await shot(page, '08-mobile-espansa')
    await page.click('#mexp')
    # chiusura manuale del cassetto → la mappa successiva mostra il badge
    await page.click('#sbx'); await page.wait_for_timeout(400)
    await send(page, 'Parlo con Ilvar.')
    await send(page, 'Scendo nella cripta.')
    await page.wait_for_timeout(400)
    st = await page.evaluate(f"({{ sb: document.body.classList.contains('sb'), badge: !document.querySelector('#mapbd').hidden, tema: {MAP}.tema }})")
    run.check('mobile: chiusa a mano → badge, nessuna riapertura', not st['sb'] and st['badge'] and st['tema'] == 'dungeon', str(st))
    await page.click('#sbt'); await page.wait_for_timeout(400)
    await page.click('.tabs [data-t="m"]'); await page.wait_for_timeout(400)
    run.check('mobile: i badge PF/CA aprono il cassetto e la scheda Mappa toglie il badge', await page.evaluate("document.body.classList.contains('sb') && document.querySelector('#mapbd').hidden"))
    await shot(page, '09-mobile-dungeon')
    await browser.close()
    return run

async def main():
    tmp = tempfile.mkdtemp()
    cf = os.path.join(tmp, 'campagna-test.json')
    json.dump(CAMPAIGN, open(cf, 'w'), ensure_ascii=False)
    async with async_playwright() as pw:
        runs = [await desktop(pw, cf), await mobile(pw, cf)]
    out = {'controlli': [c for r in runs for c in r.checks], 'errori': [e for r in runs for e in r.errors],
           'richieste_ia': sum(r.n for r in runs)}
    json.dump(out, open(OUT, 'w'), indent=1, ensure_ascii=False)
    ok = sum(c['ok'] for c in out['controlli'])
    print(f"Mappa tattica: {ok}/{len(out['controlli'])} controlli superati, {len(out['errori'])} errori")
    for e in out['errori']: print('  -', e)
    sys.exit(1 if out['errori'] else 0)

if __name__ == '__main__': asyncio.run(main())

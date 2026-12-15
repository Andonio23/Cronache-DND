#!/usr/bin/env python3
"""Simulazione headless della Fase 2 via file:// (Chromium, nessuna rete reale, casualità fissata).
Verifica: selettore della regia (creazione campagna e Impostazioni, 4 modalità); human_master senza chiavi API
(nessuna chiamata all'IA, il Master pubblica la narrazione con i tag, Rigenera/Opzioni nascosti); Schermo del
Master (dadi nascosti fuori dal registro, tracker d'iniziativa con PF modificabili sincronizzati con la mappa,
note segrete); Editor Mappa rapido (6 elementi, gomma, pedine con PF e taglia); Nebbia di guerra (copri tutto,
pennello rivela/nascondi 3×3, pedine coperte); Vista Master / Vista Giocatori con PIN (nebbia nera, strumenti e
segreti nascosti, PIN errato rifiutato, persistenza dopo il ricaricamento); hybrid_copilot (Suggeritore privato,
invio alla mappa con 1 clic, testo nella narrazione senza tag, nessuna risposta del Narratore); hybrid_director
(Gobbo: sezioni, tiri dietro le quinte risolti, pubblicazione della sola parte da leggere) e ritorno ad ai_full
dalle Impostazioni. Nessun errore in console.
uso: python -I runtime_fase2.py <index_progetto.html> <out.json> [cartella_screenshot]
"""
import json, os, sys, asyncio, tempfile
if os.path.isdir('/opt/pw-browsers'): os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH', '/opt/pw-browsers')
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from runtime_play import CAMPAIGN
from runtime_fase1 import Run, setup, idle, send, start_campaign, shot

PROJ, OUT = sys.argv[1], sys.argv[2]
MAP = 'Cronache.Core.game.map'
MASTER = 'Cronache.Core.game.master'
NO_KEYS = r"""(() => { try {
  localStorage.setItem('cr_cfg', JSON.stringify([{ name: 'Groq', key: '', on: false }, { name: 'Google Gemini', key: '', on: false },
    { name: 'OpenRouter', key: '', on: false }, { name: 'Mistral', key: '', on: false }]));
} catch (e) {} })();"""

MASTER_SCENE = ('La nebbia si dirada sul ponte di pietra: due figure incappucciate vi sbarrano la strada.\n'
                '[MAPPA tema="dungeon" w=12 h=10 nome="Ponte di Valdorn"]\n'
                '[ELEMENTO tipo="muro" x=0 y=0 w=12 h=1]\n'
                '[PEDINA nome="Bandito" fz="nemico" pf=11/11 x=8 y=6]')
COPILOT_REPLY = ('**Incontro: goblin al ponte**\nDue goblin arcieri si nascondono dietro i carri ribaltati. CA 13, PF 7, arco corto +4 (1d6+2).\n'
                 '[PEDINA nome="Goblin arciere" fz="nemico" pf=7/7 x=6 y=2]\n'
                 '[ELEMENTO tipo="copertura" x=3 y=4]')
GOBBO_REPLY = ('### DA LEGGERE\nUn fruscio tra i cespugli: qualcosa vi osserva dal limitare del bosco.\n'
               '### DIETRO LE QUINTE\n[DADO formula="1d20+3" per="Furtività del goblin"]\nSe supera 14 il goblin resta nascosto.\n'
               '### BATTUTE DEI PNG\nGoblin: «Carne fresca!»\n'
               '### CONSIGLI AL MASTER\nRicorda la Percezione passiva di Aria.')
NARRATOR_BACK = 'Il Narratore riprende la parola: il vento porta l\'odore del fiume.'

async def ev(page, js):
    return await page.evaluate(js)

async def visible(page, sel):
    return await ev(page, f"(e => !!e && getComputedStyle(e).display !== 'none' && !e.closest('[hidden]'))(document.querySelector({json.dumps(sel)}))")

async def click_cell(page, x, y):
    c = await ev(page, f'Cronache.UI.mapCellCenter({x}, {y})')
    await page.mouse.click(c['x'], c['y'])
    await page.wait_for_timeout(150)

async def open_tab(page, t):
    await page.click(f'[data-t="{t}"]')
    await page.wait_for_timeout(250)

async def pixel(page, x, y):
    """colore del canvas al centro del quadretto (x,y)"""
    return await ev(page, f"""(() => {{ const c = document.querySelector('#mcv'), r = c.getBoundingClientRect(), p = Cronache.UI.mapCellCenter({x}, {y}),
        k = c.width / r.width, d = c.getContext('2d').getImageData(Math.round((p.x - r.left) * k), Math.round((p.y - r.top) * k) + 3, 1, 1).data; return [d[0], d[1], d[2]]; }})()""")

# ======================= 1. Master umano (senza chiavi API) =======================
async def human_run(pw, campaign_file, run):
    browser, ctx, page = await setup(pw, run, [], NO_KEYS)
    sel = await ev(page, "[...document.querySelectorAll('#regia option')].map(o => o.value)")
    run.check('selettore della regia nella creazione: 4 modalità', sel == ['ai_full', 'human_master', 'hybrid_copilot', 'hybrid_director'], sel)
    sel2 = await ev(page, "[...document.querySelectorAll('#setregia option')].map(o => o.value)")
    run.check('selettore della regia nelle Impostazioni: 4 modalità', sel2 == sel, sel2)
    # i personaggi arrivano nel roster con l'importazione; poi si crea una campagna nuova dalla finestra
    await page.set_input_files('#imp', campaign_file)
    await page.wait_for_timeout(800)
    await ev(page, "document.querySelectorAll('dialog[open]').forEach(d => d.close()); Cronache.UI.openNewCampaign()")
    await page.wait_for_timeout(300)
    run.check('finestra Nuova campagna aperta anche senza chiavi API', await ev(page, "document.querySelector('#dlg').open"))
    await page.click('#picks [data-pick]')
    await page.select_option('#regia', 'human_master')
    desc = await ev(page, "document.querySelector('#regiad').textContent")
    run.check('descrizione della regia scelta', 'Master in carne e ossa' in desc, desc)
    await page.click('#mk')
    await page.wait_for_timeout(800)
    st = await ev(page, f"({{ v: document.body.dataset.v, rg: document.body.dataset.rg, regia: Cronache.Core.game.regia, wait: {MASTER}.wait, log: document.querySelector('#log').innerText }})")
    run.check('campagna «Master umano» creata senza chiavi e senza chiamate all\'IA', st['v'] == 'play' and st['regia'] == 'human_master' and run.n == 0, st)
    run.check('body con data-rg="human_master" e messaggio di sistema', st['rg'] == 'human_master' and 'Master umano' in st['log'], st)
    run.check('scheda Master aperta e avviso «i giocatori attendono»', await visible(page, '#gpan') and await visible(page, '#gwait'))
    run.check('pulsante Vista Master visibile, Rigenera e 3 opzioni nascosti',
              await visible(page, '#mvb') and not await visible(page, '#rg') and not await visible(page, '#opt'))
    await shot(page, 'f2-01-schermo-master')

    # azione dei giocatori → nessuna IA, si attende il Master
    await send(page, 'Mi avvicino al ponte con cautela.')
    run.check('azione dei giocatori: nessuna risposta dell\'IA, «In attesa del Master…»',
              run.n == 0 and 'In attesa del Master' in await ev(page, "document.querySelector('#st').textContent") and await ev(page, f'{MASTER}.wait'))
    # narrazione del Master con tag
    await page.fill('#gnar', MASTER_SCENE)
    await page.click('#gpub')
    await page.wait_for_timeout(600)
    await idle(page)
    st = await ev(page, f"""({{ log: document.querySelector('#log').innerText, mm: Cronache.Core.game.log.some(e => e.r === 'dm' && e.mm),
        map: {MAP} && {{ w: {MAP}.w, h: {MAP}.h, tk: {MAP}.tk.map(t => t.nome + ':' + t.pf + '/' + t.pfmax) }}, wait: {MASTER}.wait, draft: {MASTER}.draft }})""")
    run.check('il Master pubblica come Narratore (voce dm marcata mm)', st['mm'] and 'due figure incappucciate' in st['log'] and '[MAPPA' not in st['log'], st['log'][-300:])
    run.check('tag del Master applicati: mappa 12×10 e pedina Bandito 11/11', st['map'] and st['map']['w'] == 12 and 'Bandito:11/11' in st['map']['tk'], st['map'])
    run.check('attesa terminata e bozza svuotata', not st['wait'] and st['draft'] == '', st)

    # dadi nascosti
    await open_tab(page, 'g')
    log_before = await ev(page, "Cronache.Core.game.log.length")
    await page.click('#gpan [data-ghd="20"]')
    await page.fill('#ghf', '2d6+3')
    await page.fill('#ghlab', 'Furtività del bandito')
    await page.click('#ghgo')
    await page.wait_for_timeout(200)
    rolls = await ev(page, f'JSON.parse(JSON.stringify({MASTER}.rolls))')
    run.check('tiro nascosto d20 e formula 2d6+3 con motivo', len(rolls) == 2 and 5 <= rolls[0]['t'] <= 15 and rolls[0]['l'] == 'Furtività del bandito' and 1 <= rolls[1]['t'] <= 20, rolls)
    run.check('i tiri nascosti non entrano nel registro della partita', await ev(page, "Cronache.Core.game.log.length") == log_before and 'Furtività del bandito' in await ev(page, "document.querySelector('#ghl').innerText"))
    await page.fill('#ghf', 'xyz')
    await page.click('#ghgo')
    run.check('formula non valida segnalata', 'Formula non valida' in await ev(page, "document.querySelector('#ghl').innerText"))

    # tracker d'iniziativa
    await page.click('#giimp')
    await page.fill('#gin', 'Capo dei banditi')
    await page.fill('#ginmod', '2')
    await page.fill('#ginpf', '20')
    await page.click('#giadd')
    await page.click('#giroll')
    await page.wait_for_timeout(200)
    pend = await ev(page, f'JSON.parse(JSON.stringify({MASTER}.init))')
    run.check('«Avvia scontro»: tirano i nemici, i personaggi restano in attesa',
              all((e['ini'] is None) == (e['pg'] >= 0) for e in pend['list']) and await ev(page, 'Cronache.Engine.initiativeOpen()'), pend)
    await page.click('#gini [data-inimissing]')
    for _ in range(40):
        await page.wait_for_timeout(250)
        if await ev(page, 'Cronache.Engine.combatLive()'): break
    init = await ev(page, f'JSON.parse(JSON.stringify({MASTER}.init))')
    names = [e['nome'] for e in init['list']]
    inis = [e['ini'] for e in init['list']]
    run.check('iniziativa: pedine, personaggio e combattente manuale', 'Bandito' in names and 'Aria' in names and 'Capo dei banditi' in names, names)
    run.check('iniziativa tirata e ordinata', all(i is not None for i in inis) and inis == sorted(inis, reverse=True), inis)
    await page.click('#ginext')
    run.check('turno successivo', await ev(page, f'{MASTER}.init.turn') == 1)
    bid = next(e['id'] for e in init['list'] if e['nome'] == 'Bandito')
    await page.fill(f'#gini [data-gipf="{bid}"]', '-4')
    await page.press(f'#gini [data-gipf="{bid}"]', 'Enter')
    await page.wait_for_timeout(200)
    run.check('PF del mostro modificati dal tracker (-4) e sincronizzati con la mappa', await ev(page, f"{MAP}.tk.find(t => t.nome === 'Bandito').pf") == 7)
    cid = next(e['id'] for e in init['list'] if e['nome'] == 'Capo dei banditi')
    await page.fill(f'#gini [data-gipf="{cid}"]', '0')
    await page.press(f'#gini [data-gipf="{cid}"]', 'Enter')
    await page.wait_for_timeout(200)
    run.check('combattente a 0 PF segnato come abbattuto', await ev(page, f"!!document.querySelector('#gini [data-gipf=\"{cid}\"]').closest('.gir.down')"))
    # note segrete
    await page.fill('#gnotes', 'Il capo dei banditi è il fratello del borgomastro.')
    await page.wait_for_timeout(200)
    run.check('note segrete della sessione salvate', 'fratello del borgomastro' in await ev(page, f'{MASTER}.notes'))
    await shot(page, 'f2-02-iniziativa-dadi')

    # Editor mappa rapido
    await open_tab(page, 'm')
    types = await ev(page, "[...document.querySelectorAll('#mptype option')].map(o => o.value)")
    run.check('editor: muri, porte, coperture, acqua, fuoco e altari', all(t in types for t in ('muro', 'porta', 'copertura', 'acqua', 'fuoco', 'altare')), types)
    await page.click('[data-mtool="disegna"]')
    for t, x in (('porta', 2), ('acqua', 3), ('fuoco', 4), ('altare', 5)):
        await page.select_option('#mptype', t)
        await click_cell(page, x, 3)
    el = await ev(page, f"{MAP}.el.map(e => e.tipo + '@' + e.x + ',' + e.y)")
    run.check('pennello: porta, acqua, fuoco e altare disegnati', all(f'{t}@{x},3' in el for t, x in (('porta', 2), ('acqua', 3), ('fuoco', 4), ('altare', 5))), el)
    await page.select_option('#mpmode', 'erase')
    await page.select_option('#mptype', 'muro')
    await click_cell(page, 4, 0)
    await click_cell(page, 5, 3)
    el2 = await ev(page, f"{MAP}.el.map(e => e.tipo + '@' + e.x + ',' + e.y + ':' + e.w)")
    has_wall_at_4 = await ev(page, f"{MAP}.el.some(e => e.tipo === 'muro' && 4 >= e.x && 4 < e.x + e.w && e.y === 0)")
    run.check('gomma: cancella il muro sotto il pennello e anche un elemento di altro tipo', not has_wall_at_4 and not any(e.startswith('altare@5,3') for e in el2), el2)
    await page.select_option('#mpmode', 'auto')
    # pedina con PF e taglia
    await page.click('[data-mtool="pedina"]')
    await page.fill('#mtnew', 'Orco')
    await page.fill('#mtpf', '15')
    await page.select_option('#mtdim', '2')
    await click_cell(page, 1, 6)
    orc = await ev(page, f"JSON.parse(JSON.stringify({MAP}.tk.find(t => t.nome === 'Orco') || null))")
    run.check('strumento Pedina: Orco Grande con 15 PF nel quadretto toccato', orc and orc['pf'] == 15 and orc['pfmax'] == 15 and orc['dim'] == 2 and (orc['x'], orc['y']) == (1, 6), orc)
    await page.fill(f'#mtoks [data-mtpf="{orc["id"]}"]', '9/15')
    await page.press(f'#mtoks [data-mtpf="{orc["id"]}"]', 'Enter')
    await page.wait_for_timeout(150)
    run.check('PF della pedina modificabili dall\'elenco (9/15)', await ev(page, f"{MAP}.tk.find(t => t.nome === 'Orco').pf") == 9)

    # Nebbia di guerra
    await page.click('[data-mtool="nebbia"]')
    run.check('pannello della nebbia visibile', await visible(page, '#mfogp'))
    await page.click('#mfogall')
    total = await ev(page, f'{MAP}.w * {MAP}.h')
    run.check('«Copri tutto»: nebbia su tutta la mappa', await ev(page, f'Cronache.Engine.mapFogCount({MAP})') == total)
    await page.select_option('#mfogr', '3')
    await click_cell(page, 2, 2)
    run.check('pennello «Rivela» 3×3: 9 quadretti scoperti', await ev(page, f'Cronache.Engine.mapFogCount({MAP})') == total - 9)
    await page.select_option('#mfogm', 'hide')
    await page.select_option('#mfogr', '1')
    await click_cell(page, 2, 2)
    run.check('pennello «Nascondi»: un quadretto ricoperto', await ev(page, f'Cronache.Engine.mapFogCount({MAP})') == total - 8)
    # Aria nell'area rivelata (1,1): resta visibile ai giocatori
    await ev(page, f"(t => {{ t.x = 1; t.y = 1; Cronache.Engine.mapTouch({MAP}); Cronache.UI.renderMap(); }})({MAP}.tk.find(t => t.fz === 'pg'))")
    run.check('pedina sotto la nebbia nascosta (Bandito), pedina in area rivelata visibile',
              await ev(page, f"Cronache.Engine.mapTokenHidden({MAP}, {MAP}.tk.find(t => t.nome === 'Bandito'))") and
              not await ev(page, f"Cronache.Engine.mapTokenHidden({MAP}, {{ x: 1, y: 1, dim: 1 }})"))
    run.check('il Master vede ancora tutte le pedine, con l\'indicatore di nebbia', 'Bandito' in await ev(page, "[...document.querySelectorAll('#mtoks [data-mtn]')].map(i => i.value).join(',')") and '🌫' in await ev(page, "document.querySelector('#mtoks').innerText"))
    fog_master = await pixel(page, 9, 8)
    await shot(page, 'f2-03-nebbia-master')

    # PIN e Vista Giocatori
    await open_tab(page, 'g')
    await page.fill('#gpin', '12')
    await page.click('#gpinset')
    run.check('PIN troppo corto rifiutato', await ev(page, f'{MASTER}.pin') == '')
    await page.fill('#gpin', '2468')
    await page.click('#gpinset')
    pin = await ev(page, f'{MASTER}.pin')
    run.check('PIN impostato e salvato come impronta (non in chiaro)', pin and pin != '2468', pin)
    await page.click('#cmenu')
    await page.wait_for_timeout(350)
    await page.click('#mvb')
    await page.wait_for_timeout(300)
    run.check('Vista Giocatori: body data-mv="players"', await ev(page, 'document.body.dataset.mv') == 'players')
    run.check('Vista Giocatori: scheda e pannello Master nascosti', not await visible(page, '[data-t="g"]') and not await visible(page, '#gpan'))
    await open_tab(page, 'm')
    run.check('Vista Giocatori: strumenti Ostacoli, Pedina e Nebbia nascosti',
              not any([await visible(page, f'[data-mtool="{t}"]') for t in ('disegna', 'pedina', 'nebbia')]) and await visible(page, '[data-mtool="move"]'))
    listed = await ev(page, "[...document.querySelectorAll('#mtoks [data-mtn]')].map(i => i.value)")
    run.check('Vista Giocatori: pedine sotto la nebbia escluse dall\'elenco, PF dei mostri nascosti',
              'Bandito' not in listed and 'Aria' in listed and not await ev(page, "!!document.querySelector('#mtoks [data-mtpf]')"), listed or 'elenco vuoto')
    fog_players = await pixel(page, 9, 8)
    run.check('Vista Giocatori: nebbia nera e opaca (più scura che nella Vista Master)', sum(fog_players) < 60 and sum(fog_players) < sum(fog_master), [fog_players, fog_master])
    await open_tab(page, 'q')
    run.check('Vista Giocatori: trama del Master nascosta nel Quaderno', not await ev(page, "(d => !!d && getComputedStyle(d).display !== 'none')(document.querySelector('#qpan details.solo-master'))"))
    await shot(page, 'f2-04-vista-giocatori')
    # ritorno con PIN
    await page.click('#cmenu')
    await page.wait_for_timeout(350)
    await page.click('#mvb')
    await page.wait_for_timeout(200)
    run.check('ritorno alla Vista Master: chiede il PIN', await ev(page, "document.querySelector('#mpind').open"))
    await page.fill('#mpinin', '1111')
    await page.click('#mpinok')
    run.check('PIN errato rifiutato', await ev(page, 'document.body.dataset.mv') == 'players' and 'errato' in await ev(page, "document.querySelector('#mpinerr').textContent"))
    await page.fill('#mpinin', '2468')
    await page.press('#mpinin', 'Enter')
    await page.wait_for_timeout(200)
    run.check('PIN corretto: Vista Master ripristinata', await ev(page, 'document.body.dataset.mv') == 'master' and not await ev(page, "document.querySelector('#mpind').open"))

    # persistenza dopo il ricaricamento
    gid = await ev(page, 'Cronache.Core.game.id')
    await ev(page, 'Cronache.Core.save(); Cronache.Core.CronacheDB.idle()')
    await page.wait_for_timeout(600)
    await page.reload(wait_until='load')
    await page.wait_for_timeout(1200)
    await ev(page, "document.querySelector('#cont')?.click()")
    await page.wait_for_timeout(800)
    st = await ev(page, f"""({{ id: Cronache.Core.game.id, regia: Cronache.Core.game.regia, mv: document.body.dataset.mv, fog: Cronache.Engine.mapFogCount({MAP}),
        notes: {MASTER}.notes, rolls: {MASTER}.rolls.length, init: {MASTER}.init.list.length }})""")
    run.check('dopo il ricaricamento: regia, nebbia, note, tiri e iniziativa conservati', st['id'] == gid and st['regia'] == 'human_master' and st['fog'] == total - 8 and 'borgomastro' in st['notes'] and st['rolls'] == 2 and st['init'] >= 3, st)
    run.check('con un PIN la campagna si riapre nella Vista Giocatori', st['mv'] == 'players', st)
    run.check('nessuna chiamata all\'IA in tutta la sessione con Master umano', run.n == 0 and not run.requests, run.n)
    await browser.close()

# ======================= 2. Master + Suggeritore IA =======================
async def copilot_run(pw, campaign_file, run):
    browser, ctx, page = await setup(pw, run, [COPILOT_REPLY])
    await start_campaign(page, campaign_file)
    run.check('campagna importata con regia hybrid_copilot', await ev(page, 'document.body.dataset.rg') == 'hybrid_copilot')
    await open_tab(page, 'g')
    run.check('Suggeritore visibile, Gobbo nascosto', await visible(page, '#gssg') and not await visible(page, '#gsgob'))
    await page.click('#gpan [data-sgq="incontro"]')
    await page.wait_for_timeout(400)
    for _ in range(40):
        if not await ev(page, 'Cronache.UI.masterBusy'): break
        await page.wait_for_timeout(200)
    body = run.requests[-1] if run.requests else ''
    run.check('richiesta al Suggeritore con prompt privato, scheda del gruppo e note', 'Suggeritore privato' in body and 'PERSONAGGI DEL GRUPPO' in body, body[:200])
    run.check('risposta del Suggeritore solo nella chat privata, non nel registro',
              'goblin arcieri' in await ev(page, "document.querySelector('#sgl').innerText") and 'goblin arcieri' not in await ev(page, "document.querySelector('#log').innerText"))
    btn = await ev(page, "(b => b && b.textContent)(document.querySelector('#sgl [data-sgmap]'))")
    run.check('pulsante «➜ Mappa (2)» per i tag [PEDINA] e [ELEMENTO]', btn and '(2)' in btn, btn)
    await page.click('#sgl [data-sgmap]')
    await page.wait_for_timeout(500)
    st = await ev(page, f"({{ tk: {MAP}.tk.map(t => t.nome + ':' + t.pf + '@' + t.x + ',' + t.y), el: {MAP}.el.map(e => e.tipo + '@' + e.x + ',' + e.y) }})")
    run.check('1 clic: goblin arciere (7 PF) e copertura sulla mappa', 'Goblin arciere:7@6,2' in st['tk'] and 'copertura@3,4' in st['el'], st)
    await page.click('#sgl [data-sgnar]')
    draft = await ev(page, "document.querySelector('#gnar').value")
    run.check('«➜ Narrazione» copia il testo senza i tag della mappa', 'goblin arcieri' in draft and '[PEDINA' not in draft, draft)
    await page.click('#sgl [data-sgnote]')
    run.check('«➜ Note segrete» aggiunge il suggerimento alle note', 'goblin arcieri' in await ev(page, f'{MASTER}.notes'))
    await shot(page, 'f2-05-suggeritore')
    n = run.n
    await send(page, 'Mi nascondo dietro il carro.')
    run.check('azione dei giocatori: il Narratore IA resta in silenzio', run.n == n and await ev(page, f'{MASTER}.wait'))
    await page.click('#gpub')
    await page.wait_for_timeout(500)
    await idle(page)
    run.check('il Master pubblica la scena preparata', 'goblin arcieri' in await ev(page, "document.querySelector('#log').innerText") and not await ev(page, f'{MASTER}.wait'))
    await browser.close()

# ======================= 3. Master + Gobbo IA, poi ritorno al Narratore IA =======================
async def director_run(pw, campaign_file, run):
    browser, ctx, page = await setup(pw, run, [GOBBO_REPLY, NARRATOR_BACK])
    await start_campaign(page, campaign_file)
    run.check('campagna importata con regia hybrid_director', await ev(page, 'document.body.dataset.rg') == 'hybrid_director')
    log_len = await ev(page, 'Cronache.Core.game.log.length')
    await send(page, 'Entro nel bosco tenendo la torcia alta.')
    for _ in range(40):
        if not await ev(page, 'Cronache.UI.masterBusy'): break
        await page.wait_for_timeout(200)
    body = run.requests[-1] if run.requests else ''
    run.check('richiesta al Gobbo con le regole della Modalità Gobbo', 'MODALITÀ GOBBO' in body or 'MODALIT\\u00c0 GOBBO' in body, body[:200])
    card = await ev(page, f"JSON.parse(JSON.stringify({MASTER}.gobbo[0] || null))")
    run.check('scheda del Gobbo con tiro dietro le quinte risolto (1d20+3)', card and len(card['rolls']) == 1 and 4 <= card['rolls'][0]['t'] <= 23 and '[DADO' not in card['t'], card)
    await open_tab(page, 'g')
    heads = await ev(page, "[...document.querySelectorAll('#ggob .gcard:first-child h4')].map(h => h.textContent)")
    run.check('sezioni del Gobbo: da leggere, dietro le quinte, battute, consigli', heads == ['DA LEGGERE', 'DIETRO LE QUINTE', 'BATTUTE DEI PNG', 'CONSIGLI AL MASTER'], heads)
    log = await ev(page, "document.querySelector('#log').innerText")
    run.check('i giocatori non vedono il Gobbo (nessuna voce nel registro)', 'fruscio' not in log and await ev(page, "Cronache.Core.game.log.filter(e => e.r === 'dm').length") == await ev(page, f"Cronache.Core.game.log.slice(0, {log_len}).filter(e => e.r === 'dm').length"))
    await shot(page, 'f2-06-gobbo')
    await page.click('#ggob [data-gbpub="0"]')
    await page.wait_for_timeout(500)
    await idle(page)
    log = await ev(page, "document.querySelector('#log').innerText")
    run.check('«Leggi ai giocatori» pubblica solo la parte da leggere', 'fruscio tra i cespugli' in log and 'Carne fresca' not in log and 'Furtività del goblin' not in log, log[-300:])
    # ritorno al Narratore IA dalle Impostazioni
    await page.click('#cmenu')
    await page.wait_for_timeout(350)
    await page.click('#setb')
    await page.wait_for_timeout(300)
    await page.select_option('#setregia', 'ai_full')
    await page.wait_for_timeout(200)
    await ev(page, "document.querySelectorAll('dialog[open]').forEach(d => d.close())")
    run.check('Impostazioni: regia cambiata in Narratore IA', await ev(page, 'Cronache.Core.game.regia') == 'ai_full' and await ev(page, 'document.body.dataset.rg') == 'ai_full')
    run.check('Narratore IA: scheda Master, Vista Master e Nebbia nascoste; Rigenera visibile',
              not await visible(page, '[data-t="g"]') and not await visible(page, '#mvb') and await visible(page, '#rg'))
    await send(page, 'Proseguo lungo il sentiero.')
    run.check('il Narratore IA risponde di nuovo nel registro', 'odore del fiume' in await ev(page, "document.querySelector('#log').innerText"))
    await browser.close()

async def main():
    tmp = tempfile.mkdtemp()
    base = os.path.join(tmp, 'campagna-base.json')
    # personaggio completo: la finestra Nuova campagna accetta solo schede senza campi mancanti
    full = json.loads(json.dumps(CAMPAIGN))
    full['pl'][0].update({'ab': {'atletica': 1, 'percezione': 1, 'intimidire': 1}, 'pers': 'Diretta e leale.',
                          'ideali': 'Proteggere i deboli.', 'legami': 'La sua vecchia compagnia.', 'difetti': 'Testarda.',
                          'storia': 'Veterana delle guerre di confine, cerca un nuovo scopo.'})
    json.dump(full, open(base, 'w', encoding='utf-8'), ensure_ascii=False)
    files = {}
    for mode in ('hybrid_copilot', 'hybrid_director'):
        c = json.loads(json.dumps(CAMPAIGN))
        c['regia'] = mode
        c['map'] = {'w': 12, 'h': 10, 'tema': 'dungeon', 'nome': 'Ponte', 'el': [], 'tk': []}
        files[mode] = os.path.join(tmp, f'campagna-{mode}.json')
        json.dump(c, open(files[mode], 'w', encoding='utf-8'), ensure_ascii=False)
    async with async_playwright() as pw:
        runs = []
        for name, fn, f in (('master-umano', human_run, base), ('suggeritore', copilot_run, files['hybrid_copilot']), ('gobbo', director_run, files['hybrid_director'])):
            run = Run(name)
            try:
                await fn(pw, f, run)
            except Exception as e:
                run.errors.append(f'{name}: simulazione interrotta: {type(e).__name__}: {str(e).splitlines()[0][:300]}')
            runs.append(run)
    out = {'controlli': [c for r in runs for c in r.checks], 'errori': [e for r in runs for e in r.errors],
           'richieste_ia': sum(r.n for r in runs)}
    json.dump(out, open(OUT, 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    ok = sum(c['ok'] for c in out['controlli'])
    print(f"Fase 2: {ok}/{len(out['controlli'])} controlli superati, {len(out['errori'])} errori")
    if os.environ.get('AUDIT_VERBOSE'):
        for c in out['controlli']: print('  ', 'OK ' if c['ok'] else 'KO ', c['controllo'], c.get('dettaglio', ''))
    for e in out['errori']: print('  -', e)
    sys.exit(1 if out['errori'] else 0)

if __name__ == '__main__': asyncio.run(main())

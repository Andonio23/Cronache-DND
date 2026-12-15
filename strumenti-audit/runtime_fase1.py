#!/usr/bin/env python3
"""Simulazione headless della Fase 1 via file:// (Chromium, nessuna rete reale, casualità fissata).
Verifica: inventario (seme dalla scheda, tag [OGGETTO]/[MONETE] strutturati e in forma libera, resto delle
monete, spese rifiutate, annullamento con "Rigenera risposta"), consumabili (pozione di guarigione),
Equipaggia/Rimuovi con ricalcolo di CA e bonus di attacco/danno, peso e ingombro, Riposo breve (Dadi Vita) e
Riposo lungo, editor della scheda; Compendio (ricerca, filtri, Lancia/Usa, condizioni, incantesimi della
scheda); Memoria a lungo termine (compressione oltre 25 messaggi, riassunto strutturato nel Quaderno e nel
prompt, riassunto deterministico di riserva); AI Locale (preset, endpoint modificabile, CSP verso localhost,
elenco modelli, partita servita dal server locale); VoceBardo (Smart Buffering 280–400 caratteri e
previous_text di ElevenLabs). Nessun errore in console.
uso: python -I runtime_fase1.py <index_progetto.html> <out.json> [cartella_screenshot]
"""
import json, os, sys, asyncio, tempfile, struct, io, wave
if os.path.isdir('/opt/pw-browsers'): os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH', '/opt/pw-browsers')
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from runtime_test import INIT
from runtime_play import SEED, CAMPAIGN, sse

PROJ, OUT = sys.argv[1], sys.argv[2]
SHOTS = sys.argv[3] if len(sys.argv) > 3 else None
LOCAL = 'Cronache.Core.currentPg()'

N_LOOT = ('Il mercante sorride e ti consegna due fiale rosse e una borsa tintinnante.\n'
          '[OGGETTO azione="aggiungi" nome="Pozione di guarigione" tipo="consumabile" qty=2]\n'
          '[MONETE delta="+15mo"]\n[OGGETTO: Aria, +1 Corda di canapa]\n[MONETE: Aria, -3 ma]')
N_LOSE = ('La corda si spezza e precipita nel burrone. Il mercante chiede cinquecento monete per una mappa.\n'
          '[OGGETTO azione="rimuovi" nome="Corda di canapa"]\n[MONETE delta="-500mo"]')
N_REGEN = 'La corda regge, per ora. Il vento ulula tra le rocce.'
N_PLAIN = 'Il silenzio cala sulla piazza.'
LTM_JSON = json.dumps({'luoghi': [{'nome': 'Porto di Valdorn', 'nota': 'moli bruciati e contrabbandieri'}],
                       'scelte': [{'chi': 'Aria', 'scelta': 'risparmia il ladro Bren', 'conseguenza': 'Bren le deve un favore'}],
                       'npcs': [{'name': 'Bren il ladro', 'role': 'ladro di porto', 'attitude': 'amichevole', 'note': 'debitore di Aria'}],
                       'quests': [{'title': 'Recuperare la reliquia', 'status': 'attiva', 'note': 'nel faro'}]})
ARCH_JSON = json.dumps({'place': 'Rovine di Valdorn', 'time': 'Sera', 'quests': [], 'npcs': [], 'foes': [], 'chronicle': 'Riassunto di prova.'})
LONG_NARRATION = ('La porta si apre su una sala immensa. ' +
                  ' '.join(f'Le colonne di basalto numero {i} salgono verso una volta perduta nel buio, e ogni passo risuona come un tamburo lontano.' for i in range(1, 11)) +
                  ' Poi, il silenzio.')

def wav_bytes():
    buf = io.BytesIO()
    w = wave.open(buf, 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(8000)
    w.writeframes(struct.pack('<' + 'h' * 400, *([0] * 400))); w.close()
    return buf.getvalue()

class Run:
    def __init__(self, name):
        self.name, self.checks, self.errors, self.requests, self.n = name, [], [], [], 0
        self.el, self.local = [], []
    def check(self, label, ok, detail=''):
        self.checks.append({'controllo': label, 'ok': bool(ok), **({'dettaglio': str(detail)[:300]} if detail and not ok else {})})
        if not ok: self.errors.append(f'{self.name}: {label}' + (f' ({str(detail)[:300]})' if detail else ''))

def bg_reply(body):
    low = body[:6000].lower()
    if 'lungo termine' in low: return LTM_JSON
    if 'archivista' in low or '"response_format"' in body: return ARCH_JSON
    return None

async def setup(pw, run, script, init_js='', local=False):
    browser = await pw.chromium.launch(args=['--allow-file-access-from-files', '--autoplay-policy=no-user-gesture-required'])
    ctx = await browser.new_context(viewport={'width': 1366, 'height': 900}, reduced_motion='reduce')
    page = await ctx.new_page()
    page.on('console', lambda m: run.errors.append(f'{run.name}: console.error {m.text}') if m.type == 'error' and 'fonts.g' not in m.text else None)
    page.on('pageerror', lambda e: run.errors.append(f'{run.name}: {e.name}: {e.message}'))
    def chat(route, body):
        bg = bg_reply(body)
        if bg is None:
            run.requests.append(body)
            text = script[run.n] if run.n < len(script) else N_PLAIN
            run.n += 1
        else:
            text = bg
        return route.fulfill(status=200, headers={'content-type': 'text/event-stream', 'access-control-allow-origin': '*'}, body=sse(text))
    async def handle(route):
        req = route.request
        if req.method == 'OPTIONS':
            await route.fulfill(status=204, headers={'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        elif req.method == 'POST' and req.url.endswith('/chat/completions'):
            if '127.0.0.1:1234' in req.url or 'localhost:1234' in req.url: run.local.append(req.url)
            await chat(route, req.post_data or '')
        elif req.url.endswith('/models'):
            run.local.append(req.url)
            await route.fulfill(status=200, headers={'content-type': 'application/json', 'access-control-allow-origin': '*'},
                                body=json.dumps({'data': [{'id': 'qwen-test'}, {'id': 'llama-locale'}]}))
        else:
            await route.fulfill(status=200, headers={'content-type': 'application/json', 'access-control-allow-origin': '*'}, body='{"data":[]}')
    async def eleven(route):
        req = route.request
        if req.method == 'OPTIONS':
            await route.fulfill(status=204, headers={'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
            return
        try: run.el.append(json.loads(req.post_data or '{}'))
        except Exception: run.el.append({})
        await route.fulfill(status=200, headers={'content-type': 'audio/mpeg', 'access-control-allow-origin': '*'}, body=wav_bytes())
    await ctx.route('https://api.groq.com/**', handle)
    await ctx.route('http://127.0.0.1:1234/**', handle)
    await ctx.route('http://localhost:1234/**', handle)
    await ctx.route('https://api.elevenlabs.io/**', eleven)
    await ctx.add_init_script(SEED)
    if init_js: await ctx.add_init_script(init_js)
    await ctx.add_init_script(INIT)
    await page.goto('file://' + os.path.abspath(PROJ), wait_until='load')
    await page.wait_for_timeout(1200)
    return browser, ctx, page

async def idle(page):
    for _ in range(100):
        await page.wait_for_timeout(200)
        if await page.evaluate("!Cronache.UI.busy && !Cronache.Engine.rolling && !Cronache.AI.ltmBusy && !document.querySelector('#go').classList.contains('stop')"):
            await page.wait_for_timeout(300)
            if await page.evaluate("!Cronache.UI.busy && !Cronache.Engine.rolling && !Cronache.AI.ltmBusy"): return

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

async def shot(page, name):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        await page.screenshot(path=os.path.join(SHOTS, name + '.png'))

async def inv(page):
    return await page.evaluate(f"JSON.parse(JSON.stringify({LOCAL}.inv))")

def find(items, name):
    return next((i for i in items if i['nome'] == name), None)

async def item_button(page, name, attr):
    """clic sul pulsante data-<attr> della riga dell'oggetto nella scheda rapida"""
    ok = await page.evaluate(f"""(() => {{ const it = {LOCAL}.inv.find(i => i.nome === {json.dumps(name)}); if (!it) return false;
        const b = document.querySelector('#mini [data-{attr}="' + it.id + '"]'); if (!b) return false; b.click(); return true; }})()""")
    await page.wait_for_timeout(400)
    await idle(page)
    return ok

# ======================= 1. inventario, riposi, compendio =======================
async def inventory_run(pw, campaign_file, run):
    browser, ctx, page = await setup(pw, run, [N_LOOT, N_LOSE, N_REGEN])
    await start_campaign(page, campaign_file)
    items = await inv(page)
    run.check('inventario creato dalla scheda (arma e scudo equipaggiati, zaino)',
              (find(items, 'Spada lunga') or {}).get('eq') and (find(items, 'Scudo') or {}).get('eq') and find(items, 'Zaino'), items)
    run.check('CA iniziale 14 (10 + DES 2 + scudo 2)', await page.evaluate(f"Cronache.Engine.armorClass({LOCAL})") == 14)
    run.check('pulsanti Riposo breve e Riposo lungo nella scheda', await page.evaluate("!!document.querySelector('#mini [data-rest=\"short\"]') && !!document.querySelector('#mini [data-rest=\"long\"]')"))
    await shot(page, 'f1-01-scheda-inventario')

    # tag [OGGETTO] e [MONETE]
    await send(page, 'Parlo con il mercante e accetto il suo dono.')
    items = await inv(page)
    pot = find(items, 'Pozione di guarigione')
    run.check('[OGGETTO azione="aggiungi" …] aggiunge 2 pozioni (consumabile, 0,25 kg)', pot and pot['qty'] == 2 and pot['tipo'] == 'consumabile' and pot['peso'] == 0.25, items)
    run.check('[OGGETTO: Aria, +1 Corda di canapa] in forma libera', find(items, 'Corda di canapa (15 m)') is not None, [i['nome'] for i in items])
    coins = await page.evaluate(f"(c => [c.mo, c.ma, c.mr])({LOCAL})")
    run.check('[MONETE +15mo] e [MONETE -3 ma] con resto: 14 mo, 7 ma', coins == [14, 7, 0], coins)
    chat = await page.evaluate("document.querySelector('#log').innerText")
    run.check('tag di inventario nascosti nella chat e registrati come risultati', '[OGGETTO' not in chat and '[MONETE' not in chat and 'ottiene Pozione di guarigione' in chat, chat[-500:])
    body = run.requests[-1] if run.requests else ''
    run.check('regole [OGGETTO]/[MONETE] e inventario nel prompt del Narratore', 'INVENTARIO E MONETE' in body and 'Inventario: ' in body and 'Spada lunga' in body)

    await send(page, 'Mi calo nel burrone con la corda.')
    items = await inv(page)
    run.check('[OGGETTO azione="rimuovi"] toglie la corda', find(items, 'Corda di canapa (15 m)') is None, [i['nome'] for i in items])
    run.check('[MONETE -500mo] rifiutata: monete insufficienti', await page.evaluate(f"{LOCAL}.mo") == 14 and 'non ha abbastanza monete' in await page.evaluate("document.querySelector('#log').innerText"))
    await page.click('#rg')
    await page.wait_for_timeout(400)
    await idle(page)
    items = await inv(page)
    run.check('"Rigenera risposta" annulla i tag di inventario del messaggio rigenerato', find(items, 'Corda di canapa (15 m)') is not None, [i['nome'] for i in items])

    # consumabile: pozione di guarigione
    await page.evaluate(f"{LOCAL}.pf = 10; Cronache.UI.renderQuickSheet()")
    run.check('pulsante Usa sulla pozione', await item_button(page, 'Pozione di guarigione', 'invuse'))
    await page.wait_for_timeout(600)
    await idle(page)
    pf = await page.evaluate(f"{LOCAL}.pf")
    run.check('la pozione cura 2d4+2 PF', 14 <= pf <= 20, pf)
    run.check('pozione consumata (ne resta 1) e risultato nel registro', (find(await inv(page), 'Pozione di guarigione') or {}).get('qty') == 1 and 'usa Pozione di guarigione' in await page.evaluate("document.querySelector('#log').innerText"))

    # Equipaggia / Rimuovi: armatura, scudo, arma magica
    await page.fill('#mini [data-invname]', 'Cotta di maglia')
    await page.click('#mini [data-invadd]')
    await page.wait_for_timeout(300)
    cotta = find(await inv(page), 'Cotta di maglia')
    run.check('aggiunta dal catalogo: Cotta di maglia (armatura, 27,5 kg)', cotta and cotta['tipo'] == 'armatura' and cotta['peso'] == 27.5, cotta)
    await item_button(page, 'Cotta di maglia', 'inveq')
    run.check('Equipaggia armatura: CA 18 (16 + scudo 2)', await page.evaluate(f"Cronache.Engine.armorClass({LOCAL})") == 18 and await page.evaluate(f"{LOCAL}.armatura") == 'cotta')
    ca_box = await page.evaluate("document.querySelector('#mini .kp b').textContent")
    run.check('la scheda rapida mostra la nuova CA', ca_box == '18', ca_box)
    await item_button(page, 'Scudo', 'inveq')
    run.check('Rimuovi scudo: CA 16', await page.evaluate(f"Cronache.Engine.armorClass({LOCAL})") == 16 and not await page.evaluate(f"{LOCAL}.scudo"))
    await page.fill('#mini [data-invname]', 'Spada lunga +1')
    await page.click('#mini [data-invadd]')
    await page.wait_for_timeout(300)
    run.check('aggiunta di un\'arma magica (Spada lunga +1)', find(await inv(page), 'Spada lunga +1'), [i['nome'] for i in await inv(page)])
    await item_button(page, 'Spada lunga +1', 'inveq')
    info = await page.evaluate(f"""(() => {{ const c = {LOCAL}, it = c.inv.find(i => i.nome === 'Spada lunga +1'), a = it && c.att.find(x => x.inv === it.id);
        return a ? Cronache.Engine.attackInfo(c, a) : null; }})()""")
    run.check('Equipaggia arma magica: attacco +6, danni 1d8+4', info and info['bon'] == 6 and info['dmg'] == '1d8+4', info)
    await item_button(page, 'Spada lunga +1', 'inveq')
    run.check('Rimuovi arma: attacco tolto dalla scheda', await page.evaluate(f"!{LOCAL}.att.some(a => a.nome === 'Spada lunga +1')"))

    # peso e ingombro
    await page.fill('#mini [data-invname]', 'Picca')
    await page.fill('#mini [data-invqty]', '6')
    await page.click('#mini [data-invadd]')
    await page.wait_for_timeout(300)
    enc = await page.evaluate(f"Cronache.Engine.encumbrance({LOCAL})")
    run.check('peso e ingombro: oltre FOR×5 kg → pesantemente ingombrato', enc['level'] == 2 and enc['capacity'] == 120, enc)
    run.check('barra dell\'ingombro nella scheda', 'Pesantemente ingombrato' in await page.evaluate("document.querySelector('#mini .enc').textContent"))
    await item_button(page, 'Picca', 'invdel')
    run.check('elimina oggetto', find(await inv(page), 'Picca') is None)
    await page.fill('#mini [data-coinq]', '+5 mo')
    await page.click('#mini [data-coinapply]')
    await page.wait_for_timeout(300)
    run.check('campo rapido delle monete (+5 mo)', await page.evaluate(f"{LOCAL}.mo") == 19)
    await shot(page, 'f1-02-inventario-equipaggiato')

    # riposi
    await page.evaluate(f"{LOCAL}.pf = 5; Cronache.UI.renderQuickSheet()")
    await page.click('#mini [data-rest="short"]')
    await page.wait_for_timeout(300)
    run.check('Riposo breve apre il pannello dei Dadi Vita', await page.evaluate("!!document.querySelector('#mini .restp')"))
    await page.click('#mini [data-rest="hd"]')
    await page.wait_for_timeout(800)
    await idle(page)
    st = await page.evaluate(f"(c => [c.pf, c.dvSpesi])({LOCAL})")
    run.check('spesa di un Dado Vita: d10 + COS', st[1] == 1 and st[0] > 5, st)
    await page.click('#mini [data-rest="end"]')
    await page.wait_for_timeout(300)
    run.check('fine del riposo breve registrata', 'termina il riposo breve' in await page.evaluate("document.querySelector('#log').innerText"))
    await page.evaluate(f"{LOCAL}.slot[0].t = 2; {LOCAL}.slot[0].u = 2; {LOCAL}.pf = 3; Cronache.UI.renderQuickSheet()")
    await page.click('#mini [data-rest="long"]')
    await page.wait_for_timeout(400)
    st = await page.evaluate(f"(c => [c.pf, c.pfmax, c.dvSpesi, c.slot[0].u])({LOCAL})")
    run.check('Riposo lungo: PF pieni, metà dei Dadi Vita, slot ripristinati', st[0] == st[1] and st[2] == 0 and st[3] == 0, st)

    # compendio
    await page.click('#mini [data-cmpopen]')
    await page.wait_for_timeout(300)
    run.check('Compendio aperto dalla scheda', await page.evaluate("document.querySelector('#cmpd').open"))
    await page.fill('#cmpq', 'palla di fuoco')
    await page.wait_for_timeout(200)
    names = await page.evaluate("[...document.querySelectorAll('#cmpl .cpn')].map(e => e.textContent)")
    run.check('ricerca istantanea: «palla di fuoco»', names[:1] == ['Palla di fuoco'], names)
    await page.fill('#cmpq', '')
    await page.click('#cmpd [data-cmpf="cond"]')
    await page.wait_for_timeout(200)
    run.check('filtro Condizioni: 15 voci', await page.evaluate("document.querySelectorAll('#cmpl .cpe').length") == 15)
    await page.fill('#cmpq', 'prono')
    await page.wait_for_timeout(200)
    await page.click('#cmpl [data-cmpuse^="cond:"]')
    await page.wait_for_timeout(300)
    run.check('condizione applicata dal Compendio', await page.evaluate(f"{LOCAL}.cond.includes('Prono')"))
    await page.click('#cmpd [data-cmpf="az"]')
    await page.fill('#cmpq', 'schivata')
    await page.wait_for_timeout(200)
    await shot(page, 'f1-03-compendio')
    await page.click('#cmpl [data-cmpuse^="az:"]')
    await page.wait_for_timeout(300)
    run.check('azione «Usa»: Schivata pronta nella casella del messaggio', (await page.input_value('#in')).startswith('Uso l’azione Schivata') and not await page.evaluate("document.querySelector('#cmpd').open"))
    await page.evaluate(f"""(() => {{ const c = {LOCAL}; c.trucchetti = 'Dardo di fuoco, Luce'; c.slot[0].t = 2; c.slot[0].u = 0; c.slot[0].l = 'Dardo incantato, Scudo'; Cronache.UI.renderQuickSheet(); }})()""")
    chips = await page.evaluate("[...document.querySelectorAll('#mini .spc[data-cmpcast]')].map(e => e.textContent)")
    run.check('incantesimi conosciuti lanciabili dalla scheda', len(chips) == 4 and any('Dardo incantato' in c for c in chips), chips)
    await page.evaluate("[...document.querySelectorAll('#mini .spc[data-cmpcast]')].find(e => e.textContent.includes('Dardo incantato')).click()")
    await page.wait_for_timeout(300)
    run.check('Lancia Dardo incantato: slot di 1° livello speso e azione pronta', await page.evaluate(f"{LOCAL}.slot[0].u") == 1 and (await page.input_value('#in')).startswith('Lancio Dardo incantato (slot di 1° livello)'))
    await page.evaluate("[...document.querySelectorAll('#mini .spc[data-cmpcast]')].find(e => e.textContent.includes('Dardo di fuoco')).click()")
    await page.wait_for_timeout(300)
    run.check('Lancia Dardo di fuoco: attacco con incantesimo aggiunto alla scheda', await page.evaluate(f"{LOCAL}.att.some(a => a.nome === 'Dardo di fuoco' && a.tipo === 'inc')"))
    await page.fill('#in', '')

    # editor della scheda
    await page.click('#mini [data-mini="ed"]')
    await page.wait_for_timeout(400)
    await page.click('#etabs [data-tab="eq"]')
    await page.wait_for_timeout(200)
    run.check('inventario nell\'editor (scheda Equipaggiamento)', await page.evaluate("document.querySelectorAll('#inved .ivr').length") >= 4)
    await page.evaluate("[...document.querySelectorAll('#inved [data-inveq]')].find(b => b.closest('.ivr').textContent.includes('Cotta di maglia')).click()")
    await page.wait_for_timeout(300)
    run.check('Rimuovi dall\'editor aggiorna CA calcolata', await page.evaluate("document.querySelector('#edb [data-c=\"ca\"]').textContent") == '12', await page.evaluate("document.querySelector('#edb [data-c=\"ca\"]').textContent"))
    await shot(page, 'f1-04-editor-inventario')
    # salvataggio e ricarica
    await page.evaluate("Cronache.Core.save()")
    await page.wait_for_timeout(800)
    await page.reload(wait_until='load')
    await page.wait_for_timeout(1500)
    await page.evaluate("document.querySelector('#cont')?.click()")
    await page.wait_for_timeout(600)
    items = await inv(page)
    run.check('inventario e monete salvati e ricaricati', find(items, 'Cotta di maglia') and await page.evaluate(f"{LOCAL}.mo") == 19, [i['nome'] for i in items])
    await browser.close()
    return run

# ======================= 2. memoria a lungo termine =======================
async def memory_run(pw, campaign_file, run):
    browser, ctx, page = await setup(pw, run, [N_PLAIN, N_PLAIN, N_PLAIN])
    await start_campaign(page, campaign_file)
    n0 = await page.evaluate("Cronache.Core.game.log.length")
    run.check('campagna lunga caricata (oltre 25 messaggi)', n0 > 25, n0)
    await send(page, 'Proseguo verso il faro.')
    await page.wait_for_timeout(800)
    await idle(page)
    g = await page.evaluate("(g => ({ sum: g.sum, len: g.log.length, ltm: g.ltm, npcs: g.world.npcs.map(n => n.name), quests: g.world.quests.map(q => q.title) }))(Cronache.Core.game)")
    run.check('oltre 25 messaggi i più vecchi escono dalla finestra (ne restano 15)', g['len'] - g['sum'] == 15, g)
    run.check('luoghi visitati e scelte fatte nel riassunto strutturato', any(p['n'] == 'Porto di Valdorn' for p in g['ltm']['luoghi']) and any('risparmia il ladro' in s['t'] for s in g['ltm']['scelte']), g['ltm'])
    run.check('PNG e missioni del riassunto nel Quaderno', 'Bren il ladro' in g['npcs'] and 'Recuperare la reliquia' in g['quests'], g)
    await send(page, 'Entro nel faro.')
    body = run.requests[-1] if run.requests else '{}'
    try:
        msgs = json.loads(body)['messages']
    except Exception:
        msgs = []
    text = json.dumps(msgs, ensure_ascii=False)
    run.check('riassunto iniettato nel prompt al posto dei messaggi antichi', 'MEMORIA A LUNGO TERMINE' in text and 'Porto di Valdorn' in text and 'SCELTE FATTE' in text, text[-400:])
    run.check('i messaggi antichi non vengono più inviati', 'Messaggio antico numero 1.' not in text and 'Messaggio antico numero 30' in text, '')
    await page.click('[data-t="q"]')
    await page.wait_for_timeout(300)
    qp = await page.evaluate("document.querySelector('#qpan').innerText")
    run.check('Quaderno: sezione Memoria a lungo termine', 'Memoria a lungo termine' in qp and 'Luoghi visitati' in qp and 'Finestra attiva' in qp, qp[:300])
    vals = await page.evaluate("[...document.querySelectorAll('#qpan [data-ltm]')].map(e => e.value)")
    run.check('Quaderno: luoghi e scelte modificabili', 'Porto di Valdorn' in vals, vals)
    await shot(page, 'f1-05-quaderno-memoria')
    res = await page.evaluate("""(() => { const g = Cronache.Core.game;
        const d = Cronache.AI.deterministicSummary(g, [{ r: 'pg', n: 'Aria', t: 'Apro la porta segreta.' }, { r: 'dm', t: 'Si apre.' }]);
        const p = Cronache.AI.parseMemory('nessun json'); return { d, p }; })()""")
    run.check('riassunto deterministico di riserva (senza IA)', res['p'] is None and res['d']['scelte'][0]['t'] == 'Aria: Apro la porta segreta.', res)
    await browser.close()
    return run

# ======================= 3. AI locale e VoceBardo =======================
LOCAL_INIT = r"""
(() => { try {
  localStorage.setItem('cr_cfg', JSON.stringify([{ name: 'Groq', key: '', on: false }, { name: 'Google Gemini', key: '', on: false },
    { name: 'OpenRouter', key: '', on: false }, { name: 'Mistral', key: '', on: false },
    { name: 'AI Locale (LM Studio / Ollama)', key: '', on: true, bg: true, model: 'qwen-test', url: 'http://127.0.0.1:1234/v1' }]));
  localStorage.setItem('cr_voce', JSON.stringify({ on: true, engine: 'eleven', elKey: 'chiave-el-test', vol: 50 }));
} catch (e) {} })();
"""
async def local_run(pw, campaign_file, run):
    browser, ctx, page = await setup(pw, run, [LONG_NARRATION, N_PLAIN], LOCAL_INIT)
    csp = await page.evaluate("document.querySelector('meta[http-equiv=\"Content-Security-Policy\"]').content")
    run.check('CSP: connect-src verso http://localhost:* e http://127.0.0.1:*', 'http://localhost:*' in csp and 'http://127.0.0.1:*' in csp, csp)
    prov = await page.evaluate("JSON.parse(JSON.stringify(Cronache.Core.providers.find(p => p.custom)))")
    run.check('preset «AI Locale (LM Studio / Ollama)» con endpoint salvato', prov and prov['name'] == 'AI Locale (LM Studio / Ollama)' and prov['url'] == 'http://127.0.0.1:1234/v1' and prov['local'], prov)
    run.check('endpoint predefinito http://localhost:1234/v1', await page.evaluate("Cronache.Data.DEFAULT_PROVIDERS.find(p => p.custom).url") == 'http://localhost:1234/v1')
    await start_campaign(page, campaign_file)
    await page.click('body')
    await send(page, 'Apro la grande porta.')
    run.check('la partita usa il server locale senza chiave API', any('/chat/completions' in u for u in run.local) and run.n >= 1, run.local)
    run.check('risposta del modello locale nella chat', 'colonne di basalto' in await page.evaluate("document.querySelector('#log').innerText"))
    for _ in range(60):
        if len(run.el) >= 4: break
        await page.wait_for_timeout(250)
    texts = [b.get('text', '') for b in run.el]
    run.check('VoceBardo: richieste ElevenLabs inviate', len(texts) >= 3, len(texts))
    if len(texts) >= 3:
        run.check('Smart Buffering: la prima frase parte subito (breve)', len(texts[0]) < 200, [len(t) for t in texts])
        mid = texts[1:-1]
        run.check('Smart Buffering: blocchi intermedi da 280–400 caratteri', mid and all(280 <= len(t) <= 400 for t in mid), [len(t) for t in texts])
        run.check('Smart Buffering: ogni blocco chiude su fine frase', all(t.rstrip()[-1:] in '.!?…' for t in texts), [t[-20:] for t in texts])
        run.check('Smart Buffering: nessun testo perso', ' '.join(texts).count('colonne di basalto') == 10, '')
        run.check('previous_text: assente sul primo blocco, uguale al blocco precedente sui successivi',
                  'previous_text' not in run.el[0] and all(run.el[i].get('previous_text') == texts[i - 1][-600:] for i in range(1, len(texts))),
                  [list(b.keys()) for b in run.el])
    # impostazioni: endpoint modificabile ed elenco modelli
    await page.click('#cmenu')
    await page.wait_for_timeout(350)
    await page.click('#setb')
    await page.wait_for_timeout(300)
    idx = await page.evaluate("Cronache.Core.providers.findIndex(p => p.custom)")
    sel = f'#prov [data-i="{idx}"][data-f="url"]'
    run.check('impostazioni: campo endpoint e chiave facoltativa', await page.input_value(sel) == 'http://127.0.0.1:1234/v1' and await page.evaluate(f"document.querySelector('#prov [data-i=\"{idx}\"][data-f=\"key\"]').placeholder") == 'Chiave API (facoltativa)')
    await page.fill(sel, 'non è un indirizzo')
    run.check('endpoint non valido rifiutato', await page.evaluate("Cronache.Core.providers.find(p => p.custom).url") == 'http://127.0.0.1:1234/v1' and await page.evaluate(f"document.querySelector('{sel}').classList.contains('bad')"))
    await page.fill(sel, 'http://localhost:1234/v1/')
    run.check('endpoint modificato e normalizzato', await page.evaluate("Cronache.Core.providers.find(p => p.custom).url") == 'http://localhost:1234/v1')
    await page.click(f'#prov [data-plist="{idx}"]')
    await page.wait_for_timeout(800)
    opts = await page.evaluate(f"[...document.querySelectorAll('#prov [data-pmsel=\"{idx}\"] option')].map(o => o.value)")
    run.check('«Elenca modelli» interroga il server locale (/v1/models)', opts == ['llama-locale', 'qwen-test'], opts)
    await shot(page, 'f1-06-ai-locale')
    await page.click('#sx')
    await page.wait_for_timeout(1000)
    saved = await page.evaluate("JSON.parse(localStorage.getItem('cr_cfg')).find(p => p.custom)")
    run.check('endpoint salvato nelle impostazioni', saved and saved['url'] == 'http://localhost:1234/v1', saved)
    await browser.close()
    return run

async def main():
    tmp = tempfile.mkdtemp()
    cf = os.path.join(tmp, 'campagna-test.json')
    json.dump(CAMPAIGN, open(cf, 'w', encoding='utf-8'), ensure_ascii=False)
    long_c = json.loads(json.dumps(CAMPAIGN))
    long_c['log'] = [{'r': 'dm' if i % 2 else 'pg', 't': f'Messaggio antico numero {i}.', **({} if i % 2 else {'n': 'Aria'})} for i in range(1, 41)]
    long_c['sum'] = 0
    long_c['wsync'] = 40
    lf = os.path.join(tmp, 'campagna-lunga.json')
    json.dump(long_c, open(lf, 'w', encoding='utf-8'), ensure_ascii=False)
    async with async_playwright() as pw:
        runs = []
        for name, fn, f in (('inventario', inventory_run, cf), ('memoria', memory_run, lf), ('ai-locale-voce', local_run, cf)):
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
    print(f"Fase 1: {ok}/{len(out['controlli'])} controlli superati, {len(out['errori'])} errori")
    if os.environ.get('AUDIT_VERBOSE'):
        for c in out['controlli']: print('  ', 'OK ' if c['ok'] else 'KO ', c['controllo'], c.get('dettaglio', ''))
    for e in out['errori']: print('  -', e)
    sys.exit(1 if out['errori'] else 0)

if __name__ == '__main__': asyncio.run(main())

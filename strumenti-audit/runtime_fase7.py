#!/usr/bin/env python3
"""Simulazione headless della Fase 7 (Regia narrativa profonda) via file:// (Chromium, nessuna rete reale, casualità
fissata, sintesi vocale del browser sostituita da un registratore):
a) pensiero: una risposta simulata «<regia>Piano segreto …</regia>Testo narrativo» (in streaming, a pezzi di 40
   caratteri) mostra solo «Testo narrativo» nella cronaca, nel registro e nella voce; il piano apre e fa avanzare gli
   Orologi di Tensione, riempie la scheda segreta vuota, segna gli indizi seminati e l'atto, salva i profili dei PNG;
   filtro robusto su ogni prefisso dello streaming, su tag non chiusi e su tag senza apertura; «Rigenera» annulla gli
   effetti del piano; una sola chiamata al Narratore per turno;
b) isolamento: secretPlot, clocks e il piano <regia> restano sul Master; Giocatore e Schermo Tavolo (contesti isolati,
   trasporto simulato) non li hanno nello stato JS, nel DOM, negli archivi né nei messaggi ricevuti;
c) prompt: il contesto del Narratore contiene scheda segreta, orologi, profili di voce dei PNG in scena, il pensiero
   da regista e le regole Fail Forward / Anti-Cliché / Anti-Metagioco; pannello «Regia segreta» nel Menu ≡ (campi,
   orologi ±, aggiunta e chiusura, «Genera / Rigenera Trama Segreta» con una chiamata, persistenza, target da 44px).
uso: python -I runtime_fase7.py <index_progetto.html> <out.json> [cartella_screenshot]
(FASE7_ONLY=pensiero,isolamento,prompt per un solo scenario)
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
ONLY = set(filter(None, os.environ.get('FASE7_ONLY', '').split(',')))

VOICE_ON = r"""(() => { try { if (!sessionStorage.getItem('f7voce')) { sessionStorage.setItem('f7voce', '1');
  localStorage.setItem('cr_voce', JSON.stringify({ on: true, engine: 'browser', vol: 80 })); } } catch (e) {} })();"""
# registratore della sintesi vocale: annota il testo di ogni frase
TTS = r"""(() => {
  window.__tts = [];
  let current = null, timer = 0;
  const finish = () => { const u = current; current = null; clearTimeout(timer); if (u && u.onend) u.onend({}); };
  const fake = {
    get speaking() { return !!current; }, pending: false, paused: false, onvoiceschanged: null,
    getVoices: () => [], addEventListener() {}, removeEventListener() {},
    speak(u) { window.__tts.push(String(u.text || '')); if (current) finish();
      current = u; setTimeout(() => u.onstart && u.onstart({}), 5); timer = setTimeout(finish, 30); },
    cancel() { finish(); }, pause() {}, resume() {}
  };
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, get: () => fake });
})();"""

PLAN1 = ('Piano segreto: Doran nasconde la chiave della cripta.\n'
         '- OROLOGIO: Allarme delle guardie 1/4\n'
         'PNG: Doran | voce: roca e lenta, frasi spezzate | vuole: vendicare il figlio scomparso | atteggiamento: diffidente\n'
         'TRAMA: Il Custode delle Ceneri | risvegliare la statua del fondatore | il Custode è il sindaco di Rovescolle\n'
         'INDIZI: rune bruciate sulla porta della cripta; odore di zolfo nelle cantine; il sigillo spezzato del sindaco\n'
         'FAIL FORWARD: se fallisce, la lanterna si spegne e qualcuno lo sente\n'
         'TAG: nessuno')
TEXT1 = 'Testo narrativo. Il vecchio oste Doran ti squadra dal bancone, le dita strette attorno a una chiave arrugginita.'
R1 = f'<regia>{PLAN1}</regia>\n{TEXT1}'
PLAN2 = 'OROLOGIO: Allarme delle guardie +1 (il rumore nelle cantine)\nINDIZIO: le rune bruciate sulla porta della cripta\nATTO: 2'
TEXT2 = 'Le rune annerite sulla porta mandano ancora calore. Dalle scale arriva un passo pesante di stivali ferrati.'
R2 = f'<REGIA>\n{PLAN2}\n</REGIA>\n\n{TEXT2}'
TEXT3 = 'Il corridoio è vuoto: solo cera colata e un filo di fumo che sale dalla grata.'
TEXT4 = 'Il sindaco sorride e ti porge il calice.'
R4 = f'{TEXT4}\n<regia>Piano mai chiuso: OROLOGIO: Allarme delle guardie +1'
PLOT_JSON = json.dumps({'antagonist': 'La Vedova di Cenere', 'goal': 'riaprire il varco sotto il tempio', 'currentAct': 2,
                        'clues': ['un anello di ossidiana', 'candele nere al mercato', 'il diario del priore'], 'twist': 'la Vedova è la madre del PG'})
SECRET_WORDS = ['Piano segreto', 'OROLOGIO', 'Allarme delle guardie', 'regia', 'REGIA', 'FAIL FORWARD', 'vendicare il figlio', 'Custode delle Ceneri', 'Piano mai chiuso']


async def ev(page, js):
    return await page.evaluate(js)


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


def prompt_of(body):
    try:
        data = json.loads(body)
        return '\n'.join(m.get('content', '') if isinstance(m.get('content'), str) else json.dumps(m.get('content')) for m in data.get('messages', []))
    except Exception:
        return body


async def setup(pw, run, script, init_js=(), viewport=(1366, 900), touch=False):
    browser = await pw.chromium.launch(args=['--allow-file-access-from-files'])
    ctx = await browser.new_context(viewport={'width': viewport[0], 'height': viewport[1]}, reduced_motion='reduce', has_touch=touch, is_mobile=touch)
    page = await ctx.new_page()
    page.on('console', lambda m: run.errors.append(f'{run.name}: console.error {m.text}') if m.type == 'error' and 'fonts.g' not in m.text else None)
    page.on('pageerror', lambda e: run.errors.append(f'{run.name}: {e.name}: {e.message}'))
    run.bodies, run.plots, run.other = [], [], 0

    async def handle(route):
        req = route.request
        if req.method == 'OPTIONS':
            await route.fulfill(status=204, headers={'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
            return
        body = req.post_data or ''
        low = body.lower()
        if 'regista segreto' in low:
            run.plots.append(body)
            text = PLOT_JSON
        elif 'prepara la trama segreta' in low:
            run.other += 1
            text = 'Antagonista: il Custode. Primo atto: la statua.'
        elif 'archivista' in body[:8000].lower() or 'lungo termine' in body[:8000].lower() or '"response_format"' in body:
            run.other += 1
            text = json.dumps({'place': 'Locanda del Cinghiale', 'time': 'sera', 'quests': [], 'npcs': [],
                               'foes': [], 'chronicle': 'Gli eroi arrivano alla locanda.'})
        else:
            run.bodies.append(body)
            text = script[run.n] if run.n < len(script) else TEXT3
            run.n += 1
        await route.fulfill(status=200, headers={'content-type': 'text/event-stream', 'access-control-allow-origin': '*'}, body=sse(text))
    await ctx.route('https://api.groq.com/**', handle)
    await ctx.add_init_script(SEED)
    for js in init_js: await ctx.add_init_script(js)
    await ctx.add_init_script(INIT)
    await page.goto('file://' + os.path.abspath(PROJ), wait_until='load')
    await page.wait_for_timeout(1200)
    return browser, ctx, page


async def quick(page, arch='mistico'):
    await page.click(f'#archg [data-arch="{arch}"]')
    await page.click('#qgo')
    await page.wait_for_timeout(1100)
    if await ev(page, 'Cronache.UI.tourStep') >= 0:
        await page.click('#tourskip')
    await page.wait_for_timeout(200)


async def act(page, text):
    await page.fill('#in', text)
    await page.click('#go')
    await page.wait_for_timeout(400)
    await idle(page)
    await page.wait_for_timeout(300)


async def open_panel(page):
    if not await ev(page, "document.body.classList.contains('cl')"):
        await page.click('#cmenu')
        await page.wait_for_timeout(450)
    if not await ev(page, "document.querySelector('#rgsd').open"):
        await page.click('#rgsd > summary')
        await page.wait_for_timeout(250)


GAME = "JSON.parse(JSON.stringify({ clocks: Cronache.Core.game.clocks, plot: Cronache.Core.game.secretPlot, plan: Cronache.Core.game.regiaPlan, npcs: Cronache.Core.game.storyMemory.npcs }))"
SPOKEN = "window.__tts.filter(t => t.trim()).join(' ')"


# ======================= a) pensiero silenzioso: filtro, orologi, scheda, voce =======================
async def thought_run(pw, run):
    browser, ctx, page = await setup(pw, run, [R1, R2, TEXT3, R4], (TTS, VOICE_ON))
    await quick(page)
    st = await ev(page, GAME)
    run.check('campagna nuova: secretPlot vuoto con atto 1, nessun Orologio di Tensione, nessun piano',
              st['clocks'] == [] and st['plot']['currentAct'] == 1 and not st['plot']['antagonist'] and st['plot']['clues'] == [] and st['plan'] == '', st)
    await ev(page, 'window.__tts.length = 0')
    calls = run.n
    await act(page, 'Entro nella locanda e mi avvicino al bancone.')
    run.check('una sola chiamata al Narratore per il turno (il piano viaggia nella stessa risposta)', run.n - calls == 1, run.n - calls)
    st = await ev(page, """(() => { const L = Cronache.Core.game.log, d = L.filter(e => e.r === 'dm').at(-1), m = [...document.querySelectorAll('#log .m.dm')].at(-1);
        return { t: d.t, dom: m ? m.textContent : '', log: document.querySelector('#log').textContent, html: document.querySelector('#log').innerHTML }; })()""")
    leaked = [w for w in SECRET_WORDS if w in st['log'] or w in st['t'] or w in st['html']]
    run.check('la cronaca DOM mostra solo «Testo narrativo»: niente piano, niente tag <regia>',
              st['dom'].startswith('Testo narrativo.') and 'chiave arrugginita' in st['dom'] and not leaked, {'dom': st['dom'][:120], 'leaked': leaked})
    run.check('il registro della campagna salva solo la narrazione pubblica', st['t'] == TEXT1, st['t'][:160])
    await page.wait_for_timeout(1200)
    spoken = await ev(page, SPOKEN)
    run.check('la voce (TTS) legge «Testo narrativo» e mai il piano segreto',
              'Testo narrativo' in spoken and not [w for w in SECRET_WORDS if w in spoken], spoken[:200])
    st = await ev(page, GAME)
    run.check('il piano apre l\'Orologio di Tensione «Allarme delle guardie» a 1/4', st['clocks'] == [{'name': 'Allarme delle guardie', 'current': 1, 'max': 4}], st['clocks'])
    p = st['plot']
    run.check('la scheda segreta vuota si riempie dal primo piano (antagonista, obiettivo, colpo di scena, 3 indizi), senza chiamate in più',
              p['antagonist'] == 'Il Custode delle Ceneri' and p['goal'] == 'risvegliare la statua del fondatore' and p['twist'].startswith('il Custode è il sindaco')
              and len(p['clues']) == 3 and p['sown'] == [] and not run.plots, p)
    doran = next((n for n in st['npcs'] if n['n'] == 'Doran'), {})
    run.check('profilo vocale del PNG nella memoria episodica: voce, desiderio, atteggiamento «diffidente»',
              doran.get('v', '').startswith('roca e lenta') and doran.get('d') == 'vendicare il figlio scomparso' and doran.get('a') == 'diffidente', doran)
    run.check('il piano resta al Master (game.regiaPlan) per il pannello di regia', st['plan'].startswith('Piano segreto') and 'OROLOGIO' in st['plan'], st['plan'][:80])
    # streaming: nessun prefisso della risposta lascia trapelare il piano (live bubble e voce usano lo stesso filtro)
    st = await ev(page, f"""(() => {{ const out = [], texts = [{json.dumps(R1)}, {json.dumps(R2)}, {json.dumps(R4)}];
        for (const raw of texts) for (let i = 1; i <= raw.length; i++) {{
          const shown = Cronache.AI.stripThinking(raw.slice(0, i), true);
          if (/Piano|OROLOGIO|Allarme|<\\s*\\/?\\s*r|REGIA|regia|INDIZIO|ATTO:|FAIL/.test(shown)) out.push(i + ':' + shown.slice(-40)); }}
        return {{ leaks: out.slice(0, 5), final: texts.map(t => Cronache.AI.stripThinking(t)), split: Cronache.AI.splitDirection({json.dumps(R1)}).plan.slice(0, 13),
                 noOpen: Cronache.AI.splitDirection('piano dimenticato</regia>Solo questo.'), fence: Cronache.AI.stripThinking('```\\n<regia>x</regia>\\n```\\nPulito.') }}; }})()""")
    run.check('streaming: nessun prefisso della risposta (anche con «<reg» a metà o <regia> non chiuso) mostra il piano', not st['leaks'], st['leaks'])
    run.check('risposte complete: piano tolto anche in maiuscolo, non chiuso in fondo, senza apertura o in un recinto di codice',
              st['final'] == [TEXT1, TEXT2, TEXT4] and st['split'] == 'Piano segreto' and st['noOpen'] == {'text': 'Solo questo.', 'plan': 'piano dimenticato'}
              and st['fence'] == 'Pulito.', st)
    # secondo turno: avanzamento, indizio seminato, atto
    await ev(page, 'window.__tts.length = 0')
    await act(page, 'Scendo nelle cantine ed esamino la porta della cripta.')
    st = await ev(page, GAME)
    run.check('«OROLOGIO: … +1» fa avanzare l\'orologio a 2/4; «ATTO: 2» e «INDIZIO» aggiornano atto e indizi seminati',
              st['clocks'] == [{'name': 'Allarme delle guardie', 'current': 2, 'max': 4}] and st['plot']['currentAct'] == 2 and st['plot']['sown'] == [0], st)
    st = await ev(page, "({ t: Cronache.Core.game.log.filter(e => e.r === 'dm').at(-1).t, dom: [...document.querySelectorAll('#log .m.dm')].at(-1).textContent })")
    run.check('blocco <REGIA> in maiuscolo: in cronaca solo la scena', st['t'] == TEXT2 and st['dom'].startswith('Le rune annerite'), st)
    snap = await ev(page, "!!(Cronache.Core.game.snap && Cronache.Core.game.snap.mem && Cronache.Core.game.snap.mem.ck && Cronache.Core.game.snap.mem.sp)")
    run.check('l\'istantanea di «Rigenera» contiene orologi e scheda segreta', snap)
    # Rigenera: la nuova risposta non ha piano, gli effetti del piano precedente si annullano
    await page.click('#rg')
    await page.wait_for_timeout(400)
    await idle(page)
    st = await ev(page, GAME)
    run.check('«Rigenera» annulla gli effetti del piano scartato (orologio 1/4, atto 1, nessun indizio seminato)',
              st['clocks'][0]['current'] == 1 and st['plot']['currentAct'] == 1 and st['plot']['sown'] == [], st)
    # tag non chiuso nella risposta finale
    await act(page, 'Accetto il calice del sindaco.')
    st = await ev(page, f"({{ t: Cronache.Core.game.log.filter(e => e.r === 'dm').at(-1).t, log: document.querySelector('#log').textContent, ck: {GAME}.clocks[0], spoken: {SPOKEN} }})")
    run.check('<regia> mai chiuso in fondo alla risposta: resta solo la narrazione, il piano incompleto non trapela né si legge',
              st['t'] == TEXT4 and 'Piano mai chiuso' not in st['log'] and 'Piano mai chiuso' not in st['spoken'], st)
    # difesa in profondità: anche un testo del Master con un blocco di regia viene ripulito prima del registro
    st = await ev(page, "(() => { Cronache.UI.addEntry({ r: 'dm', t: '<regia>appunto del master</regia>Una porta cigola.' }); return Cronache.Core.game.log.at(-1).t; })()")
    run.check('qualunque messaggio del Narratore entra nel registro senza il blocco <regia>', st == 'Una porta cigola.', st)
    await shot(page, 'f7-pensiero')
    await browser.close()


# ======================= b) isolamento: Master, Giocatore, Schermo Tavolo =======================
ISO_SECRETS = ['SEGRETO-ANTAGONISTA', 'SEGRETO-OBIETTIVO', 'SEGRETO-INDIZIO', 'SEGRETO-SVOLTA', 'SEGRETO-OROLOGIO', 'SEGRETO-PIANO', 'SEGRETO-REGIA', 'SEGRETO-VOCE']
ISO_CAMPAIGN = {
    **F3.PARTY, 'regia': 'ai_full',
    'secretPlot': {'antagonist': 'SEGRETO-ANTAGONISTA', 'goal': 'SEGRETO-OBIETTIVO', 'currentAct': 2, 'clues': ['SEGRETO-INDIZIO uno', 'secondo indizio'], 'sown': [1], 'twist': 'SEGRETO-SVOLTA'},
    'clocks': [{'name': 'SEGRETO-OROLOGIO', 'current': 1, 'max': 4}],
    'regiaPlan': 'SEGRETO-PIANO',
}
ISO_REPLY = '<regia>SEGRETO-REGIA\nOROLOGIO: SEGRETO-OROLOGIO +1\nPNG: Ilvar | voce: SEGRETO-VOCE | atteggiamento: ostile</regia>Un’eco profonda risponde dal pozzo. Ilvar ascolta.'


async def isolation_run(pw, run):
    asked = []

    def ai(body):
        low = body.lower()
        if 'pozzo' in body and not any(k in low for k in ('regista segreto', 'archivista', 'lungo termine', '"response_format"')):
            asked.append(body)
            return ISO_REPLY
        return '{}'
    browser = await pw.chromium.launch(args=['--allow-file-access-from-files'])
    bridge = F3.Bridge()
    try:
        ctxs, host, play, tv, code, ready = await F3.table(run, browser, bridge, campaign=ISO_CAMPAIGN, ai=ai)
        run.check('Master, Giocatore e Schermo Tavolo collegati (regia Narratore IA)', ready)
        if not ready: return
        await play.fill('#in', 'Grido dentro il pozzo.')
        await F3.click(play, '#go')
        for name, page in (('Master', host), ('Giocatore', play), ('Schermo Tavolo', tv)):
            run.check(f'la narrazione pubblica arriva a {name}', await F3.until(page, "document.querySelector('#log').textContent.includes('eco profonda')", 12000))
        await F3.until(host, "Cronache.Core.game.clocks[0] && Cronache.Core.game.clocks[0].current === 2", 4000)
        st = await host.evaluate(GAME)
        run.check('sul Master il piano aggiorna l\'orologio (2/4) e resta salvato con la scheda segreta',
                  st['clocks'] == [{'name': 'SEGRETO-OROLOGIO', 'current': 2, 'max': 4}] and st['plot']['antagonist'] == 'SEGRETO-ANTAGONISTA' and st['plan'].startswith('SEGRETO-REGIA'), st)
        saved = await host.evaluate("""(async () => { const all = JSON.stringify(await Cronache.Core.CronacheDB.all('camps'));
            return all.includes('SEGRETO-ANTAGONISTA') && all.includes('SEGRETO-OROLOGIO') && all.includes('SEGRETO-REGIA'); })()""")
        run.check('secretPlot, clocks e piano sono salvati nella campagna del Master', saved)
        host_all = await F3.everything(host)
        # SEGRETO-PIANO è il piano precedente: il nuovo piano (SEGRETO-REGIA) lo sostituisce
        host_need = [x for x in ISO_SECRETS if x != 'SEGRETO-PIANO']
        run.check('controprova: il Master vede tutti i segreti della regia', all(x in host_all for x in host_need), [x for x in host_need if x not in host_all])
        await F3.click(host, '#cmenu')
        await host.wait_for_timeout(400)
        st = await host.evaluate("(() => { const d = document.querySelector('#rgsd'); d.open = true; Cronache.UI.renderSecretDirection(); return { shown: d.getClientRects().length > 0, ant: document.querySelector('#spant').value, clk: document.querySelector('#rgclk').textContent }; })()")
        run.check('il Master vede la regia segreta nel Menu ≡', st['shown'] and st['ant'] == 'SEGRETO-ANTAGONISTA' and 'SEGRETO-OROLOGIO' in st['clk'] and '2/4' in st['clk'], st)
        await shot(host, 'f7-isolamento-master')
        for name, page in (('Giocatore', play), ('Schermo Tavolo', tv)):
            found = await F3.everything(page)
            run.check(f'{name}: nessun segreto di regia nello stato JS, nel DOM o negli archivi', not [x for x in ISO_SECRETS if x in found] and '<regia' not in found.lower(),
                      [x for x in ISO_SECRETS if x in found])
            sent = F3.wire(bridge, page, code)
            run.check(f'{name}: nessun segreto di regia nei messaggi ricevuti', len(sent) > 200 and not [x for x in ISO_SECRETS if x in sent] and 'regia>' not in sent.lower(),
                      [x for x in ISO_SECRETS if x in sent])
            st = await page.evaluate("""(() => { const g = Cronache.Core.game, d = document.querySelector('#rgsd');
                if (d) d.open = true; Cronache.UI.renderSecretDirection();
                return { keys: ['secretPlot', 'clocks', 'regiaPlan'].filter(k => k in g), panel: document.querySelector('#rgsp').innerHTML, shown: d ? d.getClientRects().length > 0 : false }; })()""")
            run.check(f'{name}: la partita ricevuta non ha secretPlot, clocks né regiaPlan e il pannello di regia è vuoto e nascosto',
                      st == {'keys': [], 'panel': '', 'shown': False}, st)
        await shot(play, 'f7-isolamento-giocatore')
        run.check('l\'IA è chiamata solo dal Master, una volta per l\'azione', len(asked) == 1, len(asked))
        for ctx in ctxs: await ctx.close()
    finally:
        bridge.stop()
        await browser.close()


# ======================= c) prompt del Narratore e pannello «Regia segreta» =======================
async def prompt_run(pw, run):
    browser, ctx, page = await setup(pw, run, [R1, TEXT3])
    await quick(page)
    await act(page, 'Entro nella locanda e mi avvicino al bancone.')
    first = prompt_of(run.bodies[0]) if run.bodies else ''
    need = ['PENSIERO DA REGISTA', '<regia>', '</regia>', 'OROLOGIO: nome +1', 'SCHEDA SEGRETA VUOTA', 'TRAMA: antagonista | obiettivo | colpo di scena', 'INDIZI:']
    run.check('primo turno: il prompt chiede il piano <regia> e, a scheda vuota, di riempirla nello stesso piano (nessuna chiamata in più)',
              all(n in first for n in need), [n for n in need if n not in first])
    await act(page, 'Chiedo a Doran della chiave che stringe.')
    last = prompt_of(run.bodies[-1]) if len(run.bodies) >= 2 else ''
    need = ['SCHEDA SEGRETA DELLA CAMPAGNA', 'Antagonista: Il Custode delle Ceneri', 'Obiettivo: risvegliare la statua del fondatore', 'Atto attuale: 1 di 3',
            'Indizi da disseminare', '1. rune bruciate sulla porta della cripta', 'Colpo di scena latente', 'il Custode è il sindaco',
            'OROLOGI DI TENSIONE', 'Allarme delle guardie: 1/4',
            'PNG IN SCENA', 'Doran', 'voce roca e lenta', 'vuole vendicare il figlio scomparso', 'atteggiamento diffidente']
    run.check('il prompt contiene secretPlot (antagonista, obiettivo, atto, indizi, colpo di scena), gli Orologi di Tensione e il profilo del PNG in scena',
              all(n in last for n in need), [n for n in need if n not in last])
    need = ['Regola Fail Forward', 'non blocca mai la scena', 'complicazione, un costo', 'nuovo pericolo', 'Divieto di cliché', 'un brivido ti percorre la schiena',
            "l'aria è densa di tensione", '«Cosa fai?»', 'Divieto di metagioco', 'non decidere azioni, parole, pensieri', 'dettaglio sensoriale vivido', 'scelta immediata']
    run.check('il prompt contiene le regole Fail Forward, Anti-Cliché, Anti-Metagioco e la chiusa sensoriale', all(n in last for n in need), [n for n in need if n not in last])
    run.check('il piano delle risposte precedenti non torna al modello nella cronologia', 'Piano segreto' not in last and 'FAIL FORWARD: se fallisce' not in last)
    # profilo PNG fuori scena: non entra
    st = await ev(page, "Cronache.AI.scenePeople().map(n => n.n)")
    run.check('i profili entrano solo per i PNG citati nella scena recente', st == ['Doran'], st)

    # ---- pannello «Regia segreta» (Menu ≡ → Regia IA & Voce/Musica)
    await open_panel(page)
    st = await ev(page, """(() => { const d = document.querySelector('#rgsd'), q = s => document.querySelector(s);
        return { sec: d.closest('.msec').querySelector('h4').textContent, sum: d.querySelector('summary').textContent, ant: q('#spant').value, goal: q('#spgoal').value,
                 act: q('#spact').value, clues: q('#spclues').value.split('\\n'), twist: q('#sptwist').value, gen: q('#rgplot').textContent.trim(),
                 clk: [...document.querySelectorAll('#rgclk .rgck')].map(r => r.querySelector('b').textContent + ' ' + r.querySelector('.rgckv').textContent + ' ' + r.querySelectorAll('.rgpip i.on').length + '/' + r.querySelectorAll('.rgpip i').length),
                 plan: q('#rgplan').textContent.slice(0, 13) }; })()""")
    run.check('Menu ≡ → Regia IA & Voce/Musica: riquadro «Regia segreta» con scheda, «✦ Genera / Rigenera Trama Segreta», orologi e ultimo piano',
              st['sec'] == 'Regia IA & Voce/Musica' and 'Regia segreta' in st['sum'] and st['ant'] == 'Il Custode delle Ceneri' and st['act'] == '1'
              and len(st['clues']) == 3 and st['twist'].startswith('il Custode') and st['gen'] == '✦ Genera / Rigenera Trama Segreta'
              and st['clk'] == ['Allarme delle guardie 1/4 1/4'] and st['plan'] == 'Piano segreto', st)
    await page.click('#rgclk [data-clk="1"][data-ci="0"]')
    await page.click('#rgclk [data-clk="1"][data-ci="0"]')
    await page.click('#rgclk [data-clk="1"][data-ci="0"]')
    st = await ev(page, "({ ck: Cronache.Core.game.clocks[0], full: !!document.querySelector('#rgclk .rgck.full'), plus: document.querySelector('#rgclk [data-clk=\"1\"]').disabled })")
    run.check('il Master fa avanzare l\'orologio fino a pieno (4/4, evidenziato, «+» disattivato)', st['ck']['current'] == 4 and st['full'] and st['plus'], st)
    await page.click('#rgclk [data-clk="-1"][data-ci="0"]')
    await page.fill('#clkn', 'Rituale nella cripta')
    await page.select_option('#clkm', '6')
    await page.click('#clkadd')
    await page.fill('#clkn', 'Da chiudere')
    await page.keyboard.press('Enter')
    await page.wait_for_timeout(100)
    await page.click('#rgclk [data-clkdel="2"]')
    st = await ev(page, "Cronache.Core.game.clocks")
    run.check('il Master apre un orologio (6 spicchi, anche con Invio), ne chiude un altro e fa arretrare il primo',
              st == [{'name': 'Allarme delle guardie', 'current': 3, 'max': 4}, {'name': 'Rituale nella cripta', 'current': 0, 'max': 6}], st)
    await page.fill('#spant', 'Il Custode Velato')
    await page.select_option('#spact', '3')
    await ev(page, "(() => { const t = document.querySelector('#spclues'); t.value = 'rune bruciate sulla porta della cripta\\nun nuovo indizio'; t.dispatchEvent(new Event('change', { bubbles: true })); })()")
    st = await ev(page, "JSON.parse(JSON.stringify(Cronache.Core.game.secretPlot))")
    run.check('le modifiche del Master alla scheda (antagonista, atto, indizi) si salvano nella campagna', st['antagonist'] == 'Il Custode Velato' and st['currentAct'] == 3
              and st['clues'] == ['rune bruciate sulla porta della cripta', 'un nuovo indizio'], st)
    small = await ev(page, """[...document.querySelectorAll('#rgsd > summary, #rgsp button, #rgsp input, #rgsp select, #rgsp textarea, .rgpd > summary')]
        .filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.height < 43.5 || r.width < 43.5); }).map(e => e.id || e.dataset.clk || e.dataset.clkdel || e.tagName)""")
    run.check('ogni comando del riquadro ha un target di almeno 44×44px', not small, small)
    await shot(page, 'f7-regia-pannello')
    # «Genera / Rigenera Trama Segreta»: una chiamata, JSON ripulito
    before = len(run.plots)
    await page.click('#rgplot')
    for _ in range(40):
        await page.wait_for_timeout(150)
        if await ev(page, "!document.querySelector('#rgplot').disabled"): break
    st = await ev(page, "({ sp: JSON.parse(JSON.stringify(Cronache.Core.game.secretPlot)), ant: document.querySelector('#spant').value, msg: document.querySelector('#rgplst').textContent })")
    body = run.plots[-1] if run.plots else ''
    run.check('«✦ Genera / Rigenera Trama Segreta» fa una sola chiamata con i personaggi e la memoria, e sostituisce la scheda',
              len(run.plots) - before == 1 and 'Rovescolle' in body and st['sp']['antagonist'] == 'La Vedova di Cenere' and st['sp']['currentAct'] == 2
              and len(st['sp']['clues']) == 3 and st['ant'] == 'La Vedova di Cenere' and 'aggiornata' in st['msg'], st)
    # persistenza
    saved = await ev(page, GAME)
    await page.reload(wait_until='load')
    await page.wait_for_timeout(1200)
    await ev(page, "document.querySelector('#cont') && !document.querySelector('#cont').hidden && document.querySelector('#cont').click()")
    await page.wait_for_timeout(900)
    st = await ev(page, GAME)
    run.check('dopo il ricaricamento restano scheda segreta, orologi e ultimo piano', st['plot'] == saved['plot'] and st['clocks'] == saved['clocks'] and st['plan'] == saved['plan'],
              {k: st[k] for k in ('clocks', 'plan')})
    # dati non fidati: un salvataggio manomesso viene ripulito
    st = await ev(page, """(() => { const c = Cronache.Core.cleanCampaign({ pl: [{ nome: 'X' }], log: [], secretPlot: { antagonist: 7, currentAct: 9, clues: ['a', 3, '', 'b'], sown: [0, 5, 'x'] },
            clocks: [{ name: 'A', current: 9, max: 99 }, { name: 'a', current: 1, max: 4 }, { name: '', max: 4 }, 'x'] });
        return { sp: c.secretPlot, ck: c.clocks }; })()""")
    run.check('salvataggi manomessi: scheda e orologi ripuliti (atto 1-3, indizi testuali, spicchi 2-12, nomi unici)',
              st['sp']['antagonist'] == '' and st['sp']['currentAct'] == 3 and st['sp']['clues'] == ['a', 'b'] and st['sp']['sown'] == [0]
              and st['ck'] == [{'name': 'A', 'current': 9, 'max': 12}], st)
    st = await ev(page, """(() => { const g = Cronache.Core.game, n = g.clocks.length;
        Cronache.AI.applyDirection('OROLOGIO: Inesistente +1\\nOROLOGIO: Allarme delle guardie +99\\nPNG: ' + g.pl[0].nome + ' | voce: finta\\nATTO: 7\\nPNG: tutti | atteggiamento: amico');
        return { n: g.clocks.length, ck: g.clocks[0], act: g.secretPlot.currentAct, pc: g.storyMemory.npcs.some(x => x.n === g.pl[0].nome || x.n === 'tutti') }; })()""")
    run.check('piano non fidato: nessun orologio da un «+1» sconosciuto, avanzamento limitato, mai profili per i PG, atto fuori scala ignorato',
              st['n'] == 2 and st['ck']['current'] == 4 and st['act'] == 2 and not st['pc'], st)
    await browser.close()

    # telefono: il riquadro sta nel Menu ≡ senza uscire dallo schermo
    run2 = Run('prompt-telefono')
    browser, ctx, page = await setup(pw, run2, [R1], (), viewport=(390, 844), touch=True)
    await quick(page)
    await act(page, 'Entro nella locanda.')
    await page.tap('#cmenu')
    await page.wait_for_timeout(450)
    await page.tap('#rgsd > summary')
    await page.wait_for_timeout(250)
    st = await ev(page, """(() => { const m = document.querySelector('#camps').getBoundingClientRect();
        const ctl = [...document.querySelectorAll('#rgsd > summary, #rgsp button, #rgsp input, #rgsp select, #rgsp textarea')];
        return { small: ctl.filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.height < 43.5 || r.width < 43.5); }).map(e => e.id || e.dataset.clk || e.tagName),
                 out: ctl.filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.right > m.right + 1 || r.left < m.left - 1); }).map(e => e.id || e.tagName),
                 sw: document.documentElement.scrollWidth, clocks: document.querySelectorAll('#rgclk .rgck').length }; })()""")
    run2.check('telefono 390×844: comandi della regia segreta da 44px, dentro il Menu ≡, nessuno scorrimento orizzontale',
               not st['small'] and not st['out'] and st['sw'] <= 390 and st['clocks'] == 1, st)
    await shot(page, 'f7-regia-telefono')
    await browser.close()
    run.checks += run2.checks
    run.errors += run2.errors


SCENARIOS = (('pensiero', thought_run), ('isolamento', isolation_run), ('prompt', prompt_run))


async def main():
    async with async_playwright() as pw:
        runs = []
        for name, fn in SCENARIOS:
            if ONLY and name not in ONLY: continue
            run = Run(name)
            try:
                await asyncio.wait_for(fn(pw, run), 180)
            except Exception as e:
                run.errors.append(f'{name}: simulazione interrotta: {type(e).__name__}: {str(e).splitlines()[0][:300] if str(e) else ""}')
            runs.append(run)
    out = {'controlli': [c for r in runs for c in r.checks], 'errori': [e for r in runs for e in r.errors]}
    json.dump(out, open(OUT, 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    ok = sum(c['ok'] for c in out['controlli'])
    print(f"Fase 7: {ok}/{len(out['controlli'])} controlli superati, {len(out['errori'])} errori")
    if os.environ.get('AUDIT_VERBOSE'):
        for c in out['controlli']: print('  ', 'OK ' if c['ok'] else 'KO ', c['controllo'], c.get('dettaglio', ''))
    for e in out['errori']: print('  -', e)
    sys.exit(1 if out['errori'] else 0)

if __name__ == '__main__': asyncio.run(main())

#!/usr/bin/env python3
"""Simulazione headless della Fase 8 (Campagne Pronte Multi-Scena e Narratore Fedele al Copione) via file://
(Chromium, nessuna rete reale, casualità fissata, sintesi vocale del browser sostituita da un registratore):
a) taverna: quarto percorso «📜 Campagne Pronte & Copioni» con le 8 Storie Pronte (sinossi, livelli, tono, numero di scene),
   scelta dell'eroe tra Archetipi e personaggi, avvio immediato nella Scena 1 con introduzione e azioni rapide della
   scena, anche senza chiave API; riquadro «Copione Attivo» nel Menu ≡ (Scena X di Y, note segrete, ◀ Prec. / Succ. ▶,
   «📜 Narra Intro Scena», scontro preconfigurato), persistenza, target da 44px, telefono 390×844;
b) avanza: [AVANZA_SCENA] dentro <regia>…</regia> (e anche scritto per sbaglio nel testo) porta alla scena successiva,
   con la sua introduzione nella stessa risposta; il tag non compare mai in cronaca, registro, streaming o voce;
   «Rigenera» annulla il cambio di scena; l'ultima scena chiude il copione; prompt con la sola scena corrente;
c) copione: un copione personale incollato nella Taverna viene diviso in scene (note, PNG, scontro, condizione,
   azioni) e il prompt del Narratore contiene il vincolo di fedeltà al copione; dati non fidati ripuliti;
d) isolamento: scriptCampaign, note segrete e scene future restano sul Master; Giocatore e Schermo Tavolo (contesti
   isolati, trasporto simulato) non li hanno nello stato JS, nel DOM, negli archivi né nei messaggi ricevuti.
uso: python -I runtime_fase8.py <index_progetto.html> <out.json> [cartella_screenshot]
(FASE8_ONLY=taverna,avanza,copione,isolamento per un solo scenario)
"""
import json, os, sys, asyncio
if os.path.isdir('/opt/pw-browsers'): os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH', '/opt/pw-browsers')
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from runtime_fase1 import Run
import runtime_fase3 as F3
import runtime_fase7 as F7

PROJ, OUT = sys.argv[1], sys.argv[2]
SHOTS = sys.argv[3] if len(sys.argv) > 3 else None
ONLY = set(filter(None, os.environ.get('FASE8_ONLY', '').split(',')))

ev, idle, act, prompt_of, setup, TTS = F7.ev, F7.idle, F7.act, F7.prompt_of, F7.setup, F7.TTS
VOICE_ON = F7.VOICE_ON.replace('f7voce', 'f8voce')
NO_KEYS = r"""(() => { try {
  localStorage.setItem('cr_cfg', JSON.stringify([{ name: 'Groq', key: '', on: false }, { name: 'Google Gemini', key: '', on: false },
    { name: 'OpenRouter', key: '', on: false }, { name: 'Mistral', key: '', on: false }]));
} catch (e) {} })();"""

SCRIPT = "JSON.parse(JSON.stringify(Cronache.Core.game.scriptCampaign && { id: Cronache.Core.game.scriptCampaign.module.id, i: Cronache.Core.game.scriptCampaign.currentSceneIndex, done: Cronache.Core.game.scriptCampaign.completedScenes, ended: Cronache.Core.game.scriptCampaign.ended, strict: Cronache.Core.game.scriptCampaign.strictScript, n: Cronache.Core.game.scriptCampaign.module.scenes.length }))"
CHIPS = "[...document.querySelectorAll('#qa [data-qa]')].map(b => b.textContent)"
LAST_DM = "(() => { const d = Cronache.Core.game.log.filter(e => e.r === 'dm').at(-1); return d ? d.t : ''; })()"
SMALL = """(sel => [...document.querySelectorAll(sel)].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.height < 43.5 || r.width < 43.5); })
        .map(e => e.id || e.dataset.scr || e.dataset.scv || e.dataset.sc || e.tagName))"""


async def shot(page, name):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        await page.screenshot(path=os.path.join(SHOTS, name + '.png'))


async def scene(page, module, i):
    return await ev(page, f"JSON.parse(JSON.stringify(Cronache.Data.CAMPAIGNS.find(m => m.id === '{module}').scenes[{i}]))")


async def open_menu(page):
    if not await ev(page, "document.body.classList.contains('cl')"):
        await page.click('#cmenu')
        await page.wait_for_timeout(450)


async def close_menu(page):
    if await ev(page, "document.body.classList.contains('cl')"):
        await page.click('#cclose')
        await page.wait_for_timeout(350)


async def start_campaign(page, module, hero='a:mistico'):
    await page.click('#pts')
    await page.wait_for_timeout(150)
    await page.select_option('#schero', hero)
    await page.click(f'#scg [data-sc="{module}"]')
    await page.click('#scgo')
    await page.wait_for_timeout(900)


# ======================= a) Taverna: Campagne Pronte, avvio nella Scena 1, riquadro «Copione Attivo» =======================
async def taverna_run(pw, run):
    browser, ctx, page = await setup(pw, run, [], (NO_KEYS,))
    st = await ev(page, """({ paths: [...document.querySelectorAll('.paths [role=tab]')].map(t => t.textContent),
        lib: Cronache.Data.CAMPAIGNS.map(m => ({ id: m.id, title: m.title, n: m.scenes.length, lv: m.levelRange, tone: m.tone, syn: m.synopsis.length,
          ok: m.scenes.every(s => s.id && s.title && s.readAloud.length > 200 && s.dmNotes.length > 150 && Array.isArray(s.npcs) && s.npcs.every(n => n.name && n.voice && n.attitude && n.knows)
            && s.advanceCondition && typeof s.nextSceneId === 'string' && s.quickActions.length === 3
            && (s.encounter === null || (s.encounter.map && s.encounter.mapName && s.encounter.foes.every(f => f.n >= 1 && Cronache.Data.BESTIARY.some(b => b.nome === f.key))))),
          chain: m.scenes.every((s, i) => s.nextSceneId === (m.scenes[i + 1] ? m.scenes[i + 1].id : '')),
          clean: JSON.stringify(Cronache.Core.cleanScriptModule(m).scenes) === JSON.stringify(m.scenes) })) })""")
    run.check('Taverna: quattro percorsi, il quarto è «📜 Campagne Pronte & Copioni»',
              len(st['paths']) == 4 and 'Campagne Pronte' in st['paths'][3] and st['paths'][3].startswith('📜') and 'Avventura Rapida' in st['paths'][0], st['paths'])
    titles = [m['title'] for m in st['lib']]
    run.check('libreria: le 8 Storie Pronte della Fase 9 con 4, 4, 5, 5, 6, 6, 5 e 5 scene',
              titles == ["La Tomba dell'Ordine Deliano", 'Una Miscela Molto Potente', 'La Caccia alla Pecora Selvaggia', 'Il Caveau del Maestro',
                         "L'Esercito dei Dannati", 'La Guardia di Pinargento', 'Spedizioni a Phlan', 'Le Rovine di Radiceprofonda']
              and [m['n'] for m in st['lib']] == [4, 4, 5, 5, 6, 6, 5, 5], st['lib'])
    run.check('ogni scena ha readAloud, dmNotes, PNG con voce/atteggiamento/conoscenze, advanceCondition, nextSceneId concatenati, scontro SRD e 3 azioni',
              all(m['ok'] and m['chain'] and m['syn'] > 150 and m['lv'] and m['tone'] for m in st['lib']), st['lib'])
    run.check('le campagne pronte passano intatte da Core.cleanScriptModule', all(m['clean'] for m in st['lib']), [m['id'] for m in st['lib'] if not m['clean']])
    await page.click('#pts')
    await page.wait_for_timeout(150)
    st = await ev(page, """({ open: [...document.querySelectorAll('#home [data-pp]')].filter(p => !p.hidden).map(p => p.dataset.pp),
        cards: [...document.querySelectorAll('#scg [data-sc]')].map(c => ({ id: c.dataset.sc, t: c.querySelector('.sct').textContent, syn: c.querySelector('.scy').textContent.length, meta: c.querySelector('.scm').textContent })),
        heroes: [...document.querySelectorAll('#schero option')].map(o => o.value), prev: document.querySelector('#scp h2').textContent, go: document.querySelector('#scgo').textContent,
        paste: !document.querySelector('#scpaste').hidden })""")
    run.check('il percorso mostra le card delle 8 storie con sinossi, livelli, tono e numero di scene',
              st['open'] == ['s'] and len(st['cards']) == 8 and all(c['syn'] > 100 and 'Livelli' in c['meta'] and 'scene' in c['meta'] for c in st['cards'])
              and '4 scene' in st['cards'][0]['meta'] and '6 scene' in st['cards'][4]['meta'] and '5 scene' in st['cards'][7]['meta'] and not st['paste'], st)
    run.check('l\'eroe si sceglie anche tra gli 8 Archetipi; anteprima con «📜 Inizia dalla Scena 1»',
              sum(h.startswith('a:') for h in st['heroes']) == 8 and st['go'] == '📜 Inizia dalla Scena 1', st)
    await page.click('#scg [data-sc="phlan"]')
    await page.keyboard.press('ArrowRight')
    st = await ev(page, "({ sel: document.querySelector('#scg [aria-checked=true]').dataset.sc, h: document.querySelector('#scp h2').textContent })")
    run.check('card navigabili con il mouse e con le frecce, anteprima aggiornata', st == {'sel': 'radiceprofonda', 'h': 'Le Rovine di Radiceprofonda'}, st)
    small = await ev(page, SMALL + "('#pts, #pps button, #pps select')")
    run.check('comandi del percorso da almeno 44×44px', not small, small)
    await shot(page, 'f8-taverna')
    # ---- avvio offline delle Rovine di Radiceprofonda con l'Ombra Furtiva
    s1 = await scene(page, 'radiceprofonda', 0)
    await start_campaign(page, 'radiceprofonda', 'a:ombra')
    st = await ev(page, f"""({{ v: document.body.dataset.v, sc: {SCRIPT}, pg: Cronache.Core.game.pl.map(p => p.nome), arch: Cronache.Data.ARCHETYPES.find(a => a.id === 'ombra').pg.nome,
        tono: Cronache.Core.game.cfg.tono, log: Cronache.Core.game.log.map(e => e.r), t: {LAST_DM}, dom: [...document.querySelectorAll('#log .m.dm')].at(-1)?.textContent || '',
        regia: Cronache.Core.game.regia }})""")
    run.check('«Inizia dalla Scena 1»: partita aperta con scriptCampaign (Scena 1 di 5, nessuna conclusa, strictScript) e l\'eroe scelto',
              st['v'] == 'play' and st['sc'] == {'id': 'radiceprofonda', 'i': 0, 'done': [], 'ended': False, 'strict': True, 'n': 5} and st['pg'] == [st['arch']]
              and st['tono'] == 'epico' and st['regia'] == 'ai_full', st)
    run.check('senza chiave API la Scena 1 si apre con la sua introduzione (titolo e readAloud) in cronaca',
              st['log'] == ['dm'] and s1['title'] in st['t'] and s1['readAloud'] in st['t'] and s1['readAloud'][:60] in st['dom'], {'t': st['t'][:120], 'dom': st['dom'][:120]})
    chips = await ev(page, CHIPS)
    run.check('azioni rapide dedicate alla Scena 1', chips == s1['quickActions'], chips)
    leak = await ev(page, f"document.querySelector('#log').textContent.includes({json.dumps(s1['dmNotes'][:50])})")
    run.check('le note segrete non entrano in cronaca', not leak)
    # ---- riquadro «Copione Attivo» nel Menu ≡
    await open_menu(page)
    st = await ev(page, """(() => { const d = document.querySelector('#scrd'), m = document.querySelector('#scrm');
        return { shown: d.getClientRects().length > 0 && !d.hidden, sec: d.closest('.msec').querySelector('h4').textContent, sum: d.querySelector('summary').textContent,
                 n: m.querySelector('[data-scrn]').textContent, title: m.querySelector('.scrti').textContent, scene: m.querySelector('.scrs').textContent,
                 btn: [...m.querySelectorAll('[data-scr]')].map(b => b.dataset.scr + ':' + b.textContent.trim() + (b.disabled ? ':off' : '')), notes: m.querySelector('.scrnotes').textContent }; })()""")
    run.check('Menu ≡ → Regia IA: «📜 Copione Attivo» con titolo, «Scena 1 di 5», note segrete, ◀ Prec. / 📜 Narra Intro Scena / Succ. ▶ e scontro',
              st['shown'] and st['sec'] == 'Regia IA & Voce/Musica' and 'Copione Attivo' in st['sum'] and st['n'] == 'Scena 1 di 5'
              and st['title'] == 'Le Rovine di Radiceprofonda' and st['scene'] == s1['title'] and st['notes'].startswith(s1['dmNotes'][:40])
              and st['btn'][:3] == ['prev:◀ Prec.:off', 'intro:📜 Narra Intro Scena', 'next:Succ. ▶'] and st['btn'][3].startswith('fight:⚔ Avvia scontro: 2 × Uomo lucertola'), st)
    small = await ev(page, SMALL + "('#scrd > summary, #scrm button')")
    run.check('comandi del riquadro da almeno 44×44px', not small, small)
    await shot(page, 'f8-copione-menu')
    # ---- Succ. ▶ (offline): scena 2 con introduzione e azioni
    s2 = await scene(page, 'radiceprofonda', 1)
    await page.click('#scrm [data-scr="next"]')
    await page.wait_for_timeout(300)
    st = await ev(page, f"({{ sc: {SCRIPT}, t: {LAST_DM}, n: document.querySelector('#scrm [data-scrn]').textContent, prev: document.querySelector('#scrm [data-scr=prev]').disabled }})")
    run.check('«Succ. ▶»: Scena 2 di 5, la prima è conclusa e l\'introduzione della nuova scena va in cronaca (anche offline)',
              st['sc']['i'] == 1 and st['sc']['done'] == ['p1'] and s2['readAloud'] in st['t'] and s2['title'] in st['t'] and st['n'] == 'Scena 2 di 5' and not st['prev'], st)
    await close_menu(page)
    chips = await ev(page, CHIPS)
    run.check('le azioni rapide passano a quelle della Scena 2', chips == s2['quickActions'], chips)
    await page.click('#qa [data-qa="0"]')
    await page.wait_for_timeout(300)
    await idle(page)
    st = await ev(page, f"({{ log: Cronache.Core.game.log.slice(-2).map(e => e.r), chips: {CHIPS} }})")
    run.check('un\'azione della scena viene inviata e il Narratore offline risponde; l\'azione usata non si ripropone',
              st['log'] == ['pg', 'dm'] and s2['quickActions'][0] not in st['chips'] and st['chips'][:2] == s2['quickActions'][1:], st)
    # ---- ◀ Prec. e «Narra Intro Scena»
    await open_menu(page)
    await page.click('#scrm [data-scr="prev"]')
    await page.wait_for_timeout(200)
    n = await ev(page, 'Cronache.Core.game.log.length')
    await page.click('#scrm [data-scr="intro"]')
    await page.wait_for_timeout(200)
    st = await ev(page, f"({{ sc: {SCRIPT}, t: {LAST_DM}, n: Cronache.Core.game.log.length }})")
    run.check('«◀ Prec.» torna alla Scena 1 (di nuovo da giocare) e «📜 Narra Intro Scena» ne pubblica il readAloud',
              st['sc']['i'] == 0 and st['sc']['done'] == [] and st['n'] == n + 1 and s1['readAloud'] in st['t'], st)
    # ---- scontro preconfigurato della scena
    await page.click('#scrm [data-scr="fight"]')
    await page.wait_for_timeout(400)
    st = await ev(page, """(() => { const g = Cronache.Core.game; return { pending: g.combat.active && g.combat.initiativePending, tema: g.map && g.map.tema, nome: g.map && g.map.nome,
        foes: g.map ? g.map.tk.filter(t => t.fz === 'nemico').map(t => t.nome + ':' + t.pfmax) : [], order: g.combat.order.map(c => c.name) }; })()""")
    run.check('«⚔ Avvia scontro»: mappa dell\'ambiente della scena, nemici SRD con i loro PF e fase d\'iniziativa',
              st['pending'] and st['tema'] == 'bosco' and st['nome'] == 'Radice della Palude' and st['foes'] == ['Uomo lucertola 1:22', 'Uomo lucertola 2:22']
              and sorted(st['order']) == ['Uomo lucertola 1', 'Uomo lucertola 2'], st)
    await close_menu(page)
    # ---- con un Master umano lo stesso riquadro sta anche nello Schermo del Master
    await ev(page, "Cronache.UI.setRegia('human_master')")
    await page.click('[data-t="g"]')
    await page.wait_for_timeout(300)
    n = await ev(page, 'Cronache.Core.game.log.length')
    st = await ev(page, """({ shown: document.querySelector('#gsscr').getClientRects().length > 0, n: document.querySelector('#scrg [data-scrn]')?.textContent,
        ids: [...document.querySelectorAll('#scrm [id], #scrg [id]')].length })""")
    await page.click('#scrg [data-scr="intro"]')
    await page.wait_for_timeout(200)
    st['added'] = await ev(page, 'Cronache.Core.game.log.length') - n
    run.check('Master umano: «Copione Attivo» anche nello Schermo del Master, con comandi funzionanti e senza id doppi',
              st == {'shown': True, 'n': 'Scena 1 di 5', 'ids': 0, 'added': 1}, st)
    await ev(page, "Cronache.UI.setRegia('ai_full')")
    # ---- persistenza
    saved = await ev(page, SCRIPT)
    await page.reload(wait_until='load')
    await page.wait_for_timeout(1200)
    await ev(page, "document.querySelector('#cont') && !document.querySelector('#cont').hidden && document.querySelector('#cont').click()")
    await page.wait_for_timeout(900)
    st = await ev(page, f"({{ sc: {SCRIPT}, n: document.querySelector('#scrm [data-scrn]')?.textContent }})")
    run.check('dopo il ricaricamento il copione riprende dalla stessa scena', st['sc'] == saved and st['n'] == 'Scena 1 di 5', st)
    await browser.close()

    # telefono: percorso della Taverna e riquadro nel Menu ≡ senza uscire dallo schermo
    run2 = Run('taverna-telefono')
    browser, ctx, page = await setup(pw, run2, [], (NO_KEYS,), viewport=(390, 844), touch=True)
    await page.tap('#pts')
    await page.wait_for_timeout(200)
    st = await ev(page, """({ sw: document.documentElement.scrollWidth, small: """ + SMALL + """('#pps button, #pps select'),
        cards: [...document.querySelectorAll('#scg [data-sc]')].filter(c => c.getBoundingClientRect().right > 391).length })""")
    run2.check('telefono 390×844: percorso Campagne Pronte senza scorrimento orizzontale, comandi da 44px', st['sw'] <= 390 and not st['small'] and not st['cards'], st)
    await shot(page, 'f8-taverna-telefono')
    await page.tap('#scg [data-sc="pecora"]')
    await page.tap('#scgo')
    await page.wait_for_timeout(900)
    if await ev(page, 'Cronache.UI.tourStep') >= 0: await page.tap('#tourskip')
    await page.tap('#cmenu')
    await page.wait_for_timeout(450)
    st = await ev(page, """(() => { const m = document.querySelector('#camps').getBoundingClientRect(), ctl = [...document.querySelectorAll('#scrd > summary, #scrm button')];
        return { small: ctl.filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.height < 43.5 || r.width < 43.5); }).map(e => e.dataset.scr || e.tagName),
                 out: ctl.filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.right > m.right + 1 || r.left < m.left - 1); }).map(e => e.dataset.scr || e.tagName),
                 sw: document.documentElement.scrollWidth, n: document.querySelector('#scrm [data-scrn]').textContent }; })()""")
    run2.check('telefono: riquadro «Copione Attivo» nel Menu ≡ con comandi da 44px, dentro lo schermo', not st['small'] and not st['out'] and st['sw'] <= 390 and st['n'] == 'Scena 1 di 5', st)
    await shot(page, 'f8-copione-telefono')
    await browser.close()
    run.checks += run2.checks
    run.errors += run2.errors


# ======================= b) [AVANZA_SCENA] nel piano <regia> e pulsanti del Master =======================
ADV_TEXT1 = 'Gli ultimi goblin fuggono tra i ginepri. Tobia indica le tracce: qualcuno è stato trascinato verso nord.'
ADV1 = f'<regia>PNG: Tobia Salmastro | atteggiamento: amico\nLa condizione è soddisfatta.\n[AVANZA_SCENA]</regia>\n{ADV_TEXT1}'
ADV_TEXT2 = 'La cascata vi bagna il viso. Dietro il velo d\'acqua si apre il buio della grotta.'
ADV2 = f'{ADV_TEXT2}\n[AVANZA_SCENA]'
STAY = 'Il sentiero resta silenzioso. Gli stracci annodati oscillano appena.'
FINAL = '<regia>[AVANZA_SCENA]</regia>La forgia si spegne con un sospiro di cenere. Edda piange in silenzio.'


async def advance_run(pw, run):
    browser, ctx, page = await setup(pw, run, [ADV1, STAY, ADV2, FINAL], (TTS, VOICE_ON))
    s1, s2, s3 = [await scene(page, 'phlan', i) for i in range(3)]
    await start_campaign(page, 'phlan')
    if await ev(page, 'Cronache.UI.tourStep') >= 0: await page.click('#tourskip')
    st = await ev(page, SCRIPT)
    run.check('con una chiave API la campagna parte comunque dalla Scena 1 senza attendere l\'IA', st['i'] == 0 and run.n == 0, {'sc': st, 'calls': run.n})
    await ev(page, 'window.__tts.length = 0')
    await act(page, 'Combatto i goblin e poi esamino le tracce.')
    body = prompt_of(run.bodies[0]) if run.bodies else ''
    need = ['MODALITÀ COPIONE FEDELE', 'Non inventare luoghi, PNG', '[AVANZA_SCENA]', 'COPIONE: «Spedizioni a Phlan»', 'SINOSSI GENERALE',
            'SCENA CORRENTE (1 di 5)', s1['dmNotes'][:60], 'Gelsomina: voce', 'CONDIZIONE PER AVANZARE: ' + s1['advanceCondition'][:40], 'nextSceneId): e2', 'SCONTRO PREVISTO: 4 × Ratto gigante']
    run.check('prompt in Modalità Copione Fedele con sinossi, note, PNG, scontro, condizione e nextSceneId della scena corrente',
              all(n in body for n in need), [n for n in need if n not in body])
    run.check('il prompt non contiene le scene future', s2['readAloud'][:60] not in body and s2['dmNotes'][:60] not in body and s3['dmNotes'][:60] not in body)
    run.check('con un copione non si chiede di inventare la scheda segreta', 'SCHEDA SEGRETA VUOTA' not in body and 'TRAMA: antagonista' not in body.split('MODALITÀ COPIONE FEDELE')[-1])
    st = await ev(page, f"""({{ sc: {SCRIPT}, t: {LAST_DM}, log: document.querySelector('#log').textContent, chips: {CHIPS},
        all: JSON.stringify(Cronache.Core.game.log), n: Cronache.Core.game.log.filter(e => e.r === 'dm').length }})""")
    run.check('[AVANZA_SCENA] nella regia: Scena 2 di 5, Scena 1 conclusa', st['sc']['i'] == 1 and st['sc']['done'] == ['e1'], st['sc'])
    run.check('la risposta e l\'introduzione della nuova scena stanno nello stesso messaggio del Narratore',
              st['t'].startswith(ADV_TEXT1) and s2['title'] in st['t'] and s2['readAloud'] in st['t'] and st['n'] == 2, st['t'][:200])
    run.check('il tag [AVANZA_SCENA] e il piano non compaiono mai in chat né nel registro',
              'AVANZA' not in st['log'] and 'AVANZA' not in st['all'] and 'regia' not in st['log'].lower() and 'condizione è soddisfatta' not in st['log'], st['log'][-200:])
    run.check('azioni rapide della nuova scena', st['chips'] == s2['quickActions'], st['chips'])
    await page.wait_for_timeout(1500)
    spoken = await ev(page, F7.SPOKEN)
    run.check('la voce legge la risposta e la nuova introduzione, mai il tag', 'AVANZA' not in spoken and 'goblin fuggono' in spoken and s2['readAloud'][:30] in spoken, spoken[:240])
    st = await ev(page, f"""(() => {{ const out = [], texts = [{json.dumps(ADV1)}, {json.dumps(ADV2)}, {json.dumps(FINAL)}];
        for (const raw of texts) for (let i = 1; i <= raw.length; i++) {{
          let t = Cronache.AI.stripThinking(raw.slice(0, i), true); const j = t.lastIndexOf('[');
          if (j >= 0 && t.indexOf(']', j) < 0) t = t.slice(0, j);
          if (/AVANZA|regia|condizione/i.test(t)) out.push(i + ':' + t.slice(-30)); }}
        return {{ leaks: out.slice(0, 4), final: texts.map(t => Cronache.AI.stripThinking(t)), plan: Cronache.AI.splitDirection({json.dumps(ADV2)}).plan }}; }})()""")
    run.check('streaming: nessun prefisso delle risposte mostra il tag o il piano; un tag scritto nel testo finisce nel piano',
              not st['leaks'] and st['final'] == [ADV_TEXT1, ADV_TEXT2, 'La forgia si spegne con un sospiro di cenere. Edda piange in silenzio.'] and st['plan'] == '[AVANZA_SCENA]', st)
    snap = await ev(page, "JSON.parse(JSON.stringify(Cronache.Core.game.snap.mem.sc || null))")
    run.check('l\'istantanea di «Rigenera» conserva la scena di partenza', snap == {'currentSceneIndex': 0, 'completedScenes': [], 'ended': False}, snap)
    # Rigenera: la nuova risposta non chiede di avanzare → si torna alla Scena 1
    await page.click('#rg')
    await page.wait_for_timeout(400)
    await idle(page)
    st = await ev(page, f"({{ sc: {SCRIPT}, t: {LAST_DM}, chips: {CHIPS} }})")
    run.check('«Rigenera» annulla anche il cambio di scena (di nuovo Scena 1, nessuna introduzione nuova)',
              st['sc']['i'] == 0 and st['sc']['done'] == [] and st['t'] == STAY and s2['readAloud'][:40] not in st['t'], st)
    # tag scritto per sbaglio nella narrazione pubblica
    await act(page, 'Seguo le tracce fino alla cascata.')
    st = await ev(page, f"({{ sc: {SCRIPT}, t: {LAST_DM}, log: document.querySelector('#log').textContent }})")
    run.check('[AVANZA_SCENA] scritto nel testo: si avanza lo stesso e il tag sparisce dalla cronaca',
              st['sc']['i'] == 1 and st['t'].startswith(ADV_TEXT2) and s2['readAloud'] in st['t'] and 'AVANZA' not in st['log'], st['sc'])
    body = prompt_of(run.bodies[-1]) if run.bodies else ''
    # pulsanti del Master: Succ. fino all'ultima scena
    await open_menu(page)
    for _ in range(3):
        await page.click('#scrm [data-scr="next"]')
        await page.wait_for_timeout(200)
    s5 = await scene(page, 'phlan', 4)
    st = await ev(page, f"({{ sc: {SCRIPT}, t: {LAST_DM}, n: document.querySelector('#scrm [data-scrn]').textContent }})")
    run.check('«Succ. ▶» del Master porta fino alla Scena 5 di 5 pubblicandone l\'introduzione',
              st['sc']['i'] == 4 and st['sc']['done'] == ['e1', 'e2', 'e3', 'e4'] and s5['readAloud'] in st['t'] and st['n'] == 'Scena 5 di 5', st)
    await close_menu(page)
    await act(page, 'Pronuncio il nome di Durgan davanti all\'incudine.')
    body = prompt_of(run.bodies[-1]) if run.bodies else ''
    run.check('all\'ultima scena il prompt dice che è la scena finale e riassume le scene già giocate',
              'SCENA CORRENTE (5 di 5)' in body and 'questa è la scena finale' in body and s1['title'] in body.split('SCENE GIÀ GIOCATE')[-1], body[-400:])
    st = await ev(page, f"({{ sc: {SCRIPT}, sys: Cronache.Core.game.log.at(-1), n: document.querySelector('#scrm [data-scrn]').textContent, next: document.querySelector('#scrm [data-scr=next]').disabled }})")
    run.check('[AVANZA_SCENA] all\'ultima scena chiude il copione (riga di registro, «Succ.» disattivato)',
              st['sc']['ended'] and st['sc']['done'][-1] == 'e5' and st['sys']['r'] == 'sys' and 'Copione concluso' in st['sys']['t'] and 'concluso' in st['n'] and st['next'], st)
    await shot(page, 'f8-avanza')
    await browser.close()


# ======================= c) copione personale incollato nella Taverna =======================
CUSTOM_TITLE = 'Il Faro di Scogliera Nera'
CUSTOM = """Un faro abbandonato si è riacceso dopo vent'anni, e le navi si schiantano sugli scogli.

Scena 1: Il porto dei naufragi
Il porto di Scogliera Nera è pieno di relitti. Pescatori silenziosi rammendano reti strappate sotto un cielo color piombo.
Segreto: il guardiano del faro, Oddone, è vivo e prigioniero dei contrabbandieri. Indagare CD 12 sui relitti: lanterne false.
PNG: Mara la pescatrice | voce: roca e diretta | atteggiamento: diffidente | sa: chi ha visto le luci false
Avanza: i personaggi scoprono le lanterne false e decidono di salire al faro.
Azioni: Esamino i relitti; Parlo con Mara; Guardo verso il faro

Scena 2: La scala del faro
Trecento gradini di pietra salgono a spirale, umidi di salsedine. In cima arde una luce verde.
Segreto: due contrabbandieri fanno la guardia a metà scala.
Scontro: 2 Bandito @ dungeon
Avanza: i contrabbandieri sono sconfitti e la cima è raggiunta.

Scena 3: La lanterna verde
La stanza della lanterna è avvolta da un fuoco freddo. Un vecchio legato alla ringhiera vi guarda con speranza.
Segreto: spegnendo la lanterna verde il fuoco freddo libera lo spirito del faro."""


async def custom_run(pw, run):
    browser, ctx, page = await setup(pw, run, [STAY])
    await page.click('#pts')
    await page.click('#sctp')
    await page.wait_for_timeout(150)
    st = await ev(page, "({ lib: document.querySelector('#scl').hidden, paste: document.querySelector('#scpaste').hidden, sel: document.querySelector('#sctp').getAttribute('aria-selected') })")
    run.check('scheda «Incolla il tuo Copione» con titolo e testo', st == {'lib': True, 'paste': False, 'sel': 'true'}, st)
    await page.fill('#sctext', 'Troppo corto.')
    await page.wait_for_timeout(350)
    st = await ev(page, "document.querySelector('#scprev').textContent")
    run.check('un copione troppo corto viene segnalato', 'troppo corto' in st, st)
    await page.fill('#sctitle', CUSTOM_TITLE)
    await page.fill('#sctext', CUSTOM)
    await page.wait_for_timeout(350)
    st = await ev(page, "document.querySelector('#scprev').textContent")
    run.check('anteprima: il copione è diviso automaticamente in 3 scene', st.startswith('Diviso in 3 scene') and 'Il porto dei naufragi' in st and 'La lanterna verde' in st, st)
    small = await ev(page, SMALL + "('#scpaste button, #scpaste input, #pps [data-scv]')")
    run.check('comandi della scheda da almeno 44×44px', not small, small)
    await shot(page, 'f8-copione-incolla')
    await page.select_option('#schero', 'a:luce')
    await page.click('#scimp')
    await page.wait_for_timeout(900)
    st = await ev(page, """(() => { const sc = Cronache.Core.game.scriptCampaign, m = sc && sc.module;
        return m && { custom: m.custom, title: m.title, syn: m.synopsis, n: m.scenes.length, ids: m.scenes.map(s => s.id), next: m.scenes.map(s => s.nextSceneId), t: m.scenes.map(s => s.title),
          s1: { read: m.scenes[0].readAloud, notes: m.scenes[0].dmNotes, npc: m.scenes[0].npcs, adv: m.scenes[0].advanceCondition, qa: m.scenes[0].quickActions },
          enc: m.scenes[1].encounter, i: sc.currentSceneIndex, strict: sc.strictScript, pg: Cronache.Core.game.pl[0].nome, dm: Cronache.Core.game.log.at(-1).t }; })()""")
    run.check('copione importato: 3 scene concatenate con titolo, sinossi dal paragrafo iniziale e Scena 1 in cronaca',
              st and st['custom'] and st['title'] == CUSTOM_TITLE and st['syn'].startswith('Un faro abbandonato') and st['n'] == 3 and st['next'] == ['c2', 'c3', '']
              and st['t'][0] == 'Scena 1: Il porto dei naufragi' and st['i'] == 0 and st['strict'] and 'Il porto di Scogliera Nera' in st['dm'], st)
    run.check('righe del copione riconosciute: Segreto → note, PNG con voce/atteggiamento/conoscenze, Avanza, Azioni, Scontro con nemici SRD',
              st and st['s1']['notes'].startswith('il guardiano del faro') and 'Segreto' not in st['s1']['read']
              and st['s1']['npc'] == [{'name': 'Mara la pescatrice', 'voice': 'roca e diretta', 'attitude': 'diffidente', 'knows': 'chi ha visto le luci false'}]
              and st['s1']['adv'].startswith('i personaggi scoprono') and st['s1']['qa'] == ['Esamino i relitti', 'Parlo con Mara', 'Guardo verso il faro']
              and st['enc'] == {'map': 'dungeon', 'mapName': 'dungeon', 'foes': [{'name': 'Bandito', 'key': 'Bandito', 'n': 2}]}, st)
    chips = await ev(page, CHIPS)
    run.check('azioni rapide della prima scena del copione', chips == ['Esamino i relitti', 'Parlo con Mara', 'Guardo verso il faro'], chips)
    await act(page, 'Esamino i relitti sulla spiaggia.')
    body = prompt_of(run.bodies[0]) if run.bodies else ''
    need = ['MODALITÀ COPIONE FEDELE', 'il copione qui sotto è legge', 'Non inventare luoghi, PNG con un nome', 'Interpreta i PNG della scena corrente',
            'Guida i giocatori attraverso gli indizi', 'COPIONE: «Il Faro di Scogliera Nera»', 'SCENA CORRENTE (1 di 3)', 'Il porto di Scogliera Nera è pieno di relitti',
            'il guardiano del faro, Oddone', 'Mara la pescatrice: voce roca e diretta', 'CONDIZIONE PER AVANZARE: i personaggi scoprono le lanterne false', 'nextSceneId): c2']
    run.check('il prompt del Narratore include il vincolo di fedeltà al copione e la scena corrente del copione importato',
              all(n in body for n in need), [n for n in need if n not in body])
    run.check('il prompt non contiene le scene successive del copione', 'Trecento gradini' not in body and 'contrabbandieri fanno la guardia' not in body and 'fuoco freddo' not in body)
    # paragrafi senza titoli e dati non fidati
    st = await ev(page, """(() => { const p = Cronache.AI.parseScriptText('', 'Primo paragrafo: la nave attracca al molo di notte, nessuno la aspetta.\\n\\nParte del gruppo entra nella locanda vuota: il fuoco è ancora acceso.\\n\\nTerzo paragrafo: nella cantina, una botola.');
        const c = Cronache.Core.cleanCampaign({ pl: [{ nome: 'X' }], log: [], scriptCampaign: { module: { title: 7, scenes: [{ id: 'a b', title: '', readAloud: 'Testo', nextSceneId: 'zzz',
            npcs: [{ name: '' }, { name: 'Ugo', attitude: 'furioso' }], quickActions: ['a', 3, 'b', 'c', 'd'], encounter: { map: 'caverna', foes: [{ name: 'Goblin', n: 99 }, { name: '' }] } },
            { id: 'ab', readAloud: 'Due' }, { readAloud: '' }, 'x'] }, currentSceneIndex: 9, completedScenes: ['ab', 'nope', 'ab'], strictScript: 'no' } });
        const bad = Cronache.Core.cleanCampaign({ pl: [{ nome: 'X' }], log: [], scriptCampaign: { module: { scenes: [] } } });
        return { p: p && { n: p.scenes.length, t: p.title, s: p.scenes.map(s => s.title) }, sc: c.scriptCampaign, bad: bad.scriptCampaign }; })()""")
    sc = st['sc'] or {}
    m = sc.get('module') or {}
    run.check('senza titoli ogni paragrafo diventa una scena (una frase come «Parte del gruppo…» non è un titolo)', st['p'] and st['p']['n'] == 3 and st['p']['t'] == 'Il mio Copione' and st['p']['s'][0].startswith('Scena 1: Primo paragrafo'), st['p'])
    run.check('salvataggi manomessi: copione ripulito (id, scene vuote, PNG, azioni, nemici, scena successiva inesistente, indici)',
              m.get('title') == 'Copione senza titolo' and [s['id'] for s in m.get('scenes', [])] == ['ab', 'ab_'] and m['scenes'][0]['nextSceneId'] == ''
              and m['scenes'][0]['npcs'] == [{'name': 'Ugo', 'voice': '', 'attitude': '', 'knows': ''}] and m['scenes'][0]['quickActions'] == ['a', 'b', 'c']
              and m['scenes'][0]['encounter'] == {'map': 'grotta', 'mapName': '', 'foes': [{'name': 'Goblin', 'key': 'Goblin', 'n': 8}]}
              and sc['currentSceneIndex'] == 1 and sc['completedScenes'] == ['ab'] and sc['strictScript'] is True and st['bad'] is None, st)
    await browser.close()


# ======================= d) isolamento: Master, Giocatore, Schermo Tavolo =======================
ISO_SECRETS = ['SEGRETO-SINOSSI', 'SEGRETO-NOTE-UNO', 'SEGRETO-NOTE-DUE', 'SEGRETO-PNG-SA', 'SEGRETO-AVANZA', 'SEGRETO-SCENA-FUTURA', 'SEGRETO-NOTE-TRE', 'SEGRETO-AZIONE']
ISO_MODULE = {
    'id': 'personale', 'custom': True, 'title': 'Il Pozzo delle Voci', 'synopsis': 'SEGRETO-SINOSSI: il pozzo è una porta.',
    'scenes': [
        {'id': 'p1', 'title': 'Scena 1: Il pozzo', 'readAloud': 'Un vecchio pozzo di pietra al centro della piazza.', 'dmNotes': 'SEGRETO-NOTE-UNO: in fondo c\'è una chiave.',
         'npcs': [{'name': 'Ilvar', 'voice': 'cupa', 'attitude': 'diffidente', 'knows': 'SEGRETO-PNG-SA'}], 'advanceCondition': 'SEGRETO-AVANZA quando gridano nel pozzo',
         'nextSceneId': 'p2', 'encounter': None, 'quickActions': ['SEGRETO-AZIONE guardo nel pozzo', 'Ascolto', 'Aspetto']},
        {'id': 'p2', 'title': 'Scena 2: L\'eco', 'readAloud': 'Dal fondo risale un\'eco che ripete i vostri nomi.', 'dmNotes': 'SEGRETO-NOTE-DUE: l\'eco è un demone.',
         'npcs': [], 'advanceCondition': 'scendono', 'nextSceneId': 'p3', 'encounter': None, 'quickActions': []},
        {'id': 'p3', 'title': 'Scena 3: Il fondo', 'readAloud': 'SEGRETO-SCENA-FUTURA: una porta di ossa.', 'dmNotes': 'SEGRETO-NOTE-TRE', 'npcs': [],
         'advanceCondition': 'fine', 'nextSceneId': '', 'encounter': None, 'quickActions': []}]}
ISO_CAMPAIGN = {**F3.PARTY, 'regia': 'ai_full', 'scriptCampaign': {'module': ISO_MODULE, 'currentSceneIndex': 0, 'completedScenes': [], 'strictScript': True}}
ISO_REPLY = '<regia>La condizione è soddisfatta.\n[AVANZA_SCENA]</regia>Un’eco profonda risponde dal pozzo.'


async def isolation_run(pw, run):
    asked = []

    def ai(body):
        low = body.lower()
        if 'pozzo' in body and 'grido' in low and not any(k in low for k in ('regista segreto', 'archivista', 'lungo termine', '"response_format"')):
            asked.append(body)
            return ISO_REPLY
        return '{}'
    browser = await pw.chromium.launch(args=['--allow-file-access-from-files'])
    bridge = F3.Bridge()
    try:
        ctxs, host, play, tv, code, ready = await F3.table(run, browser, bridge, campaign=ISO_CAMPAIGN, ai=ai)
        run.check('Master, Giocatore e Schermo Tavolo collegati su una partita a copione', ready)
        if not ready: return
        st = await host.evaluate(SCRIPT)
        run.check('il Master ha il copione importato (Scena 1 di 3)', st and st['i'] == 0 and st['n'] == 3, st)
        await play.fill('#in', 'Grido dentro il pozzo.')
        await F3.click(play, '#go')
        for name, page in (('Master', host), ('Giocatore', play), ('Schermo Tavolo', tv)):
            run.check(f'la narrazione pubblica e l\'introduzione della nuova scena arrivano a {name}',
                      await F3.until(page, "document.querySelector('#log').textContent.includes('eco profonda') && document.querySelector('#log').textContent.includes('ripete i vostri nomi')", 12000))
        await F3.until(host, "Cronache.Core.game.scriptCampaign.currentSceneIndex === 1", 4000)
        st = await host.evaluate(SCRIPT)
        run.check('sul Master [AVANZA_SCENA] porta alla Scena 2 di 3', st['i'] == 1 and st['done'] == ['p1'], st)
        body = asked[0] if asked else ''
        run.check('l\'IA (solo sul Master) riceve il copione della scena corrente', 'SEGRETO-NOTE-UNO' in body and 'SEGRETO-SCENA-FUTURA' not in body and len(asked) == 1, len(asked))
        saved = await host.evaluate("(async () => JSON.stringify(await Cronache.Core.CronacheDB.all('camps')).includes('SEGRETO-NOTE-DUE'))()")
        run.check('il copione è salvato nella campagna del Master', saved)
        await F3.click(host, '#cmenu')
        await host.wait_for_timeout(400)
        st = await host.evaluate("({ shown: document.querySelector('#scrd').getClientRects().length > 0, n: document.querySelector('#scrm [data-scrn]')?.textContent, notes: document.querySelector('#scrm .scrnotes')?.textContent })")
        run.check('controprova: il Master vede il riquadro «Copione Attivo» con le note segrete', st['shown'] and st['n'] == 'Scena 2 di 3' and 'SEGRETO-NOTE-DUE' in (st['notes'] or ''), st)
        host_all = await F3.everything(host)
        need = [x for x in ISO_SECRETS if x != 'SEGRETO-AZIONE']
        run.check('controprova: lo stato del Master contiene sinossi, note, PNG, condizione e scene future', all(x in host_all for x in need), [x for x in need if x not in host_all])
        await F3.shot(host, 'f8-isolamento-master')
        for name, page in (('Giocatore', play), ('Schermo Tavolo', tv)):
            found = await F3.everything(page)
            run.check(f'{name}: nessun segreto del copione nello stato JS, nel DOM o negli archivi',
                      not [x for x in ISO_SECRETS if x in found] and 'scriptCampaign' not in found and 'dmNotes' not in found and 'AVANZA' not in found, [x for x in ISO_SECRETS if x in found])
            sent = F3.wire(bridge, page, code)
            run.check(f'{name}: nessun segreto del copione nei messaggi ricevuti',
                      len(sent) > 200 and not [x for x in ISO_SECRETS if x in sent] and 'scriptCampaign' not in sent and 'dmNotes' not in sent and 'AVANZA' not in sent,
                      [x for x in ISO_SECRETS if x in sent])
            st = await page.evaluate("""(() => { const g = Cronache.Core.game, d = document.querySelector('#scrd'); if (d) d.open = true; Cronache.UI.renderScriptPanel();
                return { key: 'scriptCampaign' in g, active: Cronache.AI.scriptActive(), box: document.querySelector('#scrm').innerHTML, shown: d.getClientRects().length > 0 && !d.hidden,
                         chips: [...document.querySelectorAll('#qa [data-qa]')].map(b => b.textContent) }; })()""")
            run.check(f'{name}: la partita ricevuta non ha scriptCampaign e il riquadro «Copione Attivo» è vuoto e nascosto',
                      not st['key'] and not st['active'] and st['box'] == '' and not st['shown'] and not [c for c in st['chips'] if 'SEGRETO' in c], st)
        await F3.shot(play, 'f8-isolamento-giocatore')
        for ctx in ctxs: await ctx.close()
    finally:
        bridge.stop()
        await browser.close()


SCENARIOS = (('taverna', taverna_run), ('avanza', advance_run), ('copione', custom_run), ('isolamento', isolation_run))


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
    print(f"Fase 8: {ok}/{len(out['controlli'])} controlli superati, {len(out['errori'])} errori")
    if os.environ.get('AUDIT_VERBOSE'):
        for c in out['controlli']: print('  ', 'OK ' if c['ok'] else 'KO ', c['controllo'], c.get('dettaglio', ''))
    for e in out['errori']: print('  -', e)
    sys.exit(1 if out['errori'] else 0)

if __name__ == '__main__': asyncio.run(main())

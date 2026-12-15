#!/usr/bin/env python3
"""Regista Narrativo Naturale (js/engine/narrative-parser.js), via file:// e senza rete reale.
- corpus di frasi: ciò che deve attivare una meccanica e ciò che NON deve (passato, ipotesi, discorso riferito);
- Master, Giocatore e Schermo Tavolo in contesti isolati: card di prova con tiro dal Giocatore (SKILL_CHECK_ROLL),
  avvio dello scontro con i due tracker allineati, danni/cure/condizioni/bottino/riposo con Annulla e cambio bersaglio;
- estrattore di intenti IA (risposta simulata), senza doppioni con il riconoscimento locale.
- fase d'iniziativa: tiro virtuale e dado fisico (anche dal Giocatore), avvio manuale, tag del Narratore.
Uno scenario alla volta: REGIA_ONLY=corpus,prove,scontro,effetti,ia,iniziativa (AUDIT_VERBOSE=1 elenca i controlli).
uso: python runtime_regia.py <index.html> <report.json> [<cartella screenshot>]
"""
import json, os, sys, asyncio
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from runtime_fase3 import (Run, Bridge, PARTY, new_context, new_page, import_campaign, until, click, table, shot,
                           async_playwright, OUT)

ONLY = os.environ.get('REGIA_ONLY', '')
HUMAN = {**PARTY, 'regia': 'human_master'}
FOG = ''.join('000000111111' for _ in range(8))
FOGGED = {**HUMAN, 'map': {'id': 'mappa001', 'w': 12, 'h': 8, 'tema': 'dungeon', 'dg': 0, 'fog': FOG, 'el': [],
                           'tk': [{'id': 'aria', 'nome': 'Aria', 'fz': 'pg', 'x': 1, 'y': 2, 'dim': 1},
                                  {'id': 'borin', 'nome': 'Borin', 'fz': 'pg', 'x': 1, 'y': 4, 'dim': 1}]}}

# ===================================================================== corpus (party: 0 = Aria, 1 = Borin)
POSITIVE = [
    ('Aria scivola e deve fare una prova di acrobazia per non cadere', ['check:prova:acrobazia:0:12']),
    ('borin, fai un tiro su percezione', ['check:prova:percezione:1:12']),
    ('Tutti: tiro salvezza su destrezza, CD 15!', ['check:ts:DES:0,1:15']),
    ('La salita è difficile: Borin deve fare una prova di atletica.', ['check:prova:atletica:1:15']),
    ('Fate un tiro salvezza su saggezza, resistere è arduo.', ['check:ts:SAG:0,1:18']),
    ('Il gruppo deve superare una facile prova di furtività', ['check:prova:furtivita:0,1:10']),
    ('Aria inciampa nel buio. Deve fare una prova di acrobazia.', ['check:prova:acrobazia:0:12']),
    ('Borin, prova di forza con vantaggio', ['check:prova:FOR:1:12:+']),
    ('Ciascuno di voi effettui una prova di sopravvivenza CD 13', ['check:prova:sopravvivenza:0,1:13']),
    ('Vi chiedo una prova di indagare', ['check:prova:indagare:0,1:12']),
    ('La Figura Misteriosa vi attacca', ['combat:Figura Misteriosa×1']),
    ('Un goblin vi assale!', ['combat:Goblin×1']),
    ('Improvvisamente tre goblin vi attaccano', ['combat:Goblin×3']),
    ('Dal buio un lupo si avventa su Borin', ['combat:Lupo×1']),
    ('Vi attaccano due scheletri', ['combat:Scheletro×2']),
    ('Arriva un angelo dal cielo per sfidarvi', ['combat:Angelo×1']),
    ('Un cavaliere vi sfida a duello!', ['combat:Cavaliere×1']),
    ('Improvvisamente venite attaccati da due lupi!', ['combat:Lupo×2']),
    ('Un lupo salta addosso a Borin.', ['combat:Lupo×1']),
    ('Tirate l’iniziativa!', ['combat:Nemico×1']),
    ('Borin, tira percezione.', ['check:prova:percezione:1:12']),
    ('Aria, dammi un tiro di Furtività CD 14', ['check:prova:furtivita:0:14']),
    ('Un orco vi carica a testa bassa!', ['combat:Orco×1']),
    ('Per la caduta Borin perde 4 PF', ['hp:-4:1']),
    ('Colpito dalla freccia, Borin perde 4 PF', ['hp:-4:1']),
    ('La freccia colpisce Borin che perde 4 PF', ['hp:-4:1']),
    ('Il veleno fa effetto e Borin è avvelenato', ['cond:Avvelenato:1']),
    ('Nel forziere trovate 20 monete d’oro', ['coins:mo20:0']),
    ('Un’orda di non morti vi assale.', ['combat:Orda di Non Morti×1']),
    ('Due banditi armati di coltello vi aggrediscono.', ['combat:Bandito×2']),
    ('Mentre dormite, vi assalgono dei lupi affamati.', ['combat:Lupo×2']),
    ('Il cavaliere nero vi attacca con la lancia!', ['combat:Cavaliere Nero×1']),
    ('All’improvviso, dalle fronde, un ragno gigante balza addosso ad Aria!', ['combat:Ragno gigante×1']),
    ('Un orco armato di ascia vi carica', ['combat:Orco×1']),
    ('Aria cade in una fossa e subisce 2d6 danni.', ['hp:-2d6:0']),
    ('Agguato!', ['combat:Nemico×1']),
    ('Inizia la battaglia', ['combat:Nemico×1']),
    ('Il capitano Vargoth sta per attaccarvi', ['combat:Capitano Vargoth×1']),
    ('Aria subisce 6 danni', ['hp:-6:0']),
    ('Borin perde 4 PF', ['hp:-4:1']),
    ('Vi curate di 8 PF', ['hp:8:0,1']),
    ('Aria recupera 5 punti ferita', ['hp:5:0']),
    ('Aria è avvelenata', ['cond:Avvelenato:0']),
    ('Borin cade prono', ['cond:Prono:1']),
    ('Aria non è più avvelenata', ['cond:-Avvelenato:0']),
    ('Trovate 30 monete d’oro e una pozione di guarigione', ['coins:mo30:0', 'item:Pozione di guarigione×1:0']),
    ('Borin trova 12 monete d’argento', ['coins:ma12:1']),
    ('Vi fermate per un riposo breve', ['rest:breve']),
    ('Il gruppo si concede un riposo lungo.', ['rest:lungo']),
    ('Tiro salvezza su destrezza o subite 6 danni', ['check:ts:DES:0,1:12']),
]
NEGATIVE = [
    'L’oste vi racconta del vecchio attacco al ponte',
    'Il vecchio dice che i goblin vi attaccano sempre di notte',
    'Ieri una banda di orchi ha attaccato il villaggio',
    'I banditi vi attaccarono due anni fa',
    'Se fate rumore, i lupi vi attaccheranno',
    'Se vi avvicinate, il cane vi attacca',
    'Il drago potrebbe attaccarvi',
    'Il goblin non vi attacca, anzi abbassa la lancia',
    '«Il nemico vi attacca!» recita il bardo nella sua ballata',
    'I goblin attaccano il villaggio vicino',
    'Aria attacca il goblin',
    'La guardia vi parla dell’agguato di ieri',
    'L’aria è fredda e immobile',
    'Il torneo è una prova di forza e di coraggio',
    'Borin ha superato la prova di atletica ieri',
    'Potete fare un riposo breve, se volete',
    'Il mercante vi offre una pozione di guarigione per 50 monete d’oro',
    'Un tempo qui si trovavano 100 monete d’oro',
    'Non trovate nulla di interessante',
    'Il troll subisce 8 danni',
    'La porta è bloccata',
    'Arriva un mercante per sfidarvi a scacchi',
    'Arriva un messaggero per salutarvi',
    'Il nano vi sfida a una gara di bevute',
    'Borin tira la leva con forza',
    'Siete stati attaccati la scorsa notte',
    'Il troll colpito da Borin subisce 8 danni',
    'Aria colpisce il goblin che perde 5 PF',
    'Aria vede che il goblin è avvelenato',
    'Vi accorgete che il ladro è svenuto',
    'Il goblin deve fare una prova di forza',
    'Il goblin trova una pergamena',
    'Vi trovate in una sala con una mappa',
    'Trovate un uomo con un mantello rosso',
    'Un tanfo nauseabondo vi assale',
    'Un dubbio vi assale',
    'Una strana nostalgia vi assale',
    'I bambini vi assalgono di domande',
    'Il carrettiere vi carica sul carro',
    'Il vecchio vi attacca bottone',
    'Il goblin carica la balestra.',
    'Il lupo attacca la pecora.',
    'Ricordate quando l’orco vi assalì al guado?',
    'Il paladino vi sfida a una prova di forza amichevole.',
    'La sentinella vi guarda con sospetto ma non attacca.',
    'Fate [PROVA: Aria, Percezione, CD 12] una prova di percezione',
]
SIGNATURE = """text => Cronache.Engine.parseNarration(text).map(e => {
  const who = (e.who || []).join(',');
  if (e.type === 'check') return `check:${e.kind}:${e.skill || e.ab}:${who}:${e.cd}${e.adv > 0 ? ':+' : e.adv < 0 ? ':-' : ''}`;
  if (e.type === 'combat') return 'combat:' + e.foes.map(f => f.name + '×' + f.n).join('+');
  if (e.type === 'hp') return `hp:${e.formula ? (e.sign < 0 ? '-' : '') + e.formula : e.delta}:${who}`;
  if (e.type === 'condition') return `cond:${e.remove ? '-' : ''}${e.condition}:${who}`;
  if (e.type === 'coins') return 'coins:' + Object.entries(e.delta).map(([k, v]) => k + v).join('+') + ':' + who;
  if (e.type === 'item') return `item:${e.name}×${e.qty}:${who}`;
  if (e.type === 'rest') return 'rest:' + e.kind;
  return e.type;
})"""


async def corpus_checks(run, browser, bridge):
    ctx = await new_context(browser, run, bridge, 'corpus')
    page = await new_page(ctx, run)
    await import_campaign(page, HUMAN)
    for text, expected in POSITIVE:
        got = await page.evaluate(SIGNATURE, text)
        run.check(f'riconosce: {text}', got == expected, got)
    for text in NEGATIVE:
        got = await page.evaluate(SIGNATURE, text)
        run.check(f'ignora: {text}', got == [], got)
    await ctx.close()


# ===================================================================== a tre dispositivi
async def narrate(host, text):
    await click(host, '[data-t="g"]')
    await host.fill('#gnar', text)
    await click(host, '#gpub')


def cards(kind):
    return f"[...document.querySelectorAll('#log .nxc[data-nxk=\"{kind}\"]')]"


def last(kind):
    return cards(kind) + '.at(-1)'


def shown(selector):
    return f"[...document.querySelectorAll({json.dumps(selector)})].some(e => e.getClientRects().length)"


async def check_flow(run, browser, bridge):
    ctxs, host, play, tv, code, ready = await table(run, browser, bridge, campaign=HUMAN)
    run.check('prove: dispositivi collegati', ready)
    if not ready: return
    await narrate(host, 'Borin scivola e deve fare una prova di acrobazia per non cadere')
    for name, page in (('Master', host), ('Giocatore', play), ('Schermo Tavolo', tv)):
        ok = await until(page, f"/Prova di Acrobazia.*CD 12.*Borin/s.test({last('check')}?.textContent || '')")
        run.check(f'{name}: card «Prova di Acrobazia • CD 12 • Borin» in cronaca', ok,
                  await page.evaluate(f"{last('check')}?.textContent"))
    run.check('Giocatore: pulsante «Tira Prova» sulla propria card, senza controlli del Master',
              await play.evaluate(f"{last('check')}.querySelector('[data-nxroll]')?.textContent.includes('Tira Prova')")
              and not await play.evaluate(shown('#log [data-nxundo]')) and not await play.evaluate(shown('#log [data-nxcd]')))
    run.check('Schermo Tavolo: card senza pulsanti', not await tv.evaluate(shown('#log .nxc button, #log .nxc input, #log .nxc select')))
    visible = f"""(() => {{ const b = {last('check')}.querySelector('[data-nxroll]').getBoundingClientRect(),
        l = document.querySelector('#log').getBoundingClientRect(); return b.bottom <= l.bottom + 1 && b.top >= l.top - 1; }})()"""
    run.check('Giocatore: «Tira Prova» non resta coperto dal pannello dei tiri', await until(play, visible, 3000))
    run.check('interruttore «Regista automatico» leggibile', await host.evaluate("document.querySelector('#gauto').offsetWidth >= 12"))
    await shot(play, 'regia-card-prova')
    await click(play, '#log [data-nxroll]')
    pattern = "/Borin · Prova di Acrobazia.*d20 \\[\\d+.*= -?\\d+ contro CD 12.*Prova (Superata|Fallita)/"
    run.check('il tiro del Giocatore è registrato dal Master con d20, modificatore, totale ed esito',
              await until(host, f"Cronache.Core.game.log.some(e => {pattern}.test(e.t))", 9000),
              await host.evaluate("Cronache.Core.game.log.slice(-3).map(e => e.t)"))
    for name, page in (('Master', host), ('Giocatore', play), ('Schermo Tavolo', tv)):
        ok = await until(page, f"/Prova (Superata|Fallita)/.test({last('check')}?.querySelector('.nxr')?.textContent || '') && !{last('check')}.querySelector('[data-nxroll]')", 9000)
        run.check(f'{name}: la card mostra l’esito e non si può ritirare', ok)
    sent = [m['data'] for m in bridge.log if m['to'] == 'host']
    run.check('il tiro viaggia come intent SKILL_CHECK_ROLL', any('SKILL_CHECK_ROLL' in x for x in sent))

    # controlli rapidi del Master: CD, bersaglio, annulla
    await narrate(host, 'Borin, fai un tiro su percezione')
    await until(play, f"{last('check')}?.querySelector('[data-nxroll]')")
    await host.evaluate(f"(() => {{ const i = {last('check')}.querySelector('[data-nxcd]'); i.value = '18'; i.dispatchEvent(new Event('change', {{bubbles: true}})); }})()")
    run.check('il Master corregge la CD e la card si aggiorna sul Giocatore',
              await until(play, f"/CD 18/.test({last('check')}.textContent) && Cronache.Core.game.pend.some(c => c.cd === 18)"))
    await host.evaluate(f"(() => {{ const s = {last('check')}.querySelector('[data-nxpg]'); s.value = '0'; s.dispatchEvent(new Event('change', {{bubbles: true}})); }})()")
    run.check('il Master cambia il personaggio: Borin perde il pulsante',
              await until(play, f"/Aria/.test({last('check')}.textContent) && !{last('check')}.querySelector('[data-nxroll]')")
              and await host.evaluate("Cronache.Core.game.pend.length === 1 && Cronache.Core.game.pend[0].w === 0"))
    other = await host.evaluate("Cronache.Core.game.pend[0].id")   # ora è la prova di Aria
    await play.evaluate("id => { Cronache.Net.sendToHost({t: 'SKILL_CHECK_ROLL', id}); Cronache.Net.sendToHost({t: 'SKILL_CHECK_ROLL', id: 'inesistente'}); }", other)
    await host.wait_for_timeout(1200)
    run.check('un Giocatore non tira la prova di un altro', await host.evaluate("Cronache.Core.game.pend.length === 1"))
    await host.evaluate(f"{last('check')}.querySelector('[data-nxundo]').click()")
    run.check('«Annulla» toglie la richiesta ovunque',
              await until(play, f"/Annullata/.test({last('check')}.textContent) && !Cronache.Core.game.pend.length")
              and await host.evaluate("!Cronache.Core.game.pend.length"))
    run.check('il registro segna l’annullamento (lo legge anche il Narratore IA)',
              await host.evaluate("[...Cronache.Core.game.log].reverse().find(e => e.nx).t.includes('(annullato)')"))
    for ctx in ctxs: await ctx.close()


NAMES = "[...document.querySelectorAll('#trk li b')].map(b => b.textContent).sort().join('|')"


async def combat_flow(run, browser, bridge):
    ctxs, host, play, tv, code, ready = await table(run, browser, bridge, campaign=FOGGED)
    run.check('scontro: dispositivi collegati', ready)
    if not ready: return
    await narrate(host, 'L’oste vi racconta del vecchio attacco al ponte')
    await host.wait_for_timeout(900)
    run.check('frase al passato: nessun combattimento, tracker o card',
              await host.evaluate(f"!Cronache.Core.game.combat.active && !Cronache.Core.game.master.init.list.length && !{cards('combat')}.length"))

    await narrate(host, 'La Figura Misteriosa vi attacca')
    run.check('si apre la fase d’iniziativa, senza Round 1',
              await until(host, "Cronache.Core.game.combat.active && Cronache.Core.game.combat.initiativePending && !Cronache.Engine.combatLive()"))
    run.check('tirano solo i nemici', await host.evaluate("Cronache.Core.game.combat.order.map(c => c.name).join('|') === 'Figura Misteriosa'"))
    await click(host, '#log [data-inimissing]')
    run.check('«Tira per i mancanti» completa l’iniziativa e parte il Round 1', await until(host, "Cronache.Engine.combatLive() && !Cronache.Core.game.combat.initiativePending", 9000))
    expected = 'Aria|Borin|Figura Misteriosa'
    order = await host.evaluate("[Cronache.Core.game.combat.order.map(c => c.name).sort().join('|'), Cronache.Core.game.master.init.list.map(e => e.nome).sort().join('|'), Cronache.Core.game.master.init.list.every(e => e.ini != null)]")
    run.check('Tracker Iniziativa con party e nemico, già tirata', order == [expected, expected, True], order)
    tok = await host.evaluate("(() => { const m = Cronache.Core.game.map, t = m.tk.find(t => t.nome === 'Figura Misteriosa'); return t && {fz: t.fz, pf: t.pf, hidden: Cronache.Engine.mapTokenHidden(m, t)}; })()")
    run.check('pedina nemica aggiunta sulla mappa, fuori dalla nebbia', tok and tok['fz'] == 'nemico' and tok['pf'] > 0 and not tok['hidden'], tok)
    for name, page in (('Giocatore', play), ('Schermo Tavolo', tv)):
        run.check(f'{name}: tracker sincronizzato', await until(page, NAMES + f" === '{expected}'"), await page.evaluate(NAMES))
        run.check(f'{name}: pedina nemica visibile senza PF', await until(page, "Cronache.Core.game.map.tk.some(t => t.nome === 'Figura Misteriosa' && t.pf === null)"))
    run.check('card di avvio scontro con «Annulla scontro» solo per il Master',
              await host.evaluate(f"/Figura Misteriosa/.test({last('combat')}.textContent) && /Annulla scontro/.test({last('combat')}.querySelector('[data-nxundo]').textContent)")
              and await host.evaluate(shown('#log [data-nxundo]')) and not await play.evaluate(shown('#log [data-nxundo]'))
              and not await tv.evaluate(shown('#log .nxc button')))
    stats = await play.evaluate("document.querySelector('#log').textContent")
    run.check('le statistiche del mostro restano al Master', 'CA 12' not in stats and 'CA ' in await host.evaluate(f"{last('combat')}.textContent"), stats[-200:])
    wire = ' '.join(str(m['data']) for m in bridge.log if m['to'] != 'host')
    leaked = [word for word in ('CA 12', '"auto"', '"autoOff"', '1d8+1') if word in wire]
    run.check('sul canale non viaggiano statistiche del mostro né dati di annullamento', '"nx"' in wire and not leaked, leaked)
    await shot(host, 'regia-scontro-master')
    await shot(tv, 'regia-scontro-tavolo')

    turn = "[Cronache.Core.game.combat.order[Cronache.Core.game.combat.turnIdx].name, Cronache.Core.game.master.init.list[Cronache.Core.game.master.init.turn].nome]"
    seen = [await host.evaluate(turn)]
    for _ in range(2):
        await click(host, '[data-t="g"]')
        await click(host, '#ginext')
        seen.append(await host.evaluate(turn))
    await host.evaluate("Cronache.Engine.advanceTurn()")
    seen.append(await host.evaluate(turn))
    run.check('turno allineato tra i due tracker, in entrambi i versi', all(a == b for a, b in seen) and len({a for a, b in seen}) == 3, seen)
    run.check('Schermo Tavolo: turno attivo allineato', await until(tv, f"document.querySelector('#trk li.on b')?.textContent === {json.dumps(seen[-1][0])}"))

    await narrate(host, 'La Figura Misteriosa vi attacca di nuovo')
    await host.wait_for_timeout(700)
    run.check('a scontro in corso lo stesso nemico non si duplica', await host.evaluate("Cronache.Core.game.combat.order.length === 3 && Cronache.Core.game.map.tk.length === 3"))
    await narrate(host, 'Un goblin vi assale!')
    run.check('un rinforzo entra nello scontro in corso',
              await until(host, "Cronache.Core.game.combat.order.length === 4 && Cronache.Core.game.master.init.list.length === 4"))
    await host.evaluate(f"{last('combat')}.querySelector('[data-nxundo]').click()")
    run.check('annullando il rinforzo resta lo scontro di prima',
              await until(host, "Cronache.Core.game.combat.order.length === 3 && !Cronache.Core.game.map.tk.some(t => t.nome === 'Goblin')"))
    await host.evaluate(f"{cards('combat')}[0].querySelector('[data-nxundo]').click()")
    run.check('«Annulla scontro» ripristina tutto',
              await until(host, "!Cronache.Core.game.combat.active && !Cronache.Core.game.master.init.list.length && Cronache.Core.game.map.tk.length === 2"))
    run.check('annullamento sincronizzato', await until(tv, "document.querySelector('#trk').hidden && Cronache.Core.game.map.tk.length === 2"))
    for ctx in ctxs: await ctx.close()


async def effect_flow(run, browser, bridge):
    ctxs, host, play, tv, code, ready = await table(run, browser, bridge, campaign=HUMAN)
    run.check('effetti: dispositivi collegati', ready)
    if not ready: return
    undo = f"{last('effect')}.querySelector('[data-nxundo]').click()"
    await narrate(host, 'Borin subisce 6 danni')
    run.check('danni applicati e visibili sul Giocatore', await until(play, "Cronache.Core.game.pl[1].pf === 21")
              and await until(tv, "document.querySelector('#party').textContent.includes('21/27')"))
    await host.evaluate(f"(() => {{ const s = {last('effect')}.querySelector('[data-nxpg]'); s.value = '0'; s.dispatchEvent(new Event('change', {{bubbles: true}})); }})()")
    run.check('cambio bersaglio: i danni passano ad Aria',
              await until(host, "Cronache.Core.game.pl[1].pf === 27 && Cronache.Core.game.pl[0].pf === Cronache.Core.game.pl[0].pfmax - 6"))
    await host.evaluate(undo)
    run.check('«Annulla» restituisce i PF', await until(host, "Cronache.Core.game.pl[0].pf === Cronache.Core.game.pl[0].pfmax")
              and await until(tv, f"/Annullat/.test({last('effect')}.textContent)"))
    await narrate(host, 'Borin è avvelenato')
    run.check('condizione applicata', await until(play, "Cronache.Core.game.pl[1].cond.includes('Avvelenato')"))
    await host.evaluate(undo)
    run.check('condizione annullata', await until(play, "!Cronache.Core.game.pl[1].cond.includes('Avvelenato')"))
    await narrate(host, 'Borin trova 30 monete d’oro e una pozione di guarigione')
    gold = "Cronache.Core.game.pl[1].mo === 30 && Cronache.Core.game.pl[1].inv.some(i => /pozione di guarigione/i.test(i.nome))"
    run.check('bottino nella scheda del Giocatore', await until(play, gold, 5000))
    await host.evaluate(f"{cards('effect')}.slice(-2).forEach(c => c.querySelector('[data-nxundo]').click())")
    run.check('bottino annullato', await until(host, "Cronache.Core.game.pl[1].mo === 0 && !Cronache.Core.game.pl[1].inv.some(i => /pozione di guarigione/i.test(i.nome))"))
    await narrate(host, 'Borin perde 10 PF')
    await narrate(host, 'Vi fermate per un riposo lungo')
    run.check('riposo lungo applicato a tutti', await until(host, "Cronache.Core.game.pl[1].pf === 27"))
    await host.evaluate(undo)
    run.check('riposo annullato', await until(host, "Cronache.Core.game.pl[1].pf === 17"))

    await click(host, '[data-t="g"]')
    await click(host, '#gauto')
    await narrate(host, 'Borin subisce 3 danni')
    await host.wait_for_timeout(700)
    run.check('regista automatico spento: la narrazione resta solo testo', await host.evaluate("Cronache.Core.game.pl[1].pf === 17"))
    await click(host, '#gauto')
    await narrate(host, 'Borin subisce 3 danni')
    await until(host, "Cronache.Core.game.pl[1].pf === 14")
    await host.reload(wait_until='load')
    await until(host, "Cronache.Core.game.pl && Cronache.Core.game.pl.length === 2 && document.querySelector('#log .nxc[data-nxk=\"effect\"]')", 9000)
    await host.evaluate(undo)
    run.check('dopo la ricarica del Master «Annulla» funziona ancora', await until(host, "Cronache.Core.game.pl[1].pf === 17"),
              await host.evaluate("Cronache.Core.game.pl[1].pf"))
    for ctx in ctxs: await ctx.close()


# ===================================================================== livello 2: estrattore IA
async def ai_flow(run, browser, bridge):
    asked = []
    def ai(body):
        if 'ESTRATTORE DI INTENTI' not in body: return '{}'
        asked.append(body)
        if 'pavimento' in body:
            return '```json\n' + json.dumps({'eventi': [
                {'tipo': 'prova', 'ts': True, 'abilita': 'destrezza', 'chi': ['tutti']},
                {'tipo': 'combattimento', 'nemici': [{'nome': 'Ombra', 'numero': 2}]}]}) + '\n```'
        if 'goblin' in body:
            return json.dumps({'eventi': [{'tipo': 'combattimento', 'nemici': [{'nome': 'Goblin', 'numero': 1}]}]})
        if 'nebbiolina' in body:
            return json.dumps({'eventi': [{'tipo': 'danni', 'chi': ['Aria'], 'valore': 99999}, {'tipo': 'prova', 'abilita': 'volare', 'chi': ['tutti']},
                                          {'tipo': 'danni', 'chi': ['Il Re'], 'valore': 4}, 'rumore']})
        if 'oste' in body:
            return json.dumps({'eventi': [{'tipo': 'combattimento', 'nemici': [{'nome': 'Orco', 'numero': 3}]}]})
        return 'non è JSON'
    ctxs, host, play, tv, code, ready = await table(run, browser, bridge, campaign=HUMAN, ai=ai)
    run.check('IA: dispositivi collegati', ready)
    if not ready: return
    await narrate(host, 'Il pavimento cede sotto di voi mentre due ombre emergono dal buio')
    run.check('IA: tiro salvezza su Destrezza per tutti',
              await until(host, "Cronache.Core.game.pend.length === 2 && Cronache.Core.game.pend.every(c => c.k === 'ts' && c.ab === 'DES')", 9000),
              await host.evaluate("Cronache.Core.game.pend"))
    run.check('IA: combattimento contro 2 Ombre',
              await until(host, "Cronache.Core.game.combat.order.filter(c => /^Ombra/.test(c.name)).length === 2", 9000))
    run.check('IA: le ombre arrivano anche al tavolo', await until(tv, "[...document.querySelectorAll('#trk li b')].filter(b => /^Ombra/.test(b.textContent)).length === 2", 9000))
    await host.evaluate("Cronache.Engine.endCombat(); Cronache.Core.game.pend = []; Cronache.Core.save()")
    count = len(asked)
    await narrate(host, 'Un goblin vi assale!')
    await host.wait_for_timeout(2000)
    run.check('IA: un evento già riconosciuto in locale non si raddoppia',
              len(asked) > count and await host.evaluate("Cronache.Core.game.combat.order.filter(c => /Goblin/.test(c.name)).length === 1"))
    await host.evaluate("Cronache.Engine.endCombat(); Cronache.Core.save()")
    before = await host.evaluate("JSON.stringify([Cronache.Core.game.pl.map(p => p.pf), Cronache.Core.game.pend.length])")
    await narrate(host, 'Una nebbiolina sottile avvolge la stanza')
    await narrate(host, 'Il silenzio è assoluto')
    await narrate(host, 'L’oste vi racconta del vecchio attacco al ponte')
    await host.wait_for_timeout(2000)
    after = await host.evaluate("JSON.stringify([Cronache.Core.game.pl.map(p => p.pf), Cronache.Core.game.pend.length])")
    run.check('IA: risposte inventate o non valide vengono scartate', before == after, [before, after])
    run.check('IA: un racconto al passato non apre uno scontro nemmeno se l’IA lo propone', await host.evaluate("!Cronache.Core.game.combat.active"))
    for ctx in ctxs: await ctx.close()


# ===================================================================== fase d'iniziativa interattiva
PENDING = "!!(Cronache.Core.game.combat.active && Cronache.Core.game.combat.initiativePending && !Cronache.Engine.combatLive())"
LIVE = "!!(Cronache.Engine.combatLive() && !Cronache.Core.game.combat.initiativePending)"
ORDER = "Cronache.Core.game.combat.order.map(c => [c.name, c.init, c.pgIdx])"
TRACK = "[...document.querySelectorAll('#trk li')].map(li => li.querySelector('b').textContent + ':' + li.querySelector('i').textContent).join('|')"


def count(selector):
    return f"document.querySelectorAll({json.dumps(selector)}).length"


async def initiative_flow(run, browser, bridge):
    ctxs, host, play, tv, code, ready = await table(run, browser, bridge, campaign=HUMAN)
    run.check('iniziativa: dispositivi collegati', ready)
    if not ready: return
    await narrate(host, 'Arriva un angelo dal cielo per sfidarvi')
    run.check('fase d’iniziativa aperta, turni fermi', await until(host, PENDING))
    st = await host.evaluate(f"[{ORDER}, Cronache.Core.game.master.init.list.map(e => [e.nome, e.ini])]")
    run.check('ha tirato solo il nemico', [r[0] for r in st[0]] == ['Angelo'], st)
    run.check('tracker del Master: nemico con valore, PG in attesa',
              sorted(st[1], key=str) == sorted([['Angelo', st[0][0][1]], ['Aria', None], ['Borin', None]], key=str), st)
    for name, page in (('Master', host), ('Giocatore', play), ('Schermo Tavolo', tv)):
        run.check(f'{name}: card «Scontro in arrivo: Angelo — Tirate per l’iniziativa!»',
                  await until(page, f"/Scontro in arrivo: Angelo — Tirate per l.iniziativa!/.test({last('combat')}?.textContent || '')"),
                  await page.evaluate(f"{last('combat')}?.textContent"))
    run.check('Master: per ogni PG «Tira Iniziativa», dado fisico e OK; «Tira per i mancanti» e «Avvia Round 1»',
              await host.evaluate(f"""(() => {{ const c = {last('combat')};
                  return [0, 1].every(i => /Tira Iniziativa/.test(c.querySelector(`[data-iniroll="${{i}}"]`)?.textContent) && c.querySelector(`input[data-inidie="${{i}}"]`) && c.querySelector(`[data-iniok="${{i}}"]`))
                    && /Tira per i mancanti/.test(c.querySelector('[data-inimissing]')?.textContent) && /Avvia Round 1/.test(c.querySelector('[data-inistart]')?.textContent); }})()"""))
    run.check('Master: gli stessi comandi nella barra dello scontro e nello Schermo del Master',
              await host.evaluate(count('#cbn [data-iniroll]')) == 2 and await host.evaluate(count('#gini [data-iniroll]')) == 2,
              [await host.evaluate(count('#cbn [data-iniroll]')), await host.evaluate(count('#gini [data-iniroll]'))])
    run.check('Giocatore: comandi solo per il proprio PG, nessun comando del Master',
              await until(play, count('#log [data-iniroll="1"]') + ' === 1 && ' + count('#trk [data-inidie="1"]') + ' === 1')
              and await play.evaluate(count('[data-iniroll="0"], [data-inidie="0"]')) == 0
              and not await play.evaluate(shown('[data-inimissing], [data-inistart]')))
    run.check('Schermo Tavolo: PG in attesa e nessun comando',
              await until(tv, "document.querySelectorAll('#trk li').length === 3 && /Aria:–/.test(" + TRACK + ")")
              and not await tv.evaluate(shown('#log .nxc button, #trk button, #log .nxc input, #trk input')), await tv.evaluate(TRACK))
    await click(host, '[data-t="g"]')
    await shot(host, 'iniziativa-master')
    await shot(play, 'iniziativa-giocatore')
    await play.set_viewport_size({'width': 390, 'height': 844})
    await play.wait_for_timeout(300)
    wide = await play.evaluate("[...document.querySelectorAll('#log .inic, #trk .inic')].filter(e => e.getBoundingClientRect().right > innerWidth + 1).length")
    run.check('Giocatore su telefono: i comandi stanno nello schermo', wide == 0, wide)
    clipped = await play.evaluate("""(() => { const box = document.querySelector('#trk').getBoundingClientRect(), c = document.querySelector('#trk .inic').getBoundingClientRect();
        return [Math.round(c.bottom), Math.round(box.bottom)]; })()""")
    run.check('Giocatore su telefono: i propri comandi non sono tagliati nel tracker', clipped[0] <= clipped[1] + 1, clipped)
    run.check('il campo di testo e il badge dicono che si tira l’iniziativa',
              await play.evaluate("/iniziativa/i.test(document.querySelector('#in').placeholder)")
              and await host.evaluate("/Iniziativa/.test(document.querySelector('#cbb').textContent)"),
              [await play.evaluate("document.querySelector('#in').placeholder"), await host.evaluate("document.querySelector('#cbb').textContent")])
    await shot(play, 'iniziativa-telefono')
    await play.set_viewport_size({'width': 1366, 'height': 900})

    # il valore digitato non si perde se arriva un aggiornamento
    await play.fill('#log [data-inidie="1"]', '15')
    await host.evaluate("Cronache.UI.logSystem('Un tuono scuote le mura.'); Cronache.Core.save()")
    await until(play, "/Un tuono/.test(document.querySelector('#log').textContent)")
    run.check('il dado digitato resta nel campo dopo un aggiornamento', await play.evaluate("document.querySelector('#log [data-inidie=\"1\"]').value") == '15')
    # richieste non valide o per altri: ignorate
    await play.evaluate("Cronache.Net.sendToHost({t: 'INITIATIVE_ROLL', die: 99}); Cronache.Net.sendToHost({t: 'INITIATIVE_ROLL', die: 'x'})")
    await host.wait_for_timeout(900)
    run.check('dado fisico fuori da 1-20 rifiutato', await host.evaluate("Cronache.Core.game.combat.order.length === 1"))
    # dado fisico dal Giocatore
    await play.fill('#log [data-inidie="1"]', '15')
    await click(play, '#log [data-iniok="1"]')
    run.check('dado fisico dal Giocatore: d20 + modificatore registrato',
              await until(host, "Cronache.Core.game.combat.order.some(c => c.pgIdx === 1 && c.init === 15)", 9000), await host.evaluate(ORDER))
    run.check('il registro dice che è un dado fisico', await host.evaluate("Cronache.Core.game.log.some(e => /Iniziativa — Borin 15 \\(dado fisico 15 \\+ 0\\)/.test(e.t))"),
              await host.evaluate("Cronache.Core.game.log.slice(-3).map(e => e.t)"))
    run.check('viaggia come intent INITIATIVE_ROLL', any('INITIATIVE_ROLL' in str(m['data']) for m in bridge.log if m['to'] == 'host'))
    for name, page in (('Giocatore', play), ('Schermo Tavolo', tv)):
        run.check(f'{name}: il tracker mostra il valore in tempo reale', await until(page, "/Borin:15/.test(" + TRACK + ")"), await page.evaluate(TRACK))
    await play.evaluate("Cronache.Net.sendToHost({t: 'INITIATIVE_ROLL', die: 20, pg: 0})")
    await host.wait_for_timeout(900)
    run.check('un Giocatore non tira due volte né per un altro', await host.evaluate("Cronache.Core.game.combat.order.length === 2 && Cronache.Core.game.combat.order.some(c => c.pgIdx === 1 && c.init === 15)") and await host.evaluate(PENDING))
    # dado fisico del Master dallo Schermo del Master: l'ultimo tiro avvia il Round 1
    await click(host, '[data-t="g"]')
    await host.fill('#gini [data-inidie="0"]', '9')
    await host.press('#gini [data-inidie="0"]', 'Enter')
    run.check('tutti hanno tirato: il Round 1 parte da solo', await until(host, LIVE, 9000))
    st = await host.evaluate(f"[{ORDER}, Cronache.Core.game.combat.round, Cronache.Core.game.combat.turnIdx, Cronache.Core.game.master.init.list.map(e => [e.nome, e.ini])]")
    aria = await host.evaluate("9 + Cronache.Engine.initiativeTotal(Cronache.Core.game.pl[0])")
    inits = [r[1] for r in st[0]]
    run.check('tracker ordinati, Round 1, tocca al primo', inits == sorted(inits, reverse=True) and st[1] == 1 and st[2] == 0
              and [r[0] for r in st[0]] == [r[0] for r in st[3]] and ['Aria', aria] in st[3], st)
    run.check('la card non offre più i tiri', await until(play, count('[data-iniroll]') + ' === 0') and await host.evaluate(count('#log [data-iniroll], #log [data-inistart]')) == 0)
    run.check('Schermo Tavolo: Round 1', await until(tv, "/Round 1/.test(document.querySelector('#trk .trh').textContent)"))

    # tiro virtuale dal Giocatore e «Avvia Round 1» con un PG mancante
    await host.evaluate("Cronache.Engine.endCombat()")
    await narrate(host, 'La Figura Misteriosa vi attacca')
    await until(play, count('#trk [data-iniroll="1"]') + ' === 1')
    run.check('«Avvia Round 1» aspetta almeno un personaggio', await host.evaluate(f"{last('combat')}.querySelector('[data-inistart]').disabled"))
    await click(play, '#trk [data-iniroll="1"]')
    run.check('tiro virtuale dal Giocatore registrato', await until(host, "Cronache.Core.game.combat.order.some(c => c.pgIdx === 1)", 12000), await host.evaluate(ORDER))
    run.check('il registro mostra d20 e modificatore', await host.evaluate("Cronache.Core.game.log.some(e => /Iniziativa — Borin -?\\d+ \\(d20 \\[\\d+/.test(e.t))"),
              await host.evaluate("Cronache.Core.game.log.slice(-3).map(e => e.t)"))
    await until(host, f"!{last('combat')}.querySelector('[data-inistart]')?.disabled")
    await host.evaluate(f"{last('combat')}.querySelector('[data-inistart]').click()")
    run.check('«Avvia Round 1» parte anche senza tutti', await until(host, LIVE) and await host.evaluate("Cronache.Core.game.combat.order.length === 2"))
    before = await host.evaluate("Cronache.Core.game.combat.order[Cronache.Core.game.combat.turnIdx].name")
    run.check('chi manca può ancora tirare dalla barra dello scontro', await until(host, count('#cbn [data-iniroll="0"]') + ' === 1'))
    await host.evaluate("(() => { const i = document.querySelector('#cbn [data-inidie=\"0\"]'); i.value = '20'; document.querySelector('#cbn [data-iniok=\"0\"]').click(); })()")
    run.check('il ritardatario entra senza cambiare il turno in corso',
              await until(host, "Cronache.Core.game.combat.order.length === 3")
              and await host.evaluate("Cronache.Core.game.combat.order[Cronache.Core.game.combat.turnIdx].name") == before)

    # avvio manuale dallo Schermo del Master
    await host.evaluate("Cronache.Engine.endCombat(); Cronache.Core.game.map = null; Cronache.Core.game.master.init = {list: [], turn: 0, round: 1}; Cronache.Core.save()")
    await click(host, '[data-t="g"]')
    await host.fill('#gin', 'Capitano')
    await host.fill('#ginpf', '30')
    await click(host, '#giadd')
    await click(host, '#giimp')
    await click(host, '#giroll')
    run.check('avvio manuale: stessa fase d’iniziativa, PG in attesa',
              await until(host, PENDING) and await host.evaluate("Cronache.Core.game.master.init.list.filter(e => e.pg >= 0).every(e => e.ini === null) && Cronache.Core.game.master.init.list.some(e => e.nome === 'Capitano' && e.ini != null && e.pf === 30)"),
              await host.evaluate("Cronache.Core.game.master.init.list"))
    await click(host, '[data-t="g"]')
    await click(host, '#ginext')
    run.check('«Turno successivo» non salta l’iniziativa', await host.evaluate(PENDING))
    # la fase sopravvive alla ricarica del Master
    await host.reload(wait_until='load')
    run.check('dopo la ricarica la fase è ancora aperta con i suoi comandi',
              await until(host, "Cronache.Core.game.combat && " + count('#log [data-iniroll]') + " === 2", 12000) and await host.evaluate(PENDING))
    await host.evaluate(f"{last('combat')}.querySelector('[data-inimissing]').click()")
    run.check('«Tira per i mancanti» avvia il Round 1', await until(host, LIVE, 12000) and await host.evaluate("Cronache.Core.game.combat.order.length === 3"),
              await host.evaluate(ORDER))

    # i tag del Narratore aprono la stessa fase, senza la vecchia carta di gruppo
    await host.evaluate("Cronache.Engine.endCombat(); Cronache.Engine.processNarratorTags('Un orco ringhia.\\n[INIZIATIVA]\\n[PNG_TIRO: Orco, Iniziativa, 1d20]')")
    run.check('[INIZIATIVA]: fase interattiva e nessuna carta di gruppo',
              await until(host, PENDING + " && " + count('#log [data-iniroll]') + " === 2") and await host.evaluate("!Cronache.Core.game.pend.some(c => c.k === 'ini')"))
    # un salvataggio precedente con la carta di gruppo ancora aperta
    legacy = await host.evaluate("""(() => { const C = Cronache.Core, raw = C.clone(C.game);
        raw.combat = {active: true, order: [{name: 'Orco', init: 12, tb: 0, isPg: false, pgIdx: -1}]}; raw.pend = [{id: 'abc1234', k: 'ini', w: -1}];
        const g = C.cleanCampaign(raw); return [g.combat.initiativePending, g.combat.active, g.pend.length]; })()""")
    run.check('salvataggio con la vecchia carta d’iniziativa convertito', legacy == [True, True, 0], legacy)
    for ctx in ctxs: await ctx.close()


SCENARIOS = [('corpus', corpus_checks), ('prove', check_flow), ('scontro', combat_flow), ('effetti', effect_flow), ('ia', ai_flow), ('iniziativa', initiative_flow)]


async def main():
    run = Run('regia narrativa')
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(args=['--allow-file-access-from-files'])
        for name, scenario in SCENARIOS:
            if ONLY and name not in ONLY.split(','): continue
            bridge = Bridge()
            try:
                await asyncio.wait_for(scenario(run, browser, bridge), 120)
            except Exception as e:
                run.check(f'scenario "{name}" completato', False, f'{type(e).__name__}: {str(e).strip().splitlines()[:1]}')
            bridge.stop()
        await browser.close()
    json.dump({'controlli': run.checks, 'errori': run.errors}, open(OUT, 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    if os.environ.get('AUDIT_VERBOSE'):
        for c in run.checks: print('OK ' if c['ok'] else 'NO ', c['controllo'], c.get('dettaglio', ''))
    print(f"{sum(c['ok'] for c in run.checks)}/{len(run.checks)} controlli; {len(run.errors)} errori")
    for e in run.errors[:40]: print('  -', e)
    sys.exit(1 if run.errors else 0)


if __name__ == '__main__': asyncio.run(main())

#!/usr/bin/env python3
"""Simulazione headless della Fase 5 (Redesign Immersivo Mobile-First & Desktop) via file:// (Chromium, nessuna rete
reale, casualità fissata), su smartphone 390×844 (touch) e desktop 1440×900:
a) intestazione su una sola riga (≤ 64px) con ≡, eroe attivo e badge PF/CA, senza i comandi doppi (Scheda, Mappa,
   vista, «?», impostazioni, lobby, musica e voce stanno nel Menu ≡ o nella barra a schede);
b) cronaca ampia: almeno il 70% dell'altezza su telefono fuori dallo scontro, almeno il 60% durante uno scontro attivo,
   con un'unica barra tattica compatta (#cbn: round, turno, 🗺️ Mappa, Fine turno, ▾ per ordine, Reazione e Chiudi);
c) nessuna chip delle Azioni Rapide fuori dallo schermo o con il testo tagliato;
d) 🎲 Tiro rapido dalla Storia (d20 e danni), tiro dalla scheda «Eroe» a card, apertura del Menu ≡ (5 sezioni,
   chiusura con Esc) e della Mappa (barra d'iniziativa orizzontale su telefono); «✦ Opzioni» e «↻ Rigenera»
   nell'angolo dell'ultimo messaggio del Narratore. Nessun errore in console.
uso: python -I runtime_fase5.py <index_progetto.html> <out.json> [cartella_screenshot]
(FASE5_ONLY=mobile,desktop per un solo scenario)
"""
import json, os, sys, asyncio
if os.path.isdir('/opt/pw-browsers'): os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH', '/opt/pw-browsers')
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from runtime_fase1 import Run
from runtime_fase4 import setup, idle, quick, visible, ev, shot

PROJ, OUT = sys.argv[1], sys.argv[2]
ONLY = set(filter(None, os.environ.get('FASE5_ONLY', '').split(',')))

FIGHT = 'Un goblin salta fuori dall\'ombra, pugnale in pugno!\n[INIZIATIVA]'
SECTIONS = ['Partita & Taverna', 'Multigiocatore & Schermo Tavolo', 'Regia IA & Voce/Musica', 'Regole & Tour Guidato', 'Impostazioni & Esporta']
# comandi che non devono più stare nell'intestazione (sono nel Menu ≡, nella barra a schede o nella barra dello scontro)
DUPES = ['#setb', '#tourb', '#lobbyt', '#bpl', '#bardo', '#vtg', '#mvb', '#mapb', '#cbb']

TOP = """(() => { const t = document.querySelector('.top'), r = t.getBoundingClientRect();
    const shown = [...t.children].filter(e => e.getClientRects().length && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden');
    const rows = new Set(shown.map(e => Math.round(e.getBoundingClientRect().top / 8)));
    return { h: Math.round(r.height), wrap: getComputedStyle(t).flexWrap, kids: shown.map(e => e.id || e.className), oneRow: shown.every(e => { const b = e.getBoundingClientRect(); return b.top >= r.top - 1 && b.bottom <= r.bottom + 1; }),
             dupes: %s.filter(s => { const e = t.querySelector(s); return e && e.getClientRects().length && getComputedStyle(e).display !== 'none'; }) }; })()""" % json.dumps(DUPES)
LOG = "(() => { const l = document.querySelector('#log').getBoundingClientRect(); return { h: Math.round(l.height), pct: Math.round(l.height / innerHeight * 100) }; })()"
CHIPS = """[...document.querySelectorAll('#qa [data-qa]')].filter(e => e.getClientRects().length).map(e => { const r = e.getBoundingClientRect();
    return { t: e.textContent, right: Math.round(r.right), left: Math.round(r.left), cut: e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1, vw: innerWidth }; })"""
LAST = 'Cronache.Core.game.log.at(-1).t'


async def roll_initiative(page):
    """dal messaggio di scontro alla fase d'iniziativa, poi Round 1 con il turno del personaggio"""
    await page.fill('#in', 'Estraggo il pugnale e mi preparo.')
    await page.click('#go')
    await page.wait_for_timeout(400)
    await idle(page)
    await ev(page, "document.querySelector('#log [data-iniroll]')?.click()")
    await page.wait_for_timeout(2600)
    await idle(page)
    for _ in range(4):
        if await ev(page, 'Cronache.Engine.combatLive() && Cronache.Engine.currentCombatant().isPg'): break
        await ev(page, "document.querySelector('#cbn [data-kick]')?.click()")
        await page.wait_for_timeout(600)
        await idle(page)


async def common_checks(page, run, tag):
    top = await ev(page, TOP)
    run.check(f'{tag}: intestazione su una riga, alta al massimo 64px', top['h'] <= 64 and top['wrap'] == 'nowrap' and top['oneRow'], top)
    run.check(f'{tag}: nessun comando doppio nell\'intestazione (Impostazioni, Tour, Lobby, musica, voce, Mappa nel Menu ≡ o altrove)', not top['dupes'], top)
    st = await ev(page, """(() => { const pg = Cronache.Core.currentPg(); return { hp: document.querySelector('#hpf').textContent, ca: document.querySelector('#hca').textContent,
        want: [pg.pf + '/' + pg.pfmax, String(Cronache.Engine.armorClass(pg))], name: document.querySelector('#ttl').textContent, pg: pg.nome }; })()""")
    run.check(f'{tag}: eroe attivo e badge live ❤️ PF e 🛡️ CA nell\'intestazione', [st['hp'], st['ca']] == st['want'] and st['name'] == st['pg'], st)
    return top


async def menu_checks(page, run, tag):
    await page.click('#cmenu')
    await page.wait_for_timeout(450)
    st = await ev(page, """(() => { const m = document.querySelector('#camps'), r = m.getBoundingClientRect();
        return { open: document.body.classList.contains('cl'), left: Math.round(r.left), exp: document.querySelector('#cmenu').getAttribute('aria-expanded'),
                 sec: [...m.querySelectorAll('.msec h4')].map(h => h.textContent),
                 ids: ['#setb', '#tourb', '#lobbyt', '#bpl', '#vtg', '#clist', '[data-mx="exp"]'].filter(s => !m.querySelector(s)) }; })()""")
    run.check(f'{tag}: il Menu ≡ si apre con le 5 sezioni (Partita, Multigiocatore, Regia IA & Voce/Musica, Regole & Tour, Impostazioni & Esporta)',
              st['open'] and st['left'] == 0 and st['exp'] == 'true' and st['sec'] == SECTIONS and not st['ids'], st)
    await shot(page, f'f5-{tag}-menu')
    await page.keyboard.press('Escape')
    await page.wait_for_timeout(400)
    run.check(f'{tag}: Esc chiude il Menu ≡', await ev(page, "!document.body.classList.contains('cl') && document.querySelector('#cmenu').getAttribute('aria-expanded') === 'false'"))


async def dice_checks(page, run, tag, tap):
    await tap('#qdice')
    await page.wait_for_timeout(250)
    st = await ev(page, """(() => { const p = document.querySelector('#qdp'), r = p.getBoundingClientRect();
        return { open: !p.hidden, inside: r.left >= 0 && r.right <= innerWidth + 1 && r.top >= 0, d20: !!p.querySelector('[data-d="20"]'), dm: !!p.querySelector('[data-qroll="dm:0"]') }; })()""")
    run.check(f'{tag}: 🎲 accanto alla casella apre il Tiro rapido (d20, dadi, attacchi e danni) dentro lo schermo', st['open'] and st['inside'] and st['d20'] and st['dm'], st)
    await shot(page, f'f5-{tag}-tiro-rapido')
    await tap('#qdp [data-d="20"]')
    await page.wait_for_timeout(2600)
    await idle(page)
    run.check(f'{tag}: d20 lanciato dalla Storia e scritto in cronaca; il pannello si chiude',
              'd20 (tiro libero)' in await ev(page, LAST) and await ev(page, "document.querySelector('#qdp').hidden"), await ev(page, LAST))
    await tap('#qdice')
    await page.wait_for_timeout(250)
    await tap('#qdp [data-qroll="dm:0"]')
    await page.wait_for_timeout(2600)
    await idle(page)
    run.check(f'{tag}: danni dell\'arma tirati al volo dalla Storia', 'Danni con' in await ev(page, LAST), await ev(page, LAST))


async def mobile_run(pw, run):
    browser, ctx, page = await setup(pw, run, [FIGHT], viewport=(390, 844), touch=True)
    tap = page.tap
    await quick(page, 'ombra')
    await page.wait_for_timeout(300)
    await common_checks(page, run, 'telefono')
    log = await ev(page, LOG)
    run.check('telefono: la Storia occupa almeno il 70% dell\'altezza (fuori dallo scontro)', log['pct'] >= 70, log)
    st = await ev(page, "({ opt: !!document.querySelector('#log .m.dm .rlw #opt'), rg: !!document.querySelector('#log .m.dm .rlw #rg'), aux: getComputedStyle(document.querySelector('.aux')).display })")
    run.check('telefono: «✦ Opzioni» e «↻ Rigenera» nell\'angolo dell\'ultimo messaggio del Narratore, la riga sotto la casella sparisce',
              st['opt'] and st['rg'] and st['aux'] == 'none', st)
    chips = await ev(page, CHIPS)
    run.check('telefono: chip delle Azioni Rapide tutte nello schermo e senza testo tagliato', chips and all(c['right'] <= c['vw'] and c['left'] >= 0 and not c['cut'] for c in chips), chips)
    await shot(page, 'f5-telefono-storia')
    await menu_checks(page, run, 'telefono')
    await dice_checks(page, run, 'telefono', tap)
    # i badge PF/CA aprono la scheda
    await tap('#sbt')
    await page.wait_for_timeout(450)
    run.check('telefono: i badge PF/CA aprono la scheda «Eroe»', await ev(page, "Cronache.UI.mobileSection() === 'eroe'"))
    st = await ev(page, """(() => { const m = document.querySelector('#mini');
        return { cards: [...m.querySelectorAll('.hc')].length, pic: !!m.querySelector('.hcid .hpt svg'), hp: !!m.querySelector('.hcid .hpv .hp #hpb'),
                 quick: ['-1', '1'].every(v => m.querySelector(`.hcid [data-hpd="${v}"]`)), rest: !!m.querySelector('.hcid [data-rest="short"]') && !!m.querySelector('.hcid [data-rest="long"]'),
                 boxes: m.querySelectorAll('.hcpar .g6 .gb').length, skills: m.querySelectorAll('.hcpar .gb [data-qroll^="sk:"]').length,
                 ts: m.querySelectorAll('.hcpar .gb [data-qroll^="ts:"]').length, arms: m.querySelectorAll('.hcact .hw [data-qroll^="at:"]').length }; })()""")
    run.check('scheda a card: Identità & Vita (ritratto, barra PF, −1/+1, riposi), 6 caratteristiche con TS e abilità, armi',
              st['cards'] >= 3 and st['pic'] and st['hp'] and st['quick'] and st['rest'] and st['boxes'] == 6 and st['skills'] == 18 and st['ts'] == 6 and st['arms'] >= 1, st)
    small = await ev(page, """[...document.querySelectorAll('#mini .hc button:not(.dot)')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.height && !e.closest('[hidden]'); })
        .filter(e => { const r = e.getBoundingClientRect(); return r.width < 43.5 || r.height < 43.5; }).map(e => (e.dataset.qroll || e.className) + ' ' + Math.round(e.getBoundingClientRect().height))""")
    run.check('scheda a card: ogni comando ha un target da almeno 44×44px', not small, small)
    await tap('#mini .hcact [data-qroll="at:0"]')
    await page.wait_for_timeout(2600)
    await idle(page)
    run.check('scheda a card: un tocco sull\'arma tira l\'attacco e lo scrive in cronaca', 'Attacco con' in await ev(page, LAST), await ev(page, LAST))
    await shot(page, 'f5-telefono-eroe')
    await tap('#mtab [data-mt="storia"]')
    await page.wait_for_timeout(400)
    # scontro
    await roll_initiative(page)
    await ev(page, 'Cronache.UI.Drawer.close()')
    await page.wait_for_timeout(450)
    st = await ev(page, """(() => { const b = document.querySelector('#cbn'), r = b.querySelector('.cbr').getBoundingClientRect();
        return { live: Cronache.Engine.combatLive(), shown: !b.hidden, h: Math.round(r.height), txt: b.querySelector('.cbt').textContent,
                 map: !!b.querySelector('[data-vsmap]'), end: !!b.querySelector('[data-endturn]'), tog: !!b.querySelector('[data-cbx]'), boxes: document.querySelectorAll('#vsb, #log ~ .bar #cbn').length }; })()""")
    run.check('scontro: un\'unica barra tattica compatta (~44px) «⚔️ R1 • Turno di …» con 🗺️ Mappa, Fine turno e ▾',
              st['live'] and st['shown'] and st['h'] <= 52 and 'R1' in st['txt'] and 'Turno di' in st['txt'] and st['map'] and st['end'] and st['tog'] and st['boxes'] == 0, st)
    top = await ev(page, TOP)
    log = await ev(page, LOG)
    run.check('telefono: durante lo scontro la cronaca resta almeno al 60% dell\'altezza e l\'intestazione su una riga', log['pct'] >= 60 and top['h'] <= 64, [log, top['h']])
    chips = await ev(page, CHIPS)
    run.check('scontro: chip intere e senza doppioni di «Fine turno»', chips and all(c['right'] <= c['vw'] and not c['cut'] for c in chips) and not any(c['t'] == 'Fine turno' for c in chips), chips)
    await shot(page, 'f5-telefono-scontro')
    await tap('#cbn [data-cbx]')
    await page.wait_for_timeout(250)
    st = await ev(page, "({ open: document.querySelector('#cbn').classList.contains('open'), order: document.querySelectorAll('#cbn .cbo li').length, rx: !!document.querySelector('#cbn .cbx [data-rx]'), end: !!document.querySelector('#cbn .cbx [data-cbend]') })")
    run.check('▾ espande ordine d\'iniziativa, Reazione e Chiudi scontro', st['open'] and st['order'] >= 1 and st['rx'] and st['end'], st)
    await tap('#cbn [data-cbx]')
    await page.wait_for_timeout(250)
    # mappa dalla barra dello scontro: barra d'iniziativa orizzontale in cima
    await tap('#cbn [data-vsmap]')
    await page.wait_for_timeout(500)
    st = await ev(page, """(() => { const s = document.querySelector('#minit'), r = s.getBoundingClientRect(), box = document.querySelector('#mbox').getBoundingClientRect();
        return { sec: Cronache.UI.mobileSection(), shown: !s.hidden && getComputedStyle(s).display === 'flex', on: !!s.querySelector('li.on'), end: !!s.querySelector('[data-endturn]'),
                 h: Math.round(r.height), above: r.bottom <= box.top + 1, grid: Math.round(box.width) }; })()""")
    run.check('telefono: «🗺️ Mappa» apre la scheda Mappa con la barra d\'iniziativa orizzontale (turno in corso e Fine turno) sopra la griglia',
              st['sec'] == 'mappa' and st['shown'] and st['on'] and st['end'] and st['h'] <= 56 and st['above'] and st['grid'] >= 300, st)
    await shot(page, 'f5-telefono-mappa')
    turn = await ev(page, 'Cronache.Core.game.combat.round + ":" + Cronache.Core.game.combat.turnIdx')
    await tap('#minit [data-endturn]')
    await page.wait_for_timeout(800)
    await idle(page)
    run.check('«Fine turno» dalla barra della mappa chiude il turno', await ev(page, "Cronache.Core.game.log.some(e => / termina il turno\\.$/.test(e.t))")
              or await ev(page, 'Cronache.Core.game.combat.round + ":" + Cronache.Core.game.combat.turnIdx') != turn)
    sw = await ev(page, 'document.documentElement.scrollWidth')
    run.check('telefono: nessuno scorrimento orizzontale', sw <= 390, sw)
    await browser.close()


async def desktop_run(pw, run):
    browser, ctx, page = await setup(pw, run, [FIGHT], viewport=(1440, 900))
    async def tap(sel): await page.click(sel)
    await quick(page, 'mistico')
    await page.wait_for_timeout(300)
    top = await common_checks(page, run, 'desktop')
    run.check('desktop: selettore compatto Storia | Tavolo nell\'intestazione', 'seg vseg' in top['kids'] and await visible(page, '#vstory') and await visible(page, '#vfull'), top['kids'])
    log = await ev(page, LOG)
    run.check('desktop: cronaca ampia (almeno il 60% dell\'altezza)', log['pct'] >= 60, log)
    chips = await ev(page, CHIPS)
    run.check('desktop: chip delle Azioni Rapide intere e dentro lo schermo', chips and all(c['right'] <= c['vw'] and not c['cut'] for c in chips), chips)
    await shot(page, 'f5-desktop-storia')
    await menu_checks(page, run, 'desktop')
    await dice_checks(page, run, 'desktop', tap)
    await page.click('#sbt')
    await page.wait_for_timeout(250)
    run.check('desktop: i badge PF/CA portano alla scheda nella barra laterale', await ev(page, "document.querySelector('.tabs [data-t=\"a\"]').getAttribute('aria-selected') === 'true'") and await visible(page, '#mini .hcid'))
    await page.click('#mini [data-qroll="sk:atletica"]')
    await page.wait_for_timeout(2600)
    await idle(page)
    run.check('desktop: un clic su un\'abilità della card tira la prova', 'Prova di Atletica (tiro libero)' in await ev(page, LAST), await ev(page, LAST))
    await roll_initiative(page)
    st = await ev(page, "({ live: Cronache.Engine.combatLive(), h: Math.round(document.querySelector('#cbn .cbr').getBoundingClientRect().height), maps: document.querySelectorAll('[data-vsmap]').length })")
    log = await ev(page, LOG)
    top = await ev(page, TOP)
    run.check('desktop: durante lo scontro barra tattica compatta, cronaca ≥ 60% e intestazione su una riga',
              st['live'] and st['h'] <= 52 and st['maps'] == 1 and log['pct'] >= 60 and top['h'] <= 64 and top['oneRow'], [st, log, top['h']])
    await shot(page, 'f5-desktop-scontro')
    await page.click('#cbn [data-vsmap]')
    await page.wait_for_timeout(400)
    run.check('desktop: «🗺️ Mappa» apre la mappa tattica nella barra laterale (la barra d\'iniziativa della mappa è solo per telefono)',
              await ev(page, "document.querySelector('.tabs [data-t=\"m\"]').getAttribute('aria-selected') === 'true'") and await visible(page, '#mbox') and not await visible(page, '#minit'))
    await browser.close()


SCENARIOS = (('mobile', mobile_run), ('desktop', desktop_run))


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
    print(f"Fase 5: {ok}/{len(out['controlli'])} controlli superati, {len(out['errori'])} errori")
    if os.environ.get('AUDIT_VERBOSE'):
        for c in out['controlli']: print('  ', 'OK ' if c['ok'] else 'KO ', c['controllo'], c.get('dettaglio', ''))
    for e in out['errori']: print('  -', e)
    sys.exit(1 if out['errori'] else 0)

if __name__ == '__main__': asyncio.run(main())

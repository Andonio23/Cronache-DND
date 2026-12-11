#!/usr/bin/env python3
"""Simulazione headless della barra laterale ridimensionabile via file:// (Chromium, nessuna rete reale).
Verifica: maniglia lungo il bordo sinistro di <aside> (cursor col-resize, user-select disattivato solo mentre si
trascina); limiti (minimo 300px con le 5 schede leggibili, massimo 75vw e comunque almeno 320px alla chat, senza
traboccamenti); doppio clic per la larghezza predefinita; pulsante compatta/espansa; tastiera; mappa tattica che si
adatta mentre si trascina (canvas senza distorsioni, riquadro ricalcolato, pedina ancora selezionata); convivenza con
la vista espansa della mappa; persistenza in localStorage applicata prima che la partita sia mostrata; sotto gli
860px nessun ridimensionamento. Nessun errore in console.
uso: python -I runtime_aside.py <index_progetto.html> <out.json> [cartella_screenshot]
"""
import json, os, sys, asyncio, tempfile
if os.path.isdir('/opt/pw-browsers'): os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH', '/opt/pw-browsers')
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from runtime_play import CAMPAIGN
import runtime_fase1
from runtime_fase1 import Run, setup, start_campaign

PROJ, OUT = sys.argv[1], sys.argv[2]
KEY = 'cronache_aside_width'
# registra la larghezza già impostata nell'istante in cui l'app lascia lo stato iniziale (niente sfarfallio)
FIRST_VIEW = r"""(() => { new MutationObserver((_, obs) => {
  if (!document.body || document.body.dataset.v === 'boot') return;
  window.__asideAtFirstView = document.documentElement.style.getPropertyValue('--aside-w'); obs.disconnect();
}).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-v'] }); })();"""

async def ev(page, js):
    return await page.evaluate(js)

async def shot(page, name):
    await runtime_fase1.shot(page, name)

async def width(page, sel='aside'):
    return await ev(page, f"document.querySelector({json.dumps(sel)}).getBoundingClientRect().width")

async def stored(page):
    return await ev(page, f"localStorage.getItem('{KEY}')")

async def shown(page, sel):
    return await ev(page, f"(e => !!e && getComputedStyle(e).display !== 'none')(document.querySelector({json.dumps(sel)}))")

async def grab(page):
    """punto della maniglia da cui iniziare il trascinamento"""
    r = await ev(page, "(r => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 }))(document.querySelector('#asplit').getBoundingClientRect())")
    return r['x'], r['y']

async def drag_to_width(page, target, release=True):
    x, y = await grab(page)
    w = await width(page)
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x - (target - w), y, steps=8)
    if release:
        await page.mouse.up()
    await page.wait_for_timeout(300)

async def map_fit(page):
    # prima la geometria così com'è (nessun aiuto dal test), poi l'elenco ridisegnato per leggere la selezione vera
    fit = await ev(page, """(() => { const m = Cronache.Core.game.map, box = document.querySelector('#mbox'), c = document.querySelector('#mcv'),
        r = c.getBoundingClientRect(), dpr = Math.min(2.5, devicePixelRatio || 1), a = Cronache.UI.mapCellCenter(0, 0), b = Cronache.UI.mapCellCenter(m.w - 1, m.h - 1),
        inside = p => p.x > r.left && p.x < r.right && p.y > r.top && p.y < r.bottom;
        return { w: box.clientWidth, h: box.clientHeight, sharp: c.width === Math.round(box.clientWidth * dpr) && c.height === Math.round(box.clientHeight * dpr),
        whole: inside(a) && inside(b), cell: Cronache.UI.mapCellCenter(1, 0).x - a.x }; })()""")
    await ev(page, "document.activeElement?.closest('#mtoks') && document.activeElement.blur(); Cronache.UI.renderMap()")
    await page.wait_for_timeout(100)
    fit['sel'] = await ev(page, "!!document.querySelector('#mtoks .mtk.on')")
    return fit

async def main_overflow(page):
    """elementi della colonna chat che escono dal suo bordo destro"""
    return await ev(page, """(() => { const m = document.querySelector('main'), r = m.getBoundingClientRect();
        return [...m.querySelectorAll('.top button, .top h2, .bar textarea, .bar button, #log')]
          .filter(e => e.getClientRects().length && e.getBoundingClientRect().right > r.right + 1).map(e => e.id || e.className || e.tagName); })()""")

async def desktop_run(pw, campaign_file, run):
    browser, ctx, page = await setup(pw, run, [], FIRST_VIEW)
    await start_campaign(page, campaign_file)

    info = await ev(page, """(() => { const s = document.querySelector('#asplit'), a = document.querySelector('aside');
        if (!s) return null; const sr = s.getBoundingClientRect(), ar = a.getBoundingClientRect();
        return { role: s.getAttribute('role'), cursor: getComputedStyle(s).cursor, left: sr.left - ar.left, h: sr.height - ar.height, w: sr.width,
          top: document.elementFromPoint(sr.left + sr.width / 2, sr.top + sr.height / 2) === s }; })()""")
    run.check('maniglia lungo il bordo sinistro, a tutta altezza e con cursor col-resize',
              info and info['role'] == 'separator' and info['cursor'] == 'col-resize' and abs(info['left']) <= 3 and abs(info['h']) <= 2 and info['top'], info)
    run.check('larghezza predefinita 340px senza preferenze salvate', abs(await width(page) - 340) < 1 and await stored(page) is None, await width(page))

    wrap = "getComputedStyle(document.querySelector('.top')).flexWrap"
    run.check('a larghezza predefinita la barra superiore della chat resta com\'era (nessun a capo)', await ev(page, wrap) == 'nowrap', await ev(page, wrap))

    # mappa tattica con una pedina selezionata
    await page.click('[data-t="m"]')
    await page.wait_for_timeout(200)
    await page.click('#mnew')
    await page.wait_for_timeout(500)
    await page.click('#mtoks [data-msel]')
    await page.wait_for_timeout(200)
    before = await map_fit(page)

    sel_before = await ev(page, "getComputedStyle(document.querySelector('#log')).userSelect")
    await drag_to_width(page, 600, release=False)
    during = await ev(page, "({ log: getComputedStyle(document.querySelector('#log')).userSelect, cur: getComputedStyle(document.querySelector('#log')).cursor })")
    live = await width(page)
    mid = await map_fit(page)
    stored_mid = await stored(page)
    await page.mouse.up()
    await page.wait_for_timeout(200)
    after = await ev(page, "getComputedStyle(document.querySelector('#log')).userSelect")
    run.check('trascinando la larghezza segue il puntatore', abs(live - 600) < 2, live)
    run.check('user-select: none e cursore col-resize solo mentre si trascina',
              sel_before != 'none' and during['log'] == 'none' and during['cur'] == 'col-resize' and after != 'none', [sel_before, during, after])
    run.check('mappa adattata già durante il trascinamento: canvas nitido, riquadro più grande, tutta visibile',
              mid['sharp'] and mid['whole'] and mid['w'] > before['w'] + 200 and mid['h'] > before['h'] + 50 and mid['cell'] > before['cell'] * 1.2, [before, mid])
    run.check('il ridimensionamento non deseleziona la pedina', before['sel'] and mid['sel'], [before, mid])
    run.check('larghezza salvata al rilascio', stored_mid is None and await stored(page) == '600', [stored_mid, await stored(page)])
    await shot(page, 'as-01-mappa-larga')

    # un semplice clic non cambia nulla
    x, y = await grab(page)
    await page.mouse.click(x, y)
    await page.wait_for_timeout(150)
    run.check('un clic senza trascinare non cambia la larghezza', abs(await width(page) - 600) < 2 and await stored(page) == '600')

    await drag_to_width(page, 100)
    cut = await ev(page, "[...document.querySelectorAll('.tabs button')].filter(b => b.getClientRects().length && b.scrollWidth > b.clientWidth).map(b => b.textContent)")
    tabs = await ev(page, "[...document.querySelectorAll('.tabs button[data-t]')].filter(b => b.getClientRects().length).length")
    run.check('larghezza minima 300px', abs(await width(page) - 300) < 1 and await stored(page) == '300', await width(page))
    run.check('a 300px le 5 schede (Master compresa) restano leggibili', tabs == 5 and not cut, [tabs, cut])
    fit = await map_fit(page)
    run.check('a 300px la mappa resta nitida e intera', fit['sharp'] and fit['whole'], fit)
    await shot(page, 'as-02-minima')

    await drag_to_width(page, 2000)
    w, m = await width(page), await width(page, 'main')
    over = await main_overflow(page)
    run.check('larghezza massima 75vw con almeno 320px alla chat', abs(w - 1366 * 0.75) < 2 and m >= 320, [w, m])
    run.check('alla larghezza massima nulla esce dalla colonna chat', not over, over)
    await shot(page, 'as-03-massima')
    saved_max = await stored(page)

    await page.set_viewport_size({'width': 900, 'height': 800})
    await page.wait_for_timeout(400)
    w, m = await width(page), await width(page, 'main')
    over = await main_overflow(page)
    run.check('finestra più stretta: la barra si limita da sola e la chat conserva 320px', abs(w - 580) < 2 and m >= 319.5, [w, m])
    run.check('a 900px con la barra al massimo la chat non trabocca', not over, over)
    run.check('la preferenza salvata non si perde restringendo la finestra', await stored(page) == saved_max, [saved_max, await stored(page)])
    await page.set_viewport_size({'width': 1366, 'height': 900})
    await page.wait_for_timeout(400)
    run.check('tornando larga la finestra torna la larghezza scelta', abs(await width(page) - 1366 * 0.75) < 2, await width(page))

    x, y = await grab(page)
    await page.mouse.dblclick(x, y)
    await page.wait_for_timeout(300)
    run.check('doppio clic: larghezza predefinita e preferenza rimossa', abs(await width(page) - 340) < 1 and await stored(page) is None, [await width(page), await stored(page)])

    # pulsante nell'intestazione
    pressed = "document.querySelector('#aswide').getAttribute('aria-pressed')"
    p0 = await ev(page, pressed)
    await page.click('#aswide')
    await page.wait_for_timeout(300)
    w1, p1, s1 = await width(page), await ev(page, pressed), await stored(page)
    fit = await map_fit(page)
    run.check('pulsante nell\'intestazione: vista espansa e salvata', p0 == 'false' and p1 == 'true' and abs(w1 - 1366 * 0.64) < 2 and s1 == str(round(1366 * 0.64)), [w1, p1, s1])
    run.check('vista espansa dal pulsante: mappa nitida e intera', fit['sharp'] and fit['whole'], fit)
    await page.click('#aswide')
    await page.wait_for_timeout(300)
    run.check('secondo clic: ritorno alla larghezza predefinita', abs(await width(page) - 340) < 1 and await ev(page, pressed) == 'false' and await stored(page) is None, await width(page))

    # tastiera
    await page.focus('#asplit')
    await page.keyboard.press('ArrowLeft')
    await page.wait_for_timeout(150)
    k1 = await width(page)
    await page.keyboard.press('End')
    await page.wait_for_timeout(150)
    k2 = await width(page)
    await page.keyboard.press('Home')
    await page.wait_for_timeout(150)
    k3 = await width(page)
    now = await ev(page, "+document.querySelector('#asplit').getAttribute('aria-valuenow')")
    run.check('tastiera: frecce, Fine e Inizio con aria-valuenow aggiornato', abs(k1 - 356) < 1 and abs(k2 - 1366 * 0.75) < 2 and abs(k3 - 300) < 1 and now == 300, [k1, k2, k3, now])

    # vista espansa della mappa (⤢) e maniglia
    mapx = "document.body.classList.contains('mapx')"
    await drag_to_width(page, 1000)
    await page.click('#mexp')
    await page.wait_for_timeout(400)
    run.check('«Espandi la mappa» non restringe una barra già più larga', await ev(page, mapx) and abs(await width(page) - 1000) < 2, await width(page))
    await page.click('#mexp')
    x, y = await grab(page)
    await page.mouse.dblclick(x, y)
    await page.click('#mexp')
    await page.wait_for_timeout(400)
    await drag_to_width(page, 500)
    run.check('trascinare con la mappa espansa: comanda la maniglia', not await ev(page, mapx) and abs(await width(page) - 500) < 2, await width(page))
    await page.click('#mexp')
    await page.wait_for_timeout(400)
    await page.click('#aswide')
    await page.wait_for_timeout(400)
    run.check('il pulsante compatta chiude anche la vista espansa della mappa', not await ev(page, mapx) and abs(await width(page) - 340) < 1, await width(page))

    # persistenza dopo il ricaricamento
    await drag_to_width(page, 520)
    await page.reload(wait_until='load')
    await page.wait_for_timeout(1200)
    first = await ev(page, 'window.__asideAtFirstView')
    run.check('larghezza applicata prima che l\'app mostri qualcosa', first == '520px', first)
    await ev(page, "document.querySelector('#cont')?.click()")
    await page.wait_for_timeout(600)
    run.check('larghezza ripristinata dopo il ricaricamento', abs(await width(page) - 520) < 1, await width(page))

    await ev(page, f"localStorage.setItem('{KEY}', 'boh')")
    await page.reload(wait_until='load')
    await page.wait_for_timeout(1200)
    await ev(page, "document.querySelector('#cont')?.click()")
    await page.wait_for_timeout(600)
    run.check('valore salvato non valido: larghezza predefinita', abs(await width(page) - 340) < 1, await width(page))

    # sotto gli 860px: nessun ridimensionamento, il cassetto resta com'era
    await ev(page, f"localStorage.setItem('{KEY}', '900')")
    await page.set_viewport_size({'width': 390, 'height': 844})
    await page.reload(wait_until='load')
    await page.wait_for_timeout(1200)
    await ev(page, "document.querySelector('#cont')?.click()")
    await page.wait_for_timeout(600)
    await page.click('#sbt')
    await page.wait_for_timeout(500)
    st = await ev(page, "(() => { const a = document.querySelector('aside').getBoundingClientRect(); return { w: a.width, right: a.right, m: document.querySelector('main').getBoundingClientRect().width, sw: document.documentElement.scrollWidth }; })()")
    run.check('mobile: maniglia e pulsante assenti', not await shown(page, '#asplit') and not await shown(page, '#aswide'))
    run.check('mobile: cassetto e chat come prima, la preferenza desktop è ignorata',
              abs(st['w'] - min(370, 390 * 0.94)) < 1 and abs(st['right'] - 390) < 1 and abs(st['m'] - 390) < 1 and st['sw'] <= 390, st)
    await shot(page, 'as-04-mobile')

    audit = await ev(page, 'window.__audit.errors')
    run.check('nessun errore di pagina (compresi i cicli di ResizeObserver)', not audit, audit)
    await browser.close()

async def main():
    tmp = tempfile.mkdtemp(prefix='aside-')
    campaign = json.loads(json.dumps(CAMPAIGN))
    campaign['regia'] = 'human_master'
    campaign_file = os.path.join(tmp, 'campagna.json')
    json.dump(campaign, open(campaign_file, 'w', encoding='utf-8'), ensure_ascii=False)
    runtime_fase1.SHOTS = sys.argv[3] if len(sys.argv) > 3 else None
    run = Run('barra laterale')
    async with async_playwright() as pw:
        try:
            await desktop_run(pw, campaign_file, run)
        except Exception as e:
            run.errors.append(f'barra laterale: simulazione interrotta: {type(e).__name__}: {str(e).splitlines()[0][:300]}')
    out = {'controlli': run.checks, 'errori': run.errors}
    json.dump(out, open(OUT, 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    ok = sum(c['ok'] for c in out['controlli'])
    print(f"Barra laterale: {ok}/{len(out['controlli'])} controlli superati, {len(out['errori'])} errori")
    if os.environ.get('AUDIT_VERBOSE'):
        for c in out['controlli']: print('  ', 'OK ' if c['ok'] else 'KO ', c['controllo'], c.get('dettaglio', ''))
    for e in out['errori']: print('  -', e)
    sys.exit(1 if out['errori'] else 0)

if __name__ == '__main__': asyncio.run(main())

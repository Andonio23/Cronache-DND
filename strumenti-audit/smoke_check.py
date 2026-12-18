#!/usr/bin/env python3
"""Test rapido di GRIMORIO (obiettivo: meno di ~30 secondi) per i micro-interventi intermedi.
La verifica completa resta `python strumenti-audit/audit_progetto.py` (fine milestone / prima di una beta al tavolo).

Controlli:
  1. `python Cronache-DND/verifica.py` termina con codice 0;
  2. una sola sessione Chromium headless via file:// (stesse convenzioni di runtime_*.py: nessuna rete reale, casualità
     fissata, nessun provider IA, quindi risponde il Narratore offline):
     - Home senza errori di console né pageerror (si ignorano solo i font remoti bloccati offline);
     - marchio GRIMORIO e i 4 portali della Taverna;
     - Avventura Rapida con un archetipo;
     - un'azione inviata in cronaca e un d20 dal 🎲 Tiro rapido;
     - Menu ≡ aperto e chiuso;
     - a 390×844 nessuno sbordo orizzontale (scrollWidth <= innerWidth), in partita e sulla Home;
  3. `git status --porcelain` identico prima e dopo (nessun file temporaneo lasciato nel repository);
  4. tempo totale stampato in fondo.

uso (dalla radice del repository):  python strumenti-audit/smoke_check.py
Codice di uscita 0 solo con 0 errori. Non scrive file: niente report, niente screenshot, niente __pycache__.
"""
import asyncio, os, shutil, subprocess, sys, time

sys.dont_write_bytecode = True
if os.name == 'nt' and not sys.flags.utf8_mode:
    # come audit_progetto.py: su Windows si rilancia in modalità UTF-8 per stampare ≡, 🎲, «»
    sys.exit(subprocess.call([sys.executable, '-X', 'utf8', '-B'] + sys.argv))
if os.path.isdir('/opt/pw-browsers'): os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH', '/opt/pw-browsers')

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
APP = os.path.join(REPO, 'Cronache-DND')
INDEX = os.path.join(APP, 'index.html')

# casualità fissata (come runtime_play.SEED) senza alcuna chiave API: partita completamente offline
SEED = r"""
(() => {
  const gen = seed => { let s = seed; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s; }; };
  const rndMath = gen(987654321), rnd = gen(123456789);
  Math.random = () => rndMath() / 4294967296;
  crypto.getRandomValues = arr => { for (let i = 0; i < arr.length; i++) arr[i] = rnd() & (arr.BYTES_PER_ELEMENT === 1 ? 255 : arr.BYTES_PER_ELEMENT === 2 ? 65535 : 0xffffffff); return arr; };
  try { localStorage.setItem('cr_voce', JSON.stringify({ on: false })); } catch (e) {}
})();
"""
# avvisi attesi offline: i font di Google bloccati dal test (la pagina ripiega sui font di sistema)
OFFLINE_NOISE = ('fonts.googleapis', 'fonts.gstatic', 'Failed to load resource', 'net::ERR_')
LAST = "(Cronache.Core.game.log.at(-1) || {}).t || ''"
OVERFLOW = "document.documentElement.scrollWidth - innerWidth"

errors, checks = [], []


def check(label, ok, detail=''):
    checks.append((label, bool(ok)))
    print(('  OK  ' if ok else '  KO  ') + label + ('' if ok or detail in ('', None) else f'  ({str(detail)[:240]})'))
    if not ok: errors.append(label)


def git_status():
    if not shutil.which('git'): return None
    res = subprocess.run(['git', 'status', '--porcelain', '--untracked-files=all'], cwd=REPO, capture_output=True, text=True, encoding='utf-8')
    return res.stdout if res.returncode == 0 else None


def run_verifica():
    t = time.perf_counter()
    res = subprocess.run([sys.executable, '-X', 'utf8', '-B', os.path.join(APP, 'verifica.py')], cwd=REPO, capture_output=True, text=True, encoding='utf-8', errors='replace')
    tail = [l for l in res.stdout.strip().splitlines() if l.strip()][-1:] or ['']
    check(f'verifica.py: codice di uscita 0 ({time.perf_counter() - t:.1f}s)', res.returncode == 0, (res.stdout + res.stderr)[-600:] if res.returncode else tail[0])


async def poll(page, js, timeout=8000, step=100):
    """attende una condizione senza wait_for_function con stringa (la CSP vieta eval)"""
    end = time.perf_counter() + timeout / 1000
    while time.perf_counter() < end:
        try:
            if await page.evaluate(js): return True
        except Exception:
            pass
        await page.wait_for_timeout(step)
    return False


async def idle(page):
    return await poll(page, "!Cronache.UI.busy && !Cronache.Engine.rolling && !document.querySelector('#go').classList.contains('stop')", 12000, 120)


async def browser_session():
    from playwright.async_api import async_playwright
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(args=['--allow-file-access-from-files'])
        try:
            ctx = await browser.new_context(viewport={'width': 1280, 'height': 900}, reduced_motion='reduce')
            page = await ctx.new_page()
            console = []
            page.on('console', lambda m: console.append(f'console.{m.type}: {m.text}') if m.type == 'error' and not any(n in m.text for n in OFFLINE_NOISE) else None)
            page.on('pageerror', lambda e: console.append(f'pageerror {e.name}: {e.message}'))
            external = []

            async def offline(route):
                external.append(route.request.url)
                await route.abort('internetdisconnected')
            # nessuna rete reale: ogni richiesta che non è un file locale viene bloccata e annotata
            await ctx.route(lambda url: not url.startswith(('file:', 'data:', 'blob:')), offline)
            await ctx.add_init_script(SEED)
            await page.goto('file:///' + INDEX.replace(os.sep, '/').lstrip('/'), wait_until='load')
            await poll(page, "document.body.dataset.v === 'home' && !!window.Cronache && !!Cronache.UI", 6000)

            # Home: marchio e portali
            st = await page.evaluate("""({ v: document.body.dataset.v, title: document.title, h1: (document.querySelector('#home h1') || {}).textContent,
                brand: Cronache.Core.APP_BRAND && Cronache.Core.APP_BRAND.name,
                paths: [...document.querySelectorAll('.paths [role=tab]')].map(t => t.id) })""")
            check('Home caricata senza errori di console né pageerror', st['v'] == 'home' and not console, console[:3])
            check('marchio GRIMORIO (titolo, intestazione, APP_BRAND)', st['title'] == 'GRIMORIO' and st['h1'] == 'GRIMORIO' and st['brand'] == 'GRIMORIO', st)
            check('4 portali iniziali (#ptq, #pts, #ptc, #ptm)', st['paths'] == ['ptq', 'pts', 'ptc', 'ptm'], st['paths'])

            # Avventura Rapida
            await page.click('#ptq')
            arch = await page.evaluate("(document.querySelector('#archg [data-arch]') || {dataset: {}}).dataset.arch || ''")
            await page.click(f'#archg [data-arch="{arch}"]')
            await page.click('#qgo')
            ok = await poll(page, "document.body.dataset.v === 'play' && Cronache.Core.game && Cronache.Core.game.log.length > 0", 6000)
            if await page.evaluate("(Cronache.UI.tourStep ?? -1) >= 0"):
                await page.click('#tourskip')
            await idle(page)
            st = await page.evaluate("({ v: document.body.dataset.v, rapida: Cronache.Core.game.cfg.rapida, pg: (Cronache.Core.currentPg() || {}).nome, log: Cronache.Core.game.log.length })")
            check(f'Avventura Rapida avviata con l\'archetipo «{arch}»', ok and st['rapida'] == arch and st['pg'] and st['log'] > 0, st)

            # azione in cronaca (Narratore offline)
            before = await page.evaluate('Cronache.Core.game.log.length')
            await page.fill('#in', 'Mi guardo intorno con attenzione.')
            await page.click('#go')
            await poll(page, f"Cronache.Core.game.log.length > {before} + 1", 8000)
            await idle(page)
            st = await page.evaluate(f"(() => {{ const l = Cronache.Core.game.log.slice({before}); return {{ roles: l.map(e => e.r), pg: l.some(e => e.r === 'pg' && /guardo intorno/.test(e.t)), dm: l.some(e => e.r === 'dm' && e.t.length > 10), dom: document.querySelectorAll('#log .m').length }}; }})()")
            check('azione inviata in cronaca e risposta del Narratore offline', st['pg'] and st['dm'] and st['dom'] > 0, st)

            # tiro di dado dal 🎲
            await page.click('#qdice')
            await poll(page, "!document.querySelector('#qdp').hidden", 2000)
            await page.click('#qdp [data-d="20"]')
            ok = await poll(page, f"/d20 \\(tiro libero\\)/.test({LAST}) && !Cronache.Engine.rolling", 8000)
            await idle(page)
            check('d20 dal 🎲 Tiro rapido scritto in cronaca', ok, await page.evaluate(LAST))

            # Menu ≡
            await page.click('#cmenu')
            opened = await poll(page, "document.body.classList.contains('cl') && document.querySelector('#cmenu').getAttribute('aria-expanded') === 'true'", 2000)
            await page.keyboard.press('Escape')
            closed = await poll(page, "!document.body.classList.contains('cl') && document.querySelector('#cmenu').getAttribute('aria-expanded') === 'false'", 2000)
            check('Menu ≡ si apre e si chiude', opened and closed, {'aperto': opened, 'chiuso': closed})

            # telefono 390×844: nessuno sbordo orizzontale
            await page.set_viewport_size({'width': 390, 'height': 844})
            await page.wait_for_timeout(400)
            play = await page.evaluate(OVERFLOW)
            await page.evaluate("Cronache.UI.navigate('home')")
            await poll(page, "document.body.dataset.v === 'home'", 2000)
            await page.wait_for_timeout(250)
            home = await page.evaluate(OVERFLOW)
            check('390×844: nessuno sbordo orizzontale (scrollWidth <= innerWidth) in partita e sulla Home', play <= 0 and home <= 0, {'partita': play, 'home': home})

            check('nessun errore di console o pageerror durante tutta la sessione', not console, console[:5])
            fonts = [u for u in external if 'fonts.g' in u]
            other = [u for u in external if 'fonts.g' not in u]
            check('nessuna richiesta di rete in partita solo-offline (font remoti esclusi)', not other, other[:5])
            if fonts: print(f'  ..  {len(fonts)} richieste ai font remoti bloccate (attese offline)')
        finally:
            await browser.close()


def main():
    t0 = time.perf_counter()
    print('GRIMORIO — smoke check')
    before = git_status()
    print('== 1. verifica.py')
    run_verifica()
    print('== 2. sessione headless (Chromium, file://)')
    t = time.perf_counter()
    try:
        asyncio.run(asyncio.wait_for(browser_session(), 90))
    except Exception as e:
        check('sessione headless completata', False, f'{type(e).__name__}: {str(e).splitlines()[0][:300] if str(e) else ""}')
    print(f'  ..  sessione browser: {time.perf_counter() - t:.1f}s')
    print('== 3. repository pulito')
    after = git_status()
    if before is None or after is None:
        print('  ..  git non disponibile: controllo saltato')
    else:
        extra = sorted(set(after.splitlines()) - set(before.splitlines()))
        check('nessun file nuovo o modificato dal test (git status invariato)', not extra, extra[:5])
    total = time.perf_counter() - t0
    print()
    print(f'Tempo totale: {total:.1f}s')
    if errors:
        print(f'FALLITO - {len(errors)} errori su {len(checks)} controlli:')
        for e in errors: print('  -', e)
        sys.exit(1)
    print(f'SMOKE OK: {len(checks)}/{len(checks)} controlli superati, 0 errori.')


if __name__ == '__main__':
    main()

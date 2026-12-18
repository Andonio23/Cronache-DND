#!/usr/bin/env python3
"""Verifica del Micro-step 11B di GRIMORIO: versione unica, noindex, storageAdapter, Backup & Ripristino, Wake Lock.
(smoke_check.py resta snello: questo script si lancia a parte.)

Controlli (Chromium headless via file://, nessuna rete reale, nessun provider IA):
  1. <meta name="robots" content="noindex, nofollow">, Core.APP_VERSION unica (= APP_BRAND.version) e visibile nel
     Menu ≡ → Impostazioni & Esporta;
  2. campagna + personaggio di prova e false chiavi API in cr_cfg / cr_voce (anche nell'URL dell'AI locale e, per
     sbaglio, dentro le note della campagna) → «Esporta backup completo»: il JSON non contiene MAI le chiavi fittizie,
     contiene campagna, personaggio, kv (idx, cur, pgmig) e preferenze UI; nome grimorio-backup-AAAA-MM-GG.json;
  3. modifica/eliminazione locale e nuove chiavi «del dispositivo» → «Ripristina backup» con conferma: archivi identici
     al file, tema e preferenze ripristinati, chiavi API locali conservate intatte, pagina ricaricata;
  4. file corrotti o non validi (JSON rotto, formato sbagliato, schemaVersion futura, campagna danneggiata) rifiutati
     senza toccare archivi e preferenze; un errore a metà scrittura torna esattamente allo stato di prima;
  5. Wake Lock con navigator.wakeLock simulato (solo in partita, rilascio in Home e a scheda nascosta, ripresa al
     ritorno, interruttore e preferenza grimorio_wakelock) e senza l'API (nota nell'interruttore), zero errori console;
  6. 390×844: Impostazioni & Esporta senza sbordi orizzontali e con comandi ≥ 44×44 px.
  Infine: git status invariato (il file di backup scaricato sta in una cartella temporanea fuori dal repository).

uso (dalla radice del repository):  python strumenti-audit/check_fase11b.py      (codice di uscita 0 solo con 0 errori)
"""
import asyncio, json, os, re, shutil, subprocess, sys, tempfile, time

sys.dont_write_bytecode = True
if os.name == 'nt' and not sys.flags.utf8_mode:
    sys.exit(subprocess.call([sys.executable, '-X', 'utf8', '-B'] + sys.argv))
if os.path.isdir('/opt/pw-browsers'): os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH', '/opt/pw-browsers')

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
INDEX = os.path.join(REPO, 'Cronache-DND', 'index.html')
URL = 'file:///' + INDEX.replace(os.sep, '/').lstrip('/')

# casualità fissata; la voce parte spenta solo al primo avvio (cr_voce non va riscritta a ogni ricarica)
SEED = r"""
(() => {
  const gen = seed => { let s = seed; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s; }; };
  const rndMath = gen(987654321), rnd = gen(123456789);
  Math.random = () => rndMath() / 4294967296;
  crypto.getRandomValues = arr => { for (let i = 0; i < arr.length; i++) arr[i] = rnd() & (arr.BYTES_PER_ELEMENT === 1 ? 255 : arr.BYTES_PER_ELEMENT === 2 ? 65535 : 0xffffffff); return arr; };
  try { if (!localStorage.getItem('cr_voce')) localStorage.setItem('cr_voce', JSON.stringify({ on: false })); } catch (e) {}
})();
"""
# Screen Wake Lock simulato: conta richieste, rilasci e blocchi attivi
WAKE_MOCK = r"""
(() => {
  window.__wl = { requests: 0, releases: 0, active: 0 };
  const api = { request: async type => {
    __wl.requests++; __wl.active++;
    const listeners = [];
    const s = { type, released: false, addEventListener: (n, f) => { if (n === 'release') listeners.push(f); },
      release: async () => { if (!s.released) { s.released = true; __wl.releases++; __wl.active--; listeners.forEach(f => f()); } } };
    return s;
  } };
  Object.defineProperty(Navigator.prototype, 'wakeLock', { configurable: true, get: () => api });
})();
"""
WAKE_ABSENT = r"""
(() => { try { delete Navigator.prototype.wakeLock; } catch (e) {} try { Object.defineProperty(Navigator.prototype, 'wakeLock', { configurable: true, get: () => undefined }); } catch (e) {} })();
"""
OFFLINE_NOISE = ('fonts.googleapis', 'fonts.gstatic', 'Failed to load resource', 'net::ERR_')
FAKE = {
    'gemini': 'AIzaFAKE-GEMINI-11B-000111',
    'groq': 'gsk_FAKE_GROQ_11B_000222',
    'eleven': 'sk_FAKE_ELEVEN_11B_000333',
    'urlpass': 'SECRETPASS11B',
}
LOCAL = {'gemini': 'AIzaLOCAL-KEEP-11B-000999', 'eleven': 'sk_LOCAL_KEEP_ELEVEN_000888'}
DUMP = """(async () => { const S = Cronache.Core.storage; await S.idle(); const out = {};
  for (const s of ['camps', 'pgs', 'kv']) out[s] = Object.fromEntries((await S.all(s)).filter(([k]) => k !== '_probe').sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
  const p = {}; for (const k of [...Cronache.Core.Backup.PREF_KEYS, 'cr_cfg', 'cr_voce']) p[k] = localStorage.getItem(k);
  return JSON.stringify({ db: out, prefs: p }); })()"""

errors, checks = [], []


def no_ts(db):
    """l'indice delle campagne porta l'ora dell'ultimo salvataggio (ts): il confronto la ignora"""
    db = json.loads(json.dumps(db))
    for meta in db.get('kv', {}).get('idx', []) or []: meta.pop('ts', None)
    return db


def check(label, ok, detail=''):
    checks.append((label, bool(ok)))
    print(('  OK  ' if ok else '  KO  ') + label + ('' if ok or detail in ('', None) else f'  ({str(detail)[:300]})'))
    if not ok: errors.append(label)


def git_status():
    if not shutil.which('git'): return None
    res = subprocess.run(['git', 'status', '--porcelain', '--untracked-files=all'], cwd=REPO, capture_output=True, text=True, encoding='utf-8')
    return res.stdout if res.returncode == 0 else None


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


async def new_page(browser, console, init=()):
    ctx = await browser.new_context(viewport={'width': 1280, 'height': 900}, reduced_motion='reduce', accept_downloads=True)

    async def offline(route):
        await route.abort('internetdisconnected')
    await ctx.route(lambda url: not url.startswith(('file:', 'data:', 'blob:')), offline)
    await ctx.add_init_script(SEED)
    for script in init: await ctx.add_init_script(script)
    page = await ctx.new_page()
    page.on('console', lambda m: console.append(f'console.{m.type}: {m.text}') if m.type == 'error' and not any(n in m.text for n in OFFLINE_NOISE) else None)
    page.on('pageerror', lambda e: console.append(f'pageerror {e.name}: {e.message}'))
    await page.goto(URL, wait_until='load')
    await poll(page, "document.body.dataset.v === 'home' && !!window.Cronache && !!Cronache.UI && !!Cronache.UI.Toast", 6000)
    await page.wait_for_timeout(150)
    return ctx, page


async def quick_start(page):
    await page.click('#ptq')
    arch = await page.evaluate("(document.querySelector('#archg [data-arch]') || {dataset: {}}).dataset.arch || ''")
    await page.click(f'#archg [data-arch="{arch}"]')
    await page.click('#qgo')
    ok = await poll(page, "document.body.dataset.v === 'play' && Cronache.Core.game.log.length > 0", 6000)
    if await page.evaluate("(Cronache.UI.tourStep ?? -1) >= 0"):
        await page.click('#tourskip')
    await poll(page, "!Cronache.UI.busy && !Cronache.Engine.rolling", 8000)
    return ok


async def open_menu(page):
    if not await page.evaluate("document.body.classList.contains('cl')"):
        await page.click('#cmenu')
        await poll(page, "document.body.classList.contains('cl')", 2000)
    await page.evaluate("document.querySelector('#ms5').scrollIntoView({ block: 'start' })")
    await page.wait_for_timeout(150)


async def scenario_backup(browser, tmp):
    console = []
    ctx, page = await new_page(browser, console)
    try:
        # 1. noindex e versione
        st = await page.evaluate("""({ robots: [...document.querySelectorAll('meta[name=robots]')].map(m => m.getAttribute('content')),
            v: Cronache.Core.APP_VERSION, bv: Cronache.Core.APP_BRAND.version })""")
        check('meta robots «noindex, nofollow» presente una sola volta', st['robots'] == ['noindex, nofollow'], st['robots'])
        check(f'costante di versione unica Core.APP_VERSION = APP_BRAND.version («{st["v"]}»)',
              isinstance(st['v'], str) and st['v'] == st['bv'] and re.match(r'^\d+\.\d+\.\d+(-[\w.]+)?$', st['v'] or ''), st)
        version = st['v']

        # 2. campagna, personaggio, preferenze e chiavi fittizie
        check('Avventura Rapida avviata (campagna di prova)', await quick_start(page))
        await page.evaluate(f"""(() => {{ const C = Cronache.Core;
            const pg = C.clone(C.currentPg()); pg.id = C.newId(); pg.nome = 'Eroe di Prova Backup'; C.roster.push(pg); C.saveRoster();
            C.providers[0].key = '{FAKE['gemini']}'; C.providers[1].key = '{FAKE['groq']}';
            const loc = C.providers.find(p => p.custom); loc.url = 'http://user:{FAKE['urlpass']}@localhost:1234/v1';
            C.game.notes = 'Promemoria incollato per sbaglio: {FAKE['groq']}';
            C.save(); }})()""")
        await page.evaluate(f"""(() => {{ const v = JSON.parse(localStorage.getItem('cr_voce') || '{{}}'); v.elKey = '{FAKE['eleven']}'; v.elVoice = 'voce-prova'; v.rate = 1.35;
            localStorage.setItem('cr_voce', JSON.stringify(v)); }})()""")
        await open_menu(page)
        await page.evaluate("document.querySelector('[data-theme-preset=\"gothic\"]').click()")
        await page.click('#d3dt')
        await page.click('#wlt')
        await page.evaluate("Cronache.Core.store.set('cronache_tour', '1')")
        await page.evaluate("sessionStorage.setItem('cronache_lobby', JSON.stringify({ role: 'host', code: 'CRONACHE-TEST' }))")
        info = await page.evaluate("""(async () => { await Cronache.Core.storage.idle(); return { id: Cronache.Core.game.id, log: Cronache.Core.game.log.length,
            pg: Cronache.Core.roster.find(p => p.nome === 'Eroe di Prova Backup').id, tema: localStorage.getItem('cronache_tema'),
            dadi: localStorage.getItem('grimorio_dadi3d'), wl: localStorage.getItem('grimorio_wakelock'),
            key0: JSON.parse(localStorage.getItem('cr_cfg'))[0].key }; })()""")
        check('dati di prova salvati (chiave fittizia in cr_cfg, tema gotico, dadi 3D spenti, Wake Lock spento)',
              info['key0'] == FAKE['gemini'] and 'gothic' in (info['tema'] or '') and info['dadi'] == '0' and info['wl'] == '0', info)

        # versione visibile nel Menu ≡ → Impostazioni & Esporta
        vis = await page.evaluate("""(() => { const e = document.querySelector('#appver'); const r = e.getBoundingClientRect();
            return { t: e.textContent, vis: r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden', inSec: !!e.closest('[aria-labelledby=ms5]') }; })()""")
        check('versione visibile in Menu ≡ → Impostazioni & Esporta', vis['vis'] and vis['inSec'] and ('v' + version) in vis['t'], vis)
        note = await page.evaluate("(document.querySelector('#bkp .bknote') || {}).textContent || ''")
        check('nota sulle chiavi API accanto ai pulsanti del backup', "Le chiavi API non sono incluse per sicurezza" in note and 'esportazione cifrata' in note, note)

        # 3. esportazione
        async with page.expect_download() as dl_info:
            await page.click('#bkexp')
        dl = await dl_info.value
        path = os.path.join(tmp, dl.suggested_filename)
        await dl.save_as(path)
        text = open(path, encoding='utf-8').read()
        check('nome file grimorio-backup-AAAA-MM-GG.json', re.fullmatch(r'grimorio-backup-\d{4}-\d{2}-\d{2}\.json', dl.suggested_filename), dl.suggested_filename)
        leaks = [k for k, v in FAKE.items() if v in text]
        check('il backup non contiene NESSUNA chiave API fittizia (cr_cfg, cr_voce, URL, note)', not leaks, leaks)
        data = json.loads(text)
        cfg = json.loads(data['prefs'].get('cr_cfg', '[]'))
        voce = json.loads(data['prefs'].get('cr_voce', '{}'))
        check('formato versionato (format, schemaVersion 1, appVersion, exportedAt)',
              data.get('format') == 'grimorio-backup' and data.get('schemaVersion') == 1 and data.get('appVersion') == version and re.match(r'^\d{4}-\d{2}-\d{2}T', data.get('exportedAt', '')), {k: data.get(k) for k in ('format', 'schemaVersion', 'appVersion', 'exportedAt')})
        check('db: campagna, personaggio e kv (idx, cur, pgmig)',
              info['id'] in data['db']['camps'] and info['pg'] in data['db']['pgs'] and all(k in data['db']['kv'] for k in ('idx', 'cur', 'pgmig')) and '_probe' not in data['db']['kv']
              and len(data['db']['camps'][info['id']]['log']) == info['log'], list(data['db']['kv']))
        check('preferenze UI incluse (tema, dadi 3D, tour, Wake Lock)',
              data['prefs'].get('cronache_tema') == info['tema'] and data['prefs'].get('grimorio_dadi3d') == '0' and data['prefs'].get('cronache_tour') == '1' and data['prefs'].get('grimorio_wakelock') == '0', list(data['prefs']))
        check('cr_cfg / cr_voce solo con campi non segreti (niente key / elKey, URL con credenziali tolto)',
              cfg and all(set(e) <= {'name', 'model', 'on', 'bg', 'url'} for e in cfg) and 'elKey' not in voce and voce.get('elVoice') == 'voce-prova' and voce.get('rate') == 1.35
              and not any('@' in e.get('url', '') for e in cfg), {'cfg': [sorted(e) for e in cfg][:2], 'voce': sorted(voce)})
        check('sessionStorage (cronache_lobby) mai nel backup', 'cronache_lobby' not in text and 'CRONACHE-TEST' not in text)
        check('chiave finita per sbaglio nelle note sostituita da un segnaposto', '[chiave API rimossa]' in data['db']['camps'][info['id']].get('notes', ''))

        # 4. file non validi: niente scritture
        before = await page.evaluate(DUMP)
        cases = {
            'JSON rotto': text[: len(text) // 2],
            'formato sbagliato': json.dumps({'format': 'altro', 'schemaVersion': 1}),
            'schemaVersion futura': json.dumps({**data, 'schemaVersion': 99}),
            'campagna danneggiata': json.dumps({**data, 'db': {**data['db'], 'camps': {info['id']: {'log': 'non-un-array'}}}}),
            'kv danneggiato': json.dumps({**data, 'db': {**data['db'], 'kv': {'idx': 'rotto'}}}),
            'personaggio danneggiato': json.dumps({**data, 'db': {**data['db'], 'pgs': {'!!': 3}}}),
        }
        verdicts = await page.evaluate("cases => Object.fromEntries(Object.entries(cases).map(([k, t]) => { const r = Cronache.Core.Backup.validate(t); return [k, r.ok ? 'ACCETTATO' : r.error]; }))", cases)
        check('validazione: ogni file corrotto/non valido viene rifiutato con un messaggio', all(v != 'ACCETTATO' and v for v in verdicts.values()), verdicts)
        bad = os.path.join(tmp, 'rotto.json')
        open(bad, 'w', encoding='utf-8').write(cases['JSON rotto'])
        await open_menu(page)
        await page.set_input_files('#bkfile', bad)
        shown = await poll(page, "[...document.querySelectorAll('.toast.err')].some(t => /Backup non valido/.test(t.textContent))", 4000)
        no_ask = await page.evaluate("![...document.querySelectorAll('#toasts .toast')].some(t => /SOSTITUISCE/.test(t.textContent))")
        check('«Ripristina backup» con file rotto: errore chiaro, nessuna richiesta di conferma', shown and no_ask)
        bad2 = os.path.join(tmp, 'danneggiato.json')
        open(bad2, 'w', encoding='utf-8').write(cases['campagna danneggiata'])
        await page.set_input_files('#bkfile', bad2)
        await poll(page, "[...document.querySelectorAll('.toast.err')].filter(t => /Backup non valido/.test(t.textContent)).length >= 2", 4000)
        after = await page.evaluate(DUMP)
        check('file non validi: archivi e preferenze locali intatti', before == after and not await page.evaluate('Cronache.Core.storage.frozen'))

        # errore a metà scrittura: si torna allo stato di prima
        rb = await page.evaluate("""async text => { const C = Cronache.Core, db = C.CronacheDB, orig = db.commit; let first = true;
            db.commit = async ops => { if (first) { first = false; await orig(ops.slice(0, Math.ceil(ops.length / 2))); throw new Error('guasto simulato'); } return orig(ops); };
            try { await C.Backup.restore(C.Backup.validate(text).data); return { ok: true }; }
            catch (e) { return { ok: false, msg: e.message, rolledBack: e.rolledBack, frozen: C.storage.frozen }; }
            finally { db.commit = orig; } }""", json.dumps({**data, 'db': {**data['db'], 'camps': {}, 'pgs': {}}}))
        after_rb = await page.evaluate(DUMP)
        check('guasto a metà ripristino: errore segnalato, rollback completo, salvataggi sbloccati',
              not rb['ok'] and rb.get('rolledBack') is True and rb.get('frozen') is False and no_ts(json.loads(after_rb)['db']) == no_ts(json.loads(before)['db']), rb)

        # 5. modifiche locali, nuove chiavi del dispositivo, poi ripristino
        await page.evaluate(f"""(async () => {{ const C = Cronache.Core, U = Cronache.UI;
            C.roster = C.roster.filter(p => p.nome !== 'Eroe di Prova Backup'); C.saveRoster();
            C.providers[0].key = '{LOCAL['gemini']}'; C.save();
            const v = JSON.parse(localStorage.getItem('cr_voce')); v.elKey = '{LOCAL['eleven']}'; v.rate = 0.8; localStorage.setItem('cr_voce', JSON.stringify(v));
            await U.deleteCampaign(C.game.id); await U.deleteCampaign(C.game.id);
            await C.storage.idle(); }})()""")
        await page.evaluate("document.querySelector('[data-theme-preset=\"forest\"]').click()")
        await page.evaluate("localStorage.removeItem('grimorio_dadi3d')")
        gone = await page.evaluate(f"""(async () => {{ await Cronache.Core.storage.idle(); return {{ camp: !!(await Cronache.Core.storage.get('camps', '{info['id']}')),
            pg: !!(await Cronache.Core.storage.get('pgs', '{info['pg']}')), tema: localStorage.getItem('cronache_tema') }}; }})()""")
        check('modifica locale: campagna e personaggio eliminati, tema cambiato', not gone['camp'] and not gone['pg'] and 'forest' in (gone['tema'] or ''), gone)
        if await page.evaluate("document.body.dataset.v") == 'play':
            await open_menu(page)
            await page.set_input_files('#bkfile', path)
        else:
            await page.set_input_files('#bkfile', path)
        asked = await poll(page, "[...document.querySelectorAll('#toasts .toast')].some(t => t.querySelector('.tacts .pri') && /SOSTITUISCE/.test(t.textContent))", 4000)
        summary = await page.evaluate("([...document.querySelectorAll('#toasts .toast')].find(t => /SOSTITUISCE/.test(t.textContent)) || {}).textContent || ''")
        check('conferma con riepilogo (data, campagne, personaggi) prima di sostituire', asked and re.search(r'Contiene \d+ campagne e \d+ personaggi', summary) and 'chiavi API già salvate qui restano' in summary, summary[:200])
        async with page.expect_navigation(wait_until='load', timeout=10000):
            await page.evaluate("[...document.querySelectorAll('#toasts .toast')].find(t => /SOSTITUISCE/.test(t.textContent)).querySelector('.tacts .pri').click()")
        await poll(page, "document.body.dataset.v === 'home' && !!window.Cronache && !!Cronache.UI && !!Cronache.UI.Toast && !Cronache.Core.storage.pending()", 8000)
        await page.wait_for_timeout(300)
        res = json.loads(await page.evaluate(DUMP))
        want_db = {s: dict(sorted(data['db'][s].items())) for s in ('camps', 'pgs', 'kv')}
        check('dopo il ripristino gli archivi coincidono con il backup (campagna, personaggio, kv)', res['db'] == want_db,
              {s: (sorted(res['db'][s]) , sorted(want_db[s])) for s in want_db if res['db'][s] != want_db[s]})
        state = await page.evaluate(f"""({{ camp: Cronache.Core.campaignIndex.some(m => m.id === '{info['id']}'), pg: Cronache.Core.roster.some(p => p.nome === 'Eroe di Prova Backup'),
            tema: document.documentElement.dataset.theme || '', frozen: Cronache.Core.storage.frozen,
            keys: Cronache.Core.providers.map(p => p.key), el: Cronache.Media.VoceBardo.st.elKey, rate: Cronache.Media.VoceBardo.st.rate }})""")
        check('campagna e personaggio di nuovo disponibili nell\'app ricaricata', state['camp'] and state['pg'] and not state['frozen'], state)
        check('tema e preferenze ripristinati (tema gotico, dadi 3D spenti, Wake Lock spento)',
              res['prefs']['cronache_tema'] == data['prefs']['cronache_tema'] and res['prefs']['grimorio_dadi3d'] == '0' and res['prefs']['grimorio_wakelock'] == '0', {k: res['prefs'][k] for k in ('cronache_tema', 'grimorio_dadi3d', 'grimorio_wakelock')})
        rcfg = json.loads(res['prefs']['cr_cfg']); rvoce = json.loads(res['prefs']['cr_voce'])
        check('chiavi API del dispositivo conservate intatte (cr_cfg e cr_voce), impostazioni non segrete dal backup',
              rcfg[0].get('key') == LOCAL['gemini'] and rcfg[1].get('key') == FAKE['groq'] and state['keys'][0] == LOCAL['gemini'] and rvoce.get('elKey') == LOCAL['eleven']
              and state['el'] == LOCAL['eleven'] and rvoce.get('rate') == 1.35 and abs(state['rate'] - 1.35) < 1e-9, {'cfg0': rcfg[0].get('key', '')[:8], 'voce': rvoce.get('rate'), 'el': (state['el'] or '')[:8]})
        check('nessun errore di console o pageerror (backup e ripristino)', not console, console[:4])
    finally:
        await ctx.close()


async def scenario_wakelock(browser):
    console = []
    ctx, page = await new_page(browser, console, [WAKE_MOCK])
    try:
        home0 = await page.evaluate("__wl.active")
        await quick_start(page)
        play = await poll(page, "__wl.active === 1 && Cronache.Core.WakeLock.active", 3000)
        check('Wake Lock: nessun blocco in Home, attivo appena si entra in partita', home0 == 0 and play, await page.evaluate("__wl"))
        await page.evaluate("Cronache.UI.navigate('home')")
        home = await poll(page, "__wl.active === 0 && !Cronache.Core.WakeLock.active", 3000)
        await page.evaluate("Cronache.UI.navigate('play')")
        back = await poll(page, "__wl.active === 1", 3000)
        check('Wake Lock: rilasciato in Home, ripreso tornando in partita', home and back, await page.evaluate("__wl"))
        await page.evaluate("Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange'))")
        hidden = await poll(page, "__wl.active === 0", 3000)
        await page.evaluate("Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange'))")
        visible = await poll(page, "__wl.active === 1", 3000)
        check('Wake Lock: rilasciato a scheda nascosta, richiesto di nuovo al ritorno (visibilitychange)', hidden and visible, await page.evaluate("__wl"))
        await open_menu(page)
        await page.click('#wlt')
        off = await poll(page, "__wl.active === 0 && localStorage.getItem('grimorio_wakelock') === '0' && document.querySelector('#wlt').getAttribute('aria-pressed') === 'false'", 3000)
        await page.click('#wlt')
        on = await poll(page, "__wl.active === 1 && localStorage.getItem('grimorio_wakelock') === '1' && /Attivo ora/.test(document.querySelector('#wlt .wlst').textContent)", 3000)
        check('interruttore «Mantieni schermo acceso in partita»: spegne/riaccende e salva grimorio_wakelock', off and on, await page.evaluate("({ wl: __wl, nota: document.querySelector('#wlt .wlst').textContent })"))

        # 390×844: Impostazioni & Esporta
        await page.set_viewport_size({'width': 390, 'height': 844})
        await page.wait_for_timeout(300)
        await open_menu(page)
        lay = await page.evaluate("""(() => { const sec = document.querySelector('[aria-labelledby=ms5]'), sr = sec.getBoundingClientRect(), drawer = document.querySelector('#camps');
            const out = [], small = [];
            sec.querySelectorAll('*').forEach(e => { const r = e.getBoundingClientRect(); if (!r.width || !r.height) return;
              if (r.left < sr.left - 1 || r.right > sr.right + 1) out.push((e.id || e.className || e.tagName) + ':' + Math.round(r.right - sr.right)); });
            sec.querySelectorAll('button, select, summary').forEach(e => { if (e.closest('details:not([open])') && e.tagName !== 'SUMMARY') return; const r = e.getBoundingClientRect(); if (!r.width) return;
              if (r.height < 44 || r.width < 44) small.push((e.id || e.textContent.trim().slice(0, 20)) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height)); });
            return { page: document.documentElement.scrollWidth - innerWidth, drawer: drawer.scrollWidth - drawer.clientWidth, sec: sr.right <= innerWidth + 1, out, small }; })()""")
        check('390×844: Impostazioni & Esporta senza sbordi orizzontali', lay['page'] <= 0 and lay['drawer'] <= 0 and lay['sec'] and not lay['out'], lay)
        check('390×844: comandi di Impostazioni & Esporta ≥ 44×44 px', not lay['small'], lay['small'])
        check('nessun errore di console con navigator.wakeLock simulato', not console, console[:4])
    finally:
        await ctx.close()

    console = []
    ctx, page = await new_page(browser, console, [WAKE_ABSENT])
    try:
        sup = await page.evaluate("Cronache.Core.WakeLock.supported()")
        await quick_start(page)
        await open_menu(page)
        await page.click('#wlt')
        await page.click('#wlt')
        st = await page.evaluate("({ active: Cronache.Core.WakeLock.active, nota: document.querySelector('#wlt .wlst').textContent, pref: localStorage.getItem('grimorio_wakelock') })")
        check('senza navigator.wakeLock: nessun blocco, nota nell\'interruttore, preferenza salvata', not sup and not st['active'] and 'Non disponibile' in st['nota'] and st['pref'] == '1', st)
        check('senza navigator.wakeLock: zero errori di console', not console, console[:4])
    finally:
        await ctx.close()


async def scenario_quota(browser):
    """preferenze rifiutate dal browser: avviso in italiano, nessuna eccezione, valore tenuto in memoria"""
    console = []
    ctx, page = await new_page(browser, console)
    try:
        st = await page.evaluate("""(() => { const orig = Storage.prototype.setItem;
            Storage.prototype.setItem = function () { const e = new DOMException('pieno', 'QuotaExceededError'); throw e; };
            let threw = false, ok;
            try { ok = Cronache.Core.store.set('cronache_tour', '1'); } catch (e) { threw = true; } finally { Storage.prototype.setItem = orig; }
            return { ok, threw, mem: Cronache.Core.store.get('cronache_tour'), failed: Cronache.Core.storageFailed }; })()""")
        toast = await poll(page, "[...document.querySelectorAll('.toast.err')].some(t => /Spazio del browser esaurito/.test(t.textContent))", 3000)
        check('QuotaExceededError sulle preferenze: avviso in italiano, nessuna eccezione, valore in memoria', toast and st['ok'] is False and not st['threw'] and st['mem'] == '1' and st['failed'], st)
        est = await page.evaluate("Cronache.Core.storage.estimate().then(e => e && typeof e.usage === 'number')")
        txt = await page.evaluate("document.querySelector('#stqt').textContent")
        check('stima dello spazio (navigator.storage.estimate) disponibile e mostrata', est and 'Archivio' in txt, txt)
        await page.evaluate("Object.defineProperty(Navigator.prototype, 'storage', { configurable: true, get: () => undefined })")
        deg = await page.evaluate("(async () => ({ e: await Cronache.Core.storage.estimate(), p: await Cronache.Core.storage.persist() }))()")
        await page.evaluate("Cronache.UI.renderStorageInfo()")
        await page.wait_for_timeout(100)
        hid = await page.evaluate("document.querySelector('#stpers').hidden")
        check('senza navigator.storage: degrado silenzioso (null, pulsante nascosto)', deg == {'e': None, 'p': None} and hid, deg)
        check('nessun errore di console (quota e spazio)', not [c for c in console if 'preferenza non salvata' not in c], console[:4])
    finally:
        await ctx.close()


async def main_async(tmp):
    from playwright.async_api import async_playwright
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(args=['--allow-file-access-from-files'])
        try:
            print('== 1-4. versione, noindex, backup e ripristino')
            await scenario_backup(browser, tmp)
            print('== 5-6. Wake Lock e 390×844')
            await scenario_wakelock(browser)
            print('== storageAdapter: quota e spazio')
            await scenario_quota(browser)
        finally:
            await browser.close()


def main():
    t0 = time.perf_counter()
    print('GRIMORIO — check Fase 11B')
    before = git_status()
    tmp = tempfile.mkdtemp(prefix='grimorio11b-')
    try:
        asyncio.run(asyncio.wait_for(main_async(tmp), 240))
    except Exception as e:
        check('sessioni headless completate', False, f'{type(e).__name__}: {str(e).splitlines()[0][:300] if str(e) else ""}')
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    print('== repository pulito')
    after = git_status()
    if before is None or after is None:
        print('  ..  git non disponibile: controllo saltato')
    else:
        extra = sorted(set(after.splitlines()) - set(before.splitlines()))
        check('nessun file nuovo o modificato dal test (git status invariato)', not extra, extra[:5])
    print()
    print(f'Tempo totale: {time.perf_counter() - t0:.1f}s')
    if errors:
        print(f'FALLITO - {len(errors)} errori su {len(checks)} controlli:')
        for e in errors: print('  -', e)
        sys.exit(1)
    print(f'CHECK 11B OK: {len(checks)}/{len(checks)} controlli superati, 0 errori.')


if __name__ == '__main__':
    main()

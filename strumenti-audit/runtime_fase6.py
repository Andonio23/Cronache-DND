#!/usr/bin/env python3
"""Simulazione headless della Fase 6 via file:// (Chromium, nessuna rete reale, casualità fissata, sintesi vocale del
browser sostituita da un registratore che annota testo e velocità di ogni SpeechSynthesisUtterance):
a) voce: regolatore della velocità del Narratore nel Menu ≡ (slider 0.7–2.0 a passi di 0.05 con indicatore live, Fase 10,
   preset 0.85x Lenta / 1.0x Normale / 1.2x Vivace / 1.4x Svelta / 2.0x Rapida, «🔊 Prova voce» che interrompe la lettura in corso),
   utterance.rate applicato alla narrazione automatica, a «Riascolta» e alla prova, preferenza in localStorage
   (cr_voce) che resta dopo il ricaricamento;
b) tema: pannello «Aspetto & Colori» nel Menu ≡ (6 temi atmosferici, 4 selettori di colore, trama di sfondo in CSS puro,
   «Ripristina predefiniti»): variabili CSS del documento per ogni preset, varianti calcolate dai colori personalizzati,
   tema chiaro con color-scheme light, avviso di contrasto basso, persistenza in localStorage (cronache_tema) e tema già
   applicato quando nasce il <body> (nessun lampo del tema predefinito), comandi da 44px anche su telefono;
c) regia: selettori Tono e Lunghezza nel Menu ≡ salvati nella campagna; system prompt con regole di stile (mai al posto del
   PG, anti-ripetizione, dettagli sensoriali, gancio finale) e stato fisico/arma del PG; storyMemory (summary, npcs,
   locations, activeQuests) aggiornata a ogni messaggio dall'estrazione locale e dall'archivista, iniettata nel contesto,
   persistente e privata del Master; Narratore offline senza chiavi coerente con tono, lunghezza, classe e 20 naturale.
uso: python -I runtime_fase6.py <index_progetto.html> <out.json> [cartella_screenshot]
(FASE6_ONLY=voce,tema,regia per un solo scenario)
"""
import json, os, sys, asyncio
if os.path.isdir('/opt/pw-browsers'): os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH', '/opt/pw-browsers')
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from runtime_test import INIT
from runtime_play import SEED, sse
from runtime_fase1 import Run

PROJ, OUT = sys.argv[1], sys.argv[2]
SHOTS = sys.argv[3] if len(sys.argv) > 3 else None
ONLY = set(filter(None, os.environ.get('FASE6_ONLY', '').split(',')))

# il seme di runtime_play riscrive le preferenze a ogni caricamento: qui solo al primo, così si prova la persistenza
_SEED_STORE = "  try {\n    localStorage.setItem('cr_cfg'"
assert _SEED_STORE in SEED, 'runtime_play.SEED è cambiato: aggiorna runtime_fase6.py'
SEED_ONCE = SEED.replace(_SEED_STORE, "  if (!sessionStorage.getItem('f6seed')) try {\n    sessionStorage.setItem('f6seed', '1');\n    localStorage.setItem('cr_cfg'")
VOICE_ON = r"""(() => { try { if (!sessionStorage.getItem('f6voce')) { sessionStorage.setItem('f6voce', '1');
  localStorage.setItem('cr_voce', JSON.stringify({ on: true, engine: 'browser', vol: 80 })); } } catch (e) {} })();"""
# registratore della sintesi vocale: ogni frase «parla» per 400 ms, così si vede anche l'interruzione
TTS = r"""(() => {
  window.__tts = []; window.__ttsCancel = 0;
  let current = null, timer = 0;
  const finish = () => { const u = current; current = null; clearTimeout(timer); if (u && u.onend) u.onend({}); };
  const fake = {
    get speaking() { return !!current; }, pending: false, paused: false, onvoiceschanged: null,
    getVoices: () => [], addEventListener() {}, removeEventListener() {},
    speak(u) { window.__tts.push({ text: String(u.text || ''), rate: u.rate });
      if (current) finish();
      current = u; setTimeout(() => u.onstart && u.onstart({}), 5); timer = setTimeout(finish, String(u.text || '').trim() ? 400 : 5); },
    cancel() { window.__ttsCancel++; finish(); }, pause() {}, resume() {}
  };
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, get: () => fake });
})();"""

NO_KEYS = r"""(() => { try {
  localStorage.setItem('cr_cfg', JSON.stringify([{ name: 'Groq', key: '', on: false }, { name: 'Google Gemini', key: '', on: false },
    { name: 'OpenRouter', key: '', on: false }, { name: 'Mistral', key: '', on: false }]));
} catch (e) {} })();"""
N1 = 'La pioggia batte sulle tegole della locanda. Il vecchio oste Doran ti osserva in silenzio, poi indica la porta sul retro.'
LONG = 'Questa è una lunga lettura di prova che deve essere interrotta. ' * 6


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


async def setup(pw, run, script, init_js=(), viewport=(1366, 900), touch=False):
    browser = await pw.chromium.launch(args=['--allow-file-access-from-files'])
    ctx = await browser.new_context(viewport={'width': viewport[0], 'height': viewport[1]}, reduced_motion='reduce',
                                    has_touch=touch, is_mobile=touch)
    page = await ctx.new_page()
    page.on('console', lambda m: run.errors.append(f'{run.name}: console.error {m.text}') if m.type == 'error' and 'fonts.g' not in m.text else None)
    page.on('pageerror', lambda e: run.errors.append(f'{run.name}: {e.name}: {e.message}'))
    run.bodies = []

    async def handle(route):
        req = route.request
        if req.method == 'OPTIONS':
            await route.fulfill(status=204, headers={'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
            return
        body = req.post_data or ''
        low = body[:8000].lower()
        if 'prepara la trama segreta' in body.lower():
            text = 'Antagonista: il Custode. Primo atto: la statua.'
        elif 'archivista' in low or 'lungo termine' in low or '"response_format"' in body:
            text = json.dumps({'place': 'Locanda del Cinghiale', 'time': 'sera', 'quests': [{'title': 'Trovare il mago scomparso', 'status': 'attiva', 'note': ''}],
                               'npcs': [{'name': 'Doran', 'role': 'oste', 'attitude': 'amichevole', 'note': ''}], 'foes': [], 'chronicle': 'Gli eroi arrivano alla locanda.'})
        else:
            run.bodies.append(body)
            text = script[run.n] if run.n < len(script) else N1
            run.n += 1
        await route.fulfill(status=200, headers={'content-type': 'text/event-stream', 'access-control-allow-origin': '*'}, body=sse(text))
    await ctx.route('https://api.groq.com/**', handle)
    await ctx.add_init_script(SEED_ONCE)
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


async def open_menu(page):
    if not await ev(page, "document.body.classList.contains('cl')"):
        await page.click('#cmenu')
        await page.wait_for_timeout(450)


async def close_menu(page):
    if await ev(page, "document.body.classList.contains('cl')"):
        await page.keyboard.press('Escape')
        await page.wait_for_timeout(400)


STORED_RATE = "(() => { try { return JSON.parse(localStorage.getItem('cr_voce')).rate; } catch (e) { return null; } })()"
# utterance.rate è un float32: si arrotonda al centesimo
SPOKEN = "window.__tts.filter(u => u.text.trim()).map(u => ({ text: u.text, rate: Math.round(u.rate * 100) / 100 }))"


# ======================= a) velocità della voce del Narratore =======================
async def voice_run(pw, run):
    browser, ctx, page = await setup(pw, run, [N1], (TTS, VOICE_ON))
    await quick(page)
    await open_menu(page)
    st = await ev(page, """(() => { const box = document.querySelector('#vrate'), s = document.querySelector('#vrs');
        return { sec: box && box.closest('.msec').querySelector('h4').textContent, min: s.min, max: s.max, step: s.step, type: s.type,
                 presets: [...box.querySelectorAll('[data-vrate]')].map(b => b.textContent), test: document.querySelector('#vrtest').textContent.trim(),
                 shown: box.getClientRects().length > 0, label: document.querySelector('#vrv').textContent,
                 small: [...box.querySelectorAll('button, input')].filter(e => { const r = e.getBoundingClientRect(); return r.height < 43.5 || r.width < 43.5; }).map(e => e.id || e.dataset.vrate) }; })()""")
    run.check('Menu ≡ → Regia IA & Voce/Musica: regolatore della velocità con slider 0.7–2.0 (passo 0.05) e indicatore «1.0x»',
              st['sec'] == 'Regia IA & Voce/Musica' and st['type'] == 'range' and (st['min'], st['max'], st['step']) == ('0.7', '2.0', '0.05')
              and st['shown'] and st['label'] == '1.0x', st)
    run.check('cinque preset (0.85x Lenta, 1.0x Normale, 1.2x Vivace, 1.4x Svelta, 2.0x Rapida) e «🔊 Prova voce», ogni comando da almeno 44px',
              st['presets'] == ['0.85xLenta', '1.0xNormale', '1.2xVivace', '1.4xSvelta', '2.0xRapida'] and st['test'] == '🔊 Prova voce' and not st['small'], st)
    await shot(page, 'f6-voce-menu')
    # slider: indicatore live e salvataggio
    await ev(page, "(() => { const s = document.querySelector('#vrs'); s.value = '1.15'; s.dispatchEvent(new Event('input', { bubbles: true })); })()")
    st = await ev(page, f"({{ label: document.querySelector('#vrv').textContent, rate: Cronache.Media.VoceBardo.st.rate, saved: {STORED_RATE},"
                        " pressed: [...document.querySelectorAll('[data-vrate][aria-pressed=true]')].length })")
    run.check('lo slider aggiorna subito l\'indicatore («1.15x») e salva la velocità in localStorage', st == {'label': '1.15x', 'rate': 1.15, 'saved': 1.15, 'pressed': 0}, st)
    await page.click('[data-vrate="1.4"]')
    st = await ev(page, f"({{ label: document.querySelector('#vrv').textContent, slider: document.querySelector('#vrs').value, saved: {STORED_RATE},"
                        " pressed: [...document.querySelectorAll('[data-vrate][aria-pressed=true]')].map(b => b.dataset.vrate) })")
    run.check('il preset «1.4x Svelta» imposta slider, indicatore e preferenza', st == {'label': '1.4x', 'slider': '1.4', 'saved': 1.4, 'pressed': ['1.4']}, st)
    # «Prova voce» interrompe una lettura in corso e legge la frase di esempio alla velocità scelta
    await ev(page, f"Cronache.Media.VoceBardo.speakText({json.dumps(LONG)})")
    await page.wait_for_timeout(150)
    before = await ev(page, 'window.__ttsCancel')
    await page.click('#vrtest')
    await page.wait_for_timeout(500)
    st = await ev(page, f"({{ spoken: {SPOKEN}.map(u => u.text.slice(0, 30) + '|' + u.rate), cancel: window.__ttsCancel, sample: Cronache.Media.VoceBardo.SAMPLE.slice(0, 30) }})")
    after = [s for s in st['spoken'] if s.startswith(st['sample'][:20])]
    run.check('«🔊 Prova voce» interrompe la lettura in corso e legge la frase di esempio a 1.4x',
              st['cancel'] > before and after and after[-1].endswith('|1.4') and st['spoken'][-1].endswith('|1.4'), st)
    await page.wait_for_timeout(1500)
    await close_menu(page)
    # narrazione automatica di una risposta del Narratore
    await ev(page, 'window.__tts.length = 0')
    await page.fill('#in', 'Entro nella locanda e mi guardo intorno.')
    await page.click('#go')
    await page.wait_for_timeout(400)
    await idle(page)
    await page.wait_for_timeout(600)
    st = await ev(page, f"{SPOKEN}.map(u => u.rate)")
    st = st[-2:] if st else st
    run.check('la narrazione automatica della risposta usa utterance.rate = 1.4', st and all(r == 1.4 for r in st), st)
    # «Riascolta» su un messaggio del Narratore
    await page.wait_for_timeout(2500)
    await ev(page, 'Cronache.Media.VoceBardo.stop(); window.__tts.length = 0')
    await ev(page, "Cronache.Media.VoceBardo.setRate(0.85)")
    await ev(page, "[...document.querySelectorAll('#log .m.dm')].at(-1).querySelector('[data-vo-replay]').click()")
    await page.wait_for_timeout(600)
    st = await ev(page, f"{SPOKEN}.map(u => u.text.slice(0, 24) + '|' + u.rate)")
    run.check('«▶ Riascolta» legge il messaggio alla velocità scelta (0.85x)', st and all(s.endswith('|0.85') for s in st) and 'pioggia' in st[0], st)
    await ev(page, 'Cronache.Media.VoceBardo.stop()')
    # persistenza
    await ev(page, "Cronache.Media.VoceBardo.setRate(1.2)")
    await page.reload(wait_until='load')
    await page.wait_for_timeout(1200)
    st = await ev(page, f"({{ rate: Cronache.Media.VoceBardo.st.rate, saved: {STORED_RATE}, slider: document.querySelector('#vrs').value, label: document.querySelector('#vrv').textContent,"
                        " pressed: [...document.querySelectorAll('[data-vrate][aria-pressed=true]')].map(b => b.dataset.vrate) })")
    run.check('dopo il ricaricamento la velocità (1.2x Vivace) resta impostata', st == {'rate': 1.2, 'saved': 1.2, 'slider': '1.2', 'label': '1.2x', 'pressed': ['1.2']}, st)
    # valori fuori scala dal localStorage
    await ev(page, "localStorage.setItem('cr_voce', JSON.stringify({ on: true, engine: 'browser', rate: 9 }))")
    await page.reload(wait_until='load')
    await page.wait_for_timeout(900)
    run.check('una velocità fuori scala nel localStorage viene riportata entro 0.7–2.0', await ev(page, 'Cronache.Media.VoceBardo.st.rate') == 2)
    await browser.close()


# ======================= b) Aspetto & Colori =======================
THEMES = {
    'gothic': {'--bg': '#0d0b0e', '--panel': '#18131b', '--acc': '#c93b4b'},
    'forest': {'--bg': '#0c1410', '--panel': '#14211b', '--acc': '#52b788'},
    'arcane': {'--bg': '#0b101b', '--panel': '#131b2e', '--acc': '#4cc9f0'},
    'parchment_day': {'--bg': '#f4ecd8', '--panel': '#ebe0c5', '--acc': '#8c5a2b', '--ink': '#231a12'},
    'taverna': {'--bg': '#0c0f12', '--panel': '#15191e', '--acc': '#d9a441', '--ink': '#e8e5db'},
}
CSSVARS = """(() => { const s = getComputedStyle(document.documentElement), v = n => s.getPropertyValue(n).trim().toLowerCase();
    return { '--bg': v('--bg'), '--panel': v('--panel'), '--acc': v('--acc'), '--ink': v('--ink'), '--line': v('--line'), '--mute': v('--mute'), '--panel2': v('--panel2'),
             theme: document.documentElement.dataset.theme, tex: document.documentElement.dataset.tex, scheme: getComputedStyle(document.documentElement).colorScheme,
             body: getComputedStyle(document.body).backgroundColor, meta: document.querySelector('meta[name=theme-color]').content,
             saved: localStorage.getItem('cronache_tema') }; })()"""
# il tema deve essere già applicato quando il parser crea il <body>
FIRST_BODY = r"""(() => { new MutationObserver((m, o) => { if (!document.body) return; o.disconnect();
  const r = document.documentElement; window.__firstBody = { theme: r.dataset.theme || '', bg: r.style.getPropertyValue('--bg'), tex: r.dataset.tex || '' }; })
  .observe(document, { childList: true, subtree: true }); })();"""


async def set_input(page, sel, value, kind='input'):
    await ev(page, f"(() => {{ const e = document.querySelector({json.dumps(sel)}); e.value = {json.dumps(value)}; e.dispatchEvent(new Event({json.dumps(kind)}, {{ bubbles: true }})); }})()")


async def theme_run(pw, run):
    browser, ctx, page = await setup(pw, run, [N1], (FIRST_BODY,))
    await quick(page)
    await open_menu(page)
    await page.click('#thd > summary')
    await page.wait_for_timeout(250)
    st = await ev(page, """(() => { const p = document.querySelector('#thp');
        return { sec: p.closest('.msec').querySelector('h4').textContent, open: document.querySelector('#thd').open,
                 presets: [...p.querySelectorAll('[data-theme-preset]')].map(b => b.dataset.themePreset + ':' + b.textContent),
                 colors: [...p.querySelectorAll('input[type=color][data-theme-color]')].map(i => i.dataset.themeColor),
                 tex: [...p.querySelectorAll('#thtex option')].map(o => o.textContent), reset: document.querySelector('#threset').textContent,
                 pressed: [...p.querySelectorAll('[data-theme-preset][aria-pressed=true]')].map(b => b.dataset.themePreset) }; })()""")
    run.check('Menu ≡ → Impostazioni & Esporta: pannello «Aspetto & Colori» con 6 temi, 4 selettori di colore, trama e ripristino',
              st['sec'] == 'Impostazioni & Esporta' and st['open'] and st['presets'] == ['taverna:Pergamena & Oro', 'gothic:Cripta Gotica', 'forest:Foresta Elfina',
              'arcane:Abisso Arcano', 'parchment_day:Pergamena Diurna', 'custom:Personalizzato'] and st['colors'] == ['bg', 'panel', 'acc', 'ink']
              and st['tex'] == ['Nessuna', 'Grana Pergamena', 'Pietra Antica', 'Nebbia Runica'] and st['reset'] == 'Ripristina predefiniti' and st['pressed'] == ['taverna'], st)
    st = await ev(page, CSSVARS)
    run.check('tema predefinito Pergamena & Oro: variabili di css/theme.css, nessuna sostituzione', all(st[k] == v for k, v in THEMES['taverna'].items()) and st['theme'] == 'taverna' and st['tex'] == 'grana', st)
    for tid in ('gothic', 'forest', 'arcane', 'parchment_day'):
        await page.click(f'[data-theme-preset="{tid}"]')
        await page.wait_for_timeout(120)
        st = await ev(page, CSSVARS)
        saved = json.loads(st['saved'] or '{}')
        ok = all(st[k] == v for k, v in THEMES[tid].items()) and st['theme'] == tid and saved.get('preset') == tid and st['meta'] == THEMES[tid]['--bg']
        if tid == 'parchment_day': ok = ok and st['scheme'] == 'light' and st['body'] == 'rgb(244, 236, 216)'
        else: ok = ok and st['scheme'] in ('dark', 'normal', '')
        run.check(f'un clic sul tema «{tid}» aggiorna le variabili CSS del documento e lo salva', ok, st)
        if tid in ('gothic', 'parchment_day'): await shot(page, f'f6-tema-{tid}')
    # colori su misura: si parte dal tema in uso e si passa a Personalizzato, con le varianti ricalcolate
    before = await ev(page, CSSVARS)
    await set_input(page, '[data-theme-color="acc"]', '#3a7bd5')
    await set_input(page, '[data-theme-color="bg"]', '#fbf6ea')
    st = await ev(page, CSSVARS)
    saved = json.loads(st['saved'] or '{}')
    run.check('i selettori di colore passano al tema Personalizzato e aggiornano subito accento e sfondo (le altre tinte restano quelle del tema di partenza)',
              st['theme'] == 'custom' and st['--acc'] == '#3a7bd5' and st['--bg'] == '#fbf6ea' and st['--panel'] == THEMES['parchment_day']['--panel']
              and saved.get('preset') == 'custom' and saved.get('custom', {}).get('acc') == '#3a7bd5', st)
    run.check('le varianti (bordi, testo attenuato, pannelli secondari) si ricalcolano dai colori scelti',
              st['--line'] != before['--line'] and st['--mute'] != before['--mute'] and st['--panel2'] != before['--panel2'], [before, st])
    await set_input(page, '[data-theme-color="ink"]', '#f0e9da')
    st = await ev(page, "({ note: document.querySelector('#thnote').textContent, bad: document.querySelector('#thnote').classList.contains('bad'), code: document.querySelector('[data-theme-color=ink]').closest('.thc').querySelector('code').textContent })")
    run.check('testo quasi uguale allo sfondo: avviso di contrasto basso e codice colore aggiornato', st['bad'] and 'Contrasto basso' in st['note'] and st['code'] == '#f0e9da', st)
    await set_input(page, '[data-theme-color="ink"]', '#1d2733')
    run.check('con un testo leggibile l\'avviso sparisce', not await ev(page, "document.querySelector('#thnote').classList.contains('bad')"))
    # trame in CSS puro
    tex = {}
    for t in ('nessuna', 'pietra', 'nebbia', 'grana'):
        await set_input(page, '#thtex', t, 'change')
        tex[t] = await ev(page, "({ tex: document.documentElement.dataset.tex, img: getComputedStyle(document.body, '::before').backgroundImage.slice(0, 60) })")
    run.check('trama di sfondo: Nessuna, Pietra Antica e Nebbia Runica con soli gradienti CSS, Grana Pergamena con la grana originale',
              tex['nessuna']['img'] == 'none' and tex['pietra']['img'].startswith('radial-gradient') and 'linear-gradient' in await ev(page, "(() => { document.documentElement.dataset.tex = 'pietra'; const v = getComputedStyle(document.body, '::before').backgroundImage; document.documentElement.dataset.tex = 'grana'; return v; })()")
              and tex['nebbia']['img'].startswith('radial-gradient') and tex['grana']['img'].startswith('url("data:image/svg') and all(tex[t]['tex'] == t for t in tex), tex)
    await set_input(page, '#thtex', 'nebbia', 'change')
    await shot(page, 'f6-tema-personalizzato')
    custom = await ev(page, CSSVARS)
    # persistenza senza lampo: al ricaricamento il tema è già sull'<html> quando nasce il <body>
    await page.reload(wait_until='load')
    await page.wait_for_timeout(1200)
    st = await ev(page, CSSVARS)
    first = await ev(page, 'window.__firstBody')
    run.check('dopo il ricaricamento restano tema Personalizzato, colori e trama',
              st['theme'] == 'custom' and st['tex'] == 'nebbia' and all(st[k] == custom[k] for k in ('--bg', '--panel', '--acc', '--ink', '--line')), st)
    run.check('il tema salvato è applicato prima che nasca il <body> (nessun lampo del tema predefinito)',
              first and first['theme'] == 'custom' and first['bg'].strip().lower() == custom['--bg'] and first['tex'] == 'nebbia', first)
    # ripristino
    await ev(page, "document.querySelector('#cont') && !document.querySelector('#cont').hidden && document.querySelector('#cont').click()")
    await page.wait_for_timeout(800)
    await open_menu(page)
    await ev(page, "document.querySelector('#thd').open = true")
    await page.click('#threset')
    await page.wait_for_timeout(150)
    st = await ev(page, CSSVARS)
    run.check('«Ripristina predefiniti» torna a Pergamena & Oro con la grana e cancella la preferenza',
              all(st[k] == v for k, v in THEMES['taverna'].items()) and st['theme'] == 'taverna' and st['tex'] == 'grana' and st['saved'] is None
              and await ev(page, "document.documentElement.style.getPropertyValue('--bg') === ''"), st)
    await browser.close()
    # telefono: target da 44px e niente che esca dal menu
    browser, ctx, page = await setup(pw, run, [N1], (), viewport=(390, 844), touch=True)
    await quick(page)
    await page.tap('#cmenu')
    await page.wait_for_timeout(450)
    await page.tap('#thd > summary')
    await page.wait_for_timeout(250)
    await page.tap('[data-theme-preset="forest"]')
    await page.wait_for_timeout(150)
    st = await ev(page, """(() => { const m = document.querySelector('#camps').getBoundingClientRect();
        const ctl = [...document.querySelectorAll('#thd > summary, #thp button, #thp input, #thp select, #vrate button, #vrate input, #rgst select')];
        return { small: ctl.filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.height < 43.5 || r.width < 43.5); }).map(e => e.id || e.dataset.themePreset || e.dataset.themeColor || e.dataset.vrate || e.tagName),
                 out: ctl.filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.right > m.right + 1 || r.left < m.left - 1); }).map(e => e.id || e.tagName),
                 sw: document.documentElement.scrollWidth, theme: document.documentElement.dataset.theme }; })()""")
    run.check('telefono 390×844: i comandi di Aspetto & Colori, della velocità della voce e di Tono/Lunghezza hanno target da 44px e restano nel Menu ≡',
              not st['small'] and not st['out'] and st['sw'] <= 390 and st['theme'] == 'forest', st)
    await shot(page, 'f6-tema-telefono')
    await browser.close()


# ======================= c) Regia IA evoluta: tono, lunghezza, memoria episodica, Narratore offline =======================
N_MEM = ('Il fabbro Doran ti accoglie sulla soglia della bottega, le mani nere di fuliggine. Ti chiede di ritrovare la spada rubata '
         'nella cripta di Valdombra, prima che cali la notte.')
N_PLAIN2 = 'Il fuoco della forgia crepita. Doran attende una tua risposta, braccia conserte.'
STORY = "JSON.parse(JSON.stringify(Cronache.Core.game.storyMemory))"
NEGATIVE = ['Nel bosco di notte senti un ululato lontano.', 'La statua del fondatore ha gli occhi incisi di rune.',
            'Il mercante ti guarda senza dire nulla.', 'Mentre cammini, la Luna illumina il sentiero.', 'Elaith Lunargento si guarda intorno.']


def prompt_of(body):
    try:
        data = json.loads(body)
        return '\n'.join(m.get('content', '') if isinstance(m.get('content'), str) else json.dumps(m.get('content')) for m in data.get('messages', []))
    except Exception:
        return body


async def regia_run(pw, run):
    browser, ctx, page = await setup(pw, run, [N_MEM, N_PLAIN2])
    await quick(page)
    st = await ev(page, STORY)
    run.check('memoria episodica già dall\'incipit: luogo «Rovescolle (villaggio)» estratto in locale',
              any(p['n'] == 'Rovescolle' and p['k'] == 'villaggio' for p in st['locations']) and st['turn'] >= 1 and 'nebbia' in st['summary'].lower(), st)
    await open_menu(page)
    st = await ev(page, """(() => { const t = document.querySelector('#rtono'), l = document.querySelector('#rlung');
        return { sec: t.closest('.msec').querySelector('h4').textContent, tono: [...t.options].map(o => o.textContent), lung: [...l.options].map(o => o.textContent),
                 v: [t.value, l.value], small: [t, l].filter(e => e.getBoundingClientRect().height < 43.5).length }; })()""")
    run.check('Menu ≡ → Regia IA & Voce/Musica: selettori Tono (4) e Lunghezza (3), predefiniti Epico Classico e Bilanciata',
              st['sec'] == 'Regia IA & Voce/Musica' and st['tono'] == ['Epico Classico', 'Cupo / Gothic', 'Ironico da Taverna', 'Investigativo']
              and st['lung'] == ['Rapida (1 paragrafo)', 'Bilanciata (2-3 paragrafi)', 'Cinematografica (dettagliata)'] and st['v'] == ['epico', 'bilanciata'] and not st['small'], st)
    await page.select_option('#rtono', 'cupo')
    await page.select_option('#rlung', 'cinematografica')
    st = await ev(page, "({ tono: Cronache.Core.game.cfg.tono, lung: Cronache.Core.game.cfg.lung, style: Cronache.AI.narrativeStyle() })")
    run.check('la scelta di Tono e Lunghezza si salva nella campagna (game.cfg)', st['tono'] == 'cupo' and st['lung'] == 'cinematografica', st)
    await close_menu(page)
    # prima risposta: system prompt con stile registico e stato fisico del personaggio
    await page.fill('#in', 'Mi avvicino alla bottega del fabbro e lo saluto.')
    await page.click('#go')
    await page.wait_for_timeout(400)
    await idle(page)
    p1 = prompt_of(run.bodies[0]) if run.bodies else ''
    need = ['REGIA E STILE', 'Tono «Cupo / Gothic»', 'Lunghezza «Cinematografica (dettagliata)»', 'Non far mai agire, parlare, pensare o decidere i personaggi giocanti',
            'aperture ripetitive', 'dettagli sensoriali concreti', 'gancio interattivo', 'stato fisico illeso', 'arma pronta ']
    run.check('system prompt: regole di stile (tono, lunghezza, mai al posto del PG, anti-ripetizione, dettagli sensoriali, gancio finale) e stato fisico/arma del PG',
              all(n in p1 for n in need), [n for n in need if n not in p1])
    st = await ev(page, STORY)
    run.check('estrazione locale dalla risposta: PNG «Doran (fabbro)», luogo «Valdombra (cripta)», missione «Ritrovare la spada rubata…»',
              any(n['n'] == 'Doran' and n['r'] == 'fabbro' for n in st['npcs']) and any(p['n'] == 'Valdombra' and p['k'] == 'cripta' for p in st['locations'])
              and any(q['q'].startswith('Ritrovare la spada rubata') for q in st['activeQuests']) and 'Ultimi sviluppi' in st['summary'], st)
    run.check('Rigenera può ripristinare la memoria: l\'istantanea del turno contiene storyMemory', await ev(page, "!!(Cronache.Core.game.snap && Cronache.Core.game.snap.mem && Cronache.Core.game.snap.mem.sm)"))
    # seconda azione: la memoria entra nel contesto
    await page.fill('#in', 'Accetto: chiedo a Doran dove si trova la cripta.')
    await page.click('#go')
    await page.wait_for_timeout(400)
    await idle(page)
    last = prompt_of(run.bodies[-1]) if run.bodies else ''
    need = ['MEMORIA EPISODICA', 'Doran (fabbro)', 'Valdombra (cripta)', 'Missioni attive: ', 'Ritrovare la spada rubata', 'APERTURE RECENTI DA NON RIPETERE', '«Il fabbro Doran ti accoglie']
    run.check('il contesto del Narratore riceve la memoria episodica compatta (PNG, luoghi, missioni) e le aperture recenti da non ripetere',
              len(run.bodies) >= 2 and all(n in last for n in need), [n for n in need if n not in last])
    # aggiornamento strutturato dall'IA (archivista)
    await ev(page, 'Cronache.AI.updateMemory(true)')
    await page.wait_for_timeout(1500)
    st = await ev(page, STORY)
    run.check('con un provider l\'archivista aggiorna la memoria in modo strutturato (luogo, PNG, missione attiva, cronaca nel riassunto)',
              any(p['n'] == 'Locanda del Cinghiale' for p in st['locations']) and any(q['q'] == 'Trovare il mago scomparso' for q in st['activeQuests'])
              and 'Gli eroi arrivano alla locanda' in st['summary'], st)
    neg = await ev(page, f"{json.dumps(NEGATIVE)}.map(t => Cronache.AI.extractStory(t)).map(f => f.npcs.length + f.locations.length + f.quests.length)")
    run.check('nel dubbio niente: frasi senza nomi propri riconoscibili e il nome del PG non entrano nella memoria', not any(neg), neg)
    saved = await ev(page, STORY)
    # persistenza
    await page.reload(wait_until='load')
    await page.wait_for_timeout(1200)
    await ev(page, "document.querySelector('#cont') && !document.querySelector('#cont').hidden && document.querySelector('#cont').click()")
    await page.wait_for_timeout(900)
    st = await ev(page, f"({{ tono: Cronache.Core.game.cfg.tono, lung: Cronache.Core.game.cfg.lung, sm: {STORY}, sel: [document.querySelector('#rtono').value, document.querySelector('#rlung').value] }})")
    run.check('dopo il ricaricamento restano Tono, Lunghezza (anche nei selettori) e storyMemory', st['tono'] == 'cupo' and st['lung'] == 'cinematografica'
              and st['sel'] == ['cupo', 'cinematografica'] and st['sm'] == saved, {k: st[k] for k in ('tono', 'lung', 'sel')})
    src = open(os.path.join(os.path.dirname(os.path.abspath(PROJ)), 'js', 'net', 'sync.js'), encoding='utf-8').read()
    run.check('la memoria episodica resta privata del Master: non entra in js/net/sync.js', 'storyMemory' not in src)
    await browser.close()

    # ---------- Narratore offline (nessuna chiave API) ----------
    run2 = Run('regia-offline')
    browser, ctx, page = await setup(pw, run2, [], (NO_KEYS,))
    await quick(page)
    await open_menu(page)
    await page.select_option('#rtono', 'ironico')
    await page.select_option('#rlung', 'rapida')
    await close_menu(page)
    await page.fill('#in', 'Esamino con calma la statua del fondatore.')
    await page.click('#go')
    await page.wait_for_timeout(300)
    await idle(page)
    st = await ev(page, """(() => { const L = Cronache.Core.game.log, d = L.at(-1), O = Cronache.Data.OFFLINE_NARRATION;
        return { r: d.r, t: d.t, open: O.OPEN.ironico.some(s => d.t.startsWith(s)), close: O.CLOSE.ironico.some(s => d.t.endsWith(s)),
                 err: document.querySelector('#err').textContent, turn: Cronache.Core.game.storyMemory.turn }; })()""")
    run2.check('senza chiavi il Narratore risponde offline nel tono scelto (Ironico da Taverna), in un solo paragrafo e con un gancio finale',
               st['r'] == 'dm' and st['open'] and st['close'] and '\n' not in st['t'] and st['t'].endswith('?') and not st['err'] and run2.n == 0, st)
    # 20 naturale e reazione legata alla classe (Guerriero) e all'azione (esame)
    await ev(page, "Cronache.UI.logSystem('Prova di Indagare (tiro libero): d20 [20] + 2 = 22')")
    await open_menu(page)
    await page.select_option('#rtono', 'cupo')
    await page.select_option('#rlung', 'cinematografica')
    await close_menu(page)
    await page.fill('#in', 'Osservo le rune incise negli occhi della statua.')
    await page.click('#go')
    await page.wait_for_timeout(300)
    await idle(page)
    st = await ev(page, """(() => { const d = Cronache.Core.game.log.at(-1), O = Cronache.Data.OFFLINE_NARRATION;
        return { t: d.t, open: O.OPEN.cupo.some(s => d.t.startsWith(s)), nat: O.NAT.nat20.some(s => d.t.includes(s)), cls: d.t.includes(O.CLASS_FLAVOR.Guerriero),
                 detail: O.DETAIL.cupo.some(s => d.t.includes(s)), paras: d.t.split('\\n\\n').length }; })()""")
    run2.check('offline: tono Cupo / Gothic cinematografico (più paragrafi e dettaglio), 20 naturale e reazione da Guerriero all\'esame',
               st['open'] and st['nat'] and st['cls'] and st['detail'] and st['paras'] == 2 and run2.n == 0, st)
    st = await ev(page, "({ turn: Cronache.Core.game.storyMemory.turn, opens: Cronache.AI.recentOpenings().length })")
    run2.check('anche le risposte offline aggiornano la memoria episodica', st['turn'] >= 3 and st['opens'] >= 2, st)
    await shot(page, 'f6-regia-offline')
    await browser.close()
    run.checks += run2.checks
    run.errors += run2.errors


SCENARIOS = (('voce', voice_run), ('tema', theme_run), ('regia', regia_run))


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
    print(f"Fase 6: {ok}/{len(out['controlli'])} controlli superati, {len(out['errori'])} errori")
    if os.environ.get('AUDIT_VERBOSE'):
        for c in out['controlli']: print('  ', 'OK ' if c['ok'] else 'KO ', c['controllo'], c.get('dettaglio', ''))
    for e in out['errori']: print('  -', e)
    sys.exit(1 if out['errori'] else 0)

if __name__ == '__main__': asyncio.run(main())

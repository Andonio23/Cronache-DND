#!/usr/bin/env python3
"""Simulazione headless della Fase 6 via file:// (Chromium, nessuna rete reale, casualità fissata, sintesi vocale del
browser sostituita da un registratore che annota testo e velocità di ogni SpeechSynthesisUtterance):
a) voce: regolatore della velocità del Narratore nel Menu ≡ (slider 0.7–1.6 a passi di 0.05 con indicatore live,
   preset 0.85x Lenta / 1.0x Normale / 1.2x Vivace / 1.4x Rapida, «🔊 Prova voce» che interrompe la lettura in corso),
   utterance.rate applicato alla narrazione automatica, a «Riascolta» e alla prova, preferenza in localStorage
   (cr_voce) che resta dopo il ricaricamento;
uso: python -I runtime_fase6.py <index_progetto.html> <out.json> [cartella_screenshot]
(FASE6_ONLY=voce per un solo scenario)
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
        if 'prepara la trama segreta' in low:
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
    run.check('Menu ≡ → Regia IA & Voce/Musica: regolatore della velocità con slider 0.7–1.6 (passo 0.05) e indicatore «1.0x»',
              st['sec'] == 'Regia IA & Voce/Musica' and st['type'] == 'range' and (st['min'], st['max'], st['step']) == ('0.7', '1.6', '0.05')
              and st['shown'] and st['label'] == '1.0x', st)
    run.check('quattro preset (0.85x Lenta, 1.0x Normale, 1.2x Vivace, 1.4x Rapida) e «🔊 Prova voce», ogni comando da almeno 44px',
              st['presets'] == ['0.85xLenta', '1.0xNormale', '1.2xVivace', '1.4xRapida'] and st['test'] == '🔊 Prova voce' and not st['small'], st)
    await shot(page, 'f6-voce-menu')
    # slider: indicatore live e salvataggio
    await ev(page, "(() => { const s = document.querySelector('#vrs'); s.value = '1.15'; s.dispatchEvent(new Event('input', { bubbles: true })); })()")
    st = await ev(page, f"({{ label: document.querySelector('#vrv').textContent, rate: Cronache.Media.VoceBardo.st.rate, saved: {STORED_RATE},"
                        " pressed: [...document.querySelectorAll('[data-vrate][aria-pressed=true]')].length })")
    run.check('lo slider aggiorna subito l\'indicatore («1.15x») e salva la velocità in localStorage', st == {'label': '1.15x', 'rate': 1.15, 'saved': 1.15, 'pressed': 0}, st)
    await page.click('[data-vrate="1.4"]')
    st = await ev(page, f"({{ label: document.querySelector('#vrv').textContent, slider: document.querySelector('#vrs').value, saved: {STORED_RATE},"
                        " pressed: [...document.querySelectorAll('[data-vrate][aria-pressed=true]')].map(b => b.dataset.vrate) })")
    run.check('il preset «1.4x Rapida» imposta slider, indicatore e preferenza', st == {'label': '1.4x', 'slider': '1.4', 'saved': 1.4, 'pressed': ['1.4']}, st)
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
    run.check('una velocità fuori scala nel localStorage viene riportata entro 0.7–1.6', await ev(page, 'Cronache.Media.VoceBardo.st.rate') == 1.6)
    await browser.close()


SCENARIOS = (('voce', voice_run),)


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

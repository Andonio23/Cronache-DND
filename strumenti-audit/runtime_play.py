#!/usr/bin/env python3
"""Partita simulata end-to-end via file:// (originale e progetto, stessi passi, casualità fissata).
Il provider IA (Groq, formato OpenAI) è simulato intercettando le richieste: nessuna rete reale.
uso: python3 -I runtime_play.py <index_progetto.html> <html_originale | -> <out.json>
(con "-" al posto dell'originale si gioca solo il progetto, senza confronti)
"""
import json, os, sys, asyncio, tempfile
if os.path.isdir('/opt/pw-browsers'): os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH', '/opt/pw-browsers')
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from runtime_test import STYLE_DUMP, INIT

PROJ, ORIG, OUT = (sys.argv[1:4] + [None]*3)[:3]

SEED = r"""
(() => {
  /* due generatori separati: i dadi (crypto) non risentono di quante volte musica/animazioni usano Math.random */
  const gen = seed => { let s = seed; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s; }; };
  const rndMath = gen(987654321), rnd = gen(123456789);
  Math.random = () => rndMath() / 4294967296;
  const orig = crypto.getRandomValues.bind(crypto);
  crypto.getRandomValues = arr => { for (let i = 0; i < arr.length; i++) arr[i] = rnd() & (arr.BYTES_PER_ELEMENT === 1 ? 255 : arr.BYTES_PER_ELEMENT === 2 ? 65535 : 0xffffffff); return arr; };
  try {
    localStorage.setItem('cr_cfg', JSON.stringify([{ name: 'Groq', key: 'test-key', on: true, bg: true, model: 'modello-test' },
      { name: 'Google Gemini', key: '', on: false }, { name: 'OpenRouter', key: '', on: false }, { name: 'Mistral', key: '', on: false }]));
    localStorage.setItem('cr_ui', JSON.stringify({ fs: 14, ns: 19, d: 0.9, ack: true, dz: 1.6, dt: false }));
    localStorage.setItem('cr_voce', JSON.stringify({ on: false }));
  } catch (e) {}
})();
"""

NARRATIONS = [
  "La pioggia batte sulle rovine di Valdorn. Aria scorge movimenti tra le colonne crollate.\n[PROVA: Percezione, CD 12, Aria]",
  "Tre goblin balzano fuori dalle ombre, lame sguainate!\n[INIZIATIVA]\n[PNG_ATTACCO: Goblin 1, Scimitarra, +4, Aria, 1d6+2 taglienti]",
  "Il goblin barcolla. Cosa fai, Aria?\n[PF: Aria, -2]\n[CONDIZIONE: Aria, avvelenato]",
]

def sse(text):
    chunks = [text[i:i + 40] for i in range(0, len(text), 40)]
    body = ''.join('data: ' + json.dumps({'choices': [{'delta': {'content': c}, 'index': 0}]}) + '\n\n' for c in chunks)
    return body + 'data: ' + json.dumps({'choices': [{'delta': {}, 'finish_reason': 'stop', 'index': 0}]}) + '\n\ndata: [DONE]\n\n'

CAMPAIGN = {
  'started': True, 'cur': 0, 'cfg': {'cat': '', 'tipo': 'Campagna breve'},
  'pl': [{
    'nome': 'Aria', 'giocatore': 'Test', 'razza': 'Umano', 'classe': 'Guerriero', 'livello': 3, 'background': 'Soldato',
    'allineamento': 'Neutrale buono', 'aspetto': 'Alta, capelli scuri, cicatrice sul mento.',
    'car': {'FOR': 16, 'DES': 14, 'COS': 14, 'INT': 10, 'SAG': 12, 'CAR': 8},
    'ts': {'FOR': True, 'COS': True}, 'pfmax': 28, 'pf': 28, 'armatura': 'cotta di maglia', 'scudo': True,
    'att': [{'nome': 'Spada lunga', 'car': 'FOR', 'comp': True, 'danni': '1d8', 'tipo': 'taglienti'}],
    'equip': 'Spada lunga, scudo, cotta di maglia, zaino', 'privilegi': 'Stile di combattimento: Difesa. Recuperare Energie.'
  }],
  'log': [{'r': 'dm', 't': 'Benvenuti a Valdorn. Le campane suonano a lutto mentre la nebbia sale dal fiume.'},
          {'r': 'pg', 't': 'Entro nella taverna e mi guardo intorno.', 'n': 'Aria'},
          {'r': 'sys', 't': 'Aria: Percezione 14 (d20 12 +2) contro CD 12: successo.'},
          {'r': 'dm', 't': 'Un vecchio mago ti fa cenno dal fondo della sala.', 'aside': False}], 'notes': 'Appunti di prova', 'world': {'place': 'Rovine di Valdorn', 'time': 'Sera', 'quests': [{'title': 'Trovare il sigillo', 'done': False}], 'npcs': [{'name': 'Maestro Ilvar', 'role': 'mentore', 'att': 'amichevole'}], 'foes': []}
}

STEPS = [
  ('import', 'IMPORT'),
  ('play-start', "document.querySelector('#cont')?.click()"),
  ('azione-1', 'SEND:Mi guardo intorno con attenzione.'),
  ('tira-1', 'CLICKROLL'),
  ('azione-2', 'SEND:Avanzo verso le colonne con la spada in pugno.'),
  ('tira-2', 'CLICKROLL'),
  ('tira-3', 'CLICKROLL'),
  ('azione-3', 'SEND:Attacco il goblin più vicino!'),
  ('tab-dadi', "document.querySelector('[data-t=\"b\"]')?.click()"),
  ('dado-d20', "document.querySelector('#dice [data-d=\"20\"]')?.click()"),
  ('tab-quaderno', "document.querySelector('[data-t=\"q\"]')?.click()"),
  ('tab-scheda', "document.querySelector('[data-t=\"a\"]')?.click()"),
  ('menu-campagne', "document.querySelector('#cmenu')?.click()"),
  ('chiudi-drawer', "document.querySelector('#cclose')?.click()"),
  ('mobile', 'RESIZE:500'),
  ('sidebar-mobile', "document.querySelector('#sbt')?.click()"),
  ('desktop', 'RESIZE:1280'),
  ('home', "document.querySelector('#back')?.click()"),
]

async def run(pw, url, campaign_file):
    browser = await pw.chromium.launch(args=['--allow-file-access-from-files'])
    ctx = await browser.new_context(viewport={'width': 1280, 'height': 900}, reduced_motion='reduce')
    page = await ctx.new_page()
    log = {'console_errors': [], 'page_errors': [], 'failed_requests': [], 'ai_calls': 0, 'states': {}, 'chat_text': {}}
    page.on('console', lambda m: log['console_errors'].append(m.text) if m.type == 'error' else None)
    page.on('pageerror', lambda e: log['page_errors'].append(f'{e.name}: {e.message}'))
    page.on('requestfailed', lambda r: log['failed_requests'].append(f'{r.url} → {r.failure}') if 'fonts.g' not in r.url else None)
    counter = {'n': 0}
    async def handle(route):
        req = route.request
        if req.method == 'POST' and req.url.endswith('/chat/completions'):
            body = req.post_data or ''
            sysmsg = body[:4000]
            if 'Archivista' in sysmsg or 'archivista' in sysmsg or '"response_format"' in body:
                text = json.dumps({'summary': 'Riassunto di prova.', 'npcs': [], 'quests': []})
            else:
                text = NARRATIONS[min(counter['n'], len(NARRATIONS) - 1)]; counter['n'] += 1
            log['ai_calls'] += 1
            await route.fulfill(status=200, headers={'content-type': 'text/event-stream', 'access-control-allow-origin': '*'}, body=sse(text))
        elif req.method == 'OPTIONS':
            await route.fulfill(status=204, headers={'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        else:
            await route.fulfill(status=200, headers={'content-type': 'application/json', 'access-control-allow-origin': '*'}, body='{"data":[]}')
    await ctx.route('https://api.groq.com/**', handle)
    await ctx.add_init_script(SEED)
    await ctx.add_init_script(INIT)
    await page.goto(url, wait_until='load')
    await page.wait_for_timeout(2000)
    styles = {}
    for name, step in STEPS:
        try:
            if step == 'IMPORT':
                await page.set_input_files('#imp', campaign_file)
            elif step.startswith('SEND:'):
                await page.fill('#in', step[5:])
                await page.click('#go')
                for _ in range(40):
                    await page.wait_for_timeout(250)
                    if not await page.evaluate("document.querySelector('#go')?.classList.contains('stop') || false"): break
            elif step == 'CLICKROLL':
                await page.evaluate("""() => { const b = [...document.querySelectorAll('#chat button, #log button, main button')].filter(b => !b.disabled && b.offsetParent && /tira|lancia|roll/i.test(b.textContent)); b[0]?.click(); }""")
            elif step.startswith('RESIZE:'):
                await page.set_viewport_size({'width': int(step.split(':')[1]), 'height': 900})
            else:
                await page.evaluate(step)
            await page.wait_for_timeout(1200)
            log['states'][name] = await page.evaluate("({v: document.body.dataset.v || null, dialogs: [...document.querySelectorAll('dialog[open]')].map(d => d.id), msgs: document.querySelectorAll('.m').length, cards: document.querySelectorAll('.cd').length})")
            log['chat_text'][name] = await page.evaluate("[...(document.querySelector('main') || document.body).innerText].slice(-1500).join('')")
            styles[name] = await page.evaluate(STYLE_DUMP)
        except Exception as e:
            log['states'][name] = 'ERRORE: ' + str(e)[:300]
    audit = await page.evaluate('window.__audit')
    log['load_time_missing'] = sorted(set(audit['missing']))
    log['window_errors'] = [e for e in audit['errors'] if e != '[object Event]']
    await browser.close()
    return log, styles

async def main():
    tmp = tempfile.mkdtemp()
    cf = os.path.join(tmp, 'campagna-test.json')
    json.dump(CAMPAIGN, open(cf, 'w'), ensure_ascii=False)
    async with async_playwright() as pw:
        with_orig = ORIG not in (None, '', '-')
        p_log, p_st = await run(pw, 'file://' + os.path.abspath(PROJ), cf)
        o_log, o_st = await run(pw, 'file://' + os.path.abspath(ORIG), cf) if with_orig else (None, {})
    diffs = {}
    if not with_orig:
        json.dump({'project': p_log, 'original': None, 'style_diffs': {}, 'same_text': {}}, open(OUT, 'w'), indent=1, ensure_ascii=False)
        return
    for st in p_st:
        a = dict(o_st.get(st, [])); b = dict(p_st[st]); d = []
        for k in sorted(set(a) | set(b)):
            if k not in a or k not in b: d.append({'el': k, 'solo_in': 'progetto' if k in b else 'originale'}); continue
            for pr in a[k]:
                if a[k][pr] != b[k][pr]: d.append({'el': k, 'prop': pr, 'orig': a[k][pr], 'proj': b[k][pr]})
        diffs[st] = {'elements': len(b), 'n': len(d), 'differences': d[:40]}
    same_text = {st: p_log['chat_text'].get(st) == o_log['chat_text'].get(st) for st in p_log['chat_text']}
    json.dump({'project': p_log, 'original': o_log, 'style_diffs': diffs, 'same_text': same_text}, open(OUT, 'w'), indent=1, ensure_ascii=False)

if __name__ == "__main__": asyncio.run(main())

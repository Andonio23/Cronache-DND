#!/usr/bin/env python3
"""Avvio simulato via file:// in Chromium headless.
uso: python3 -I runtime_test.py <index_progetto.html> <html_originale | -> <out.json>
(con "-" al posto dell'originale si prova solo il progetto, senza confronto degli stili)
- raccoglie errori console, pageerror (ReferenceError/TypeError/SyntaxError…), richieste fallite
- intercetta le letture di proprietà inesistenti su window.Cronache.* durante il caricamento
- percorre alcuni stati dell'interfaccia e confronta gli stili calcolati con l'originale
"""
import json, os, sys, asyncio
if os.path.isdir('/opt/pw-browsers'): os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH', '/opt/pw-browsers')
from playwright.async_api import async_playwright

PROJ, ORIG, OUT = (sys.argv[1:4] + [None]*3)[:3]

INIT = r"""
(() => {
  window.__audit = { missing: [], loading: true, errors: [] };
  window.addEventListener('error', e => window.__audit.errors.push(String(e.message || e)), true);
  window.addEventListener('unhandledrejection', e => window.__audit.errors.push('unhandledrejection: ' + (e.reason && (e.reason.stack || e.reason.message) || e.reason)));
  let real;
  const wrap = (name, obj) => new Proxy(obj, {
    get(t, k, r) {
      if (typeof k === 'string' && !(k in t) && k !== 'then' && k !== 'toJSON' && window.__audit.loading)
        window.__audit.missing.push(name + '.' + k + ' @ ' + ((document.currentScript && document.currentScript.src.split('/').slice(-2).join('/')) || 'post-load'));
      return Reflect.get(t, k, r);
    }
  });
  Object.defineProperty(window, 'Cronache', {
    configurable: true,
    get() { return real; },
    set(v) {
      for (const k of Object.keys(v)) if (k !== 'Events' && v[k] && typeof v[k] === 'object') v[k] = wrap(k, v[k]);
      real = v;
    }
  });
  window.addEventListener('load', () => setTimeout(() => { window.__audit.loading = false; }, 1500));
})();
"""

STYLE_DUMP = r"""
() => {
  const props = ['display','position','color','background-color','background-image','border-top-width','border-top-color','border-top-style','border-left-width','border-left-color','border-bottom-width','border-bottom-color','border-radius','padding-top','padding-right','padding-bottom','padding-left','margin-top','margin-right','margin-bottom','margin-left','font-family','font-size','font-weight','font-style','line-height','text-align','white-space','overflow','opacity','visibility','width','max-width','min-width','gap','flex','flex-direction','flex-wrap','grid-template-columns','box-shadow','transform','z-index','cursor','text-transform','letter-spacing','content','animation-name','transition-property','outline-style'];
  const out = [];
  const path = el => { const p = []; while (el && el !== document.documentElement) { let i = 0, s = el; while ((s = s.previousElementSibling)) i++; p.unshift(el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + ':' + i); el = el.parentElement; } return p.join('>'); };
  const all = [document.documentElement, ...document.querySelectorAll('body *')];
  for (const el of all) {
    if (el.closest('script,style,link,meta,svg defs')) continue;
    for (const pe of [null, '::before', '::after']) {
      const cs = getComputedStyle(el, pe);
      if (pe && (cs.content === 'none' || cs.content === 'normal')) continue;
      const rec = {};
      for (const p of props) rec[p] = cs.getPropertyValue(p);
      out.push([path(el) + (pe || ''), rec]);
    }
  }
  return out;
}
"""

# sequenza di stati: ogni passo è codice JS eseguito nella pagina (identico per originale e progetto)
STATES = [
  ('home', None),
  ('impostazioni', "document.querySelector('#sethome')?.click()"),
  ('chiudi-impostazioni', "document.querySelector('#sx')?.click()"),
  ('nuovo-personaggio', "document.querySelector('#npg')?.click()"),
  ('editor-tab-2', "document.querySelectorAll('#etabs [data-tab]')[1]?.click()"),
  ('editor-tab-3', "document.querySelectorAll('#etabs [data-tab]')[2]?.click()"),
  ('editor-tab-4', "document.querySelectorAll('#etabs [data-tab]')[3]?.click()"),
  ('editor-tab-5', "document.querySelectorAll('#etabs [data-tab]')[4]?.click()"),
  ('editor-indietro', "document.querySelector('#edback')?.click()"),
  ('creatore-ia', "document.querySelector('#npgai')?.click()"),
  ('chiudi-creatore', "document.querySelector('#aicx')?.click()"),
  ('nuova-campagna', "document.querySelector('#n1')?.click()"),
  ('chiudi-campagna', "document.querySelector('#cx')?.click()"),
  ('mobile-560', 'RESIZE:500'),
  ('tablet-860', 'RESIZE:820'),
  ('desktop', 'RESIZE:1280'),
]

async def run(pw, url, label, dump_styles=True):
    browser = await pw.chromium.launch(args=['--allow-file-access-from-files'])
    ctx = await browser.new_context(viewport={'width': 1280, 'height': 900}, reduced_motion='reduce')
    page = await ctx.new_page()
    log = {'console_errors': [], 'console_warnings': [], 'page_errors': [], 'failed_requests': [], 'loaded_files': [], 'states': {}}
    page.on('console', lambda m: (log['console_errors'] if m.type == 'error' else log['console_warnings'] if m.type == 'warning' else []).append(m.text))
    page.on('pageerror', lambda e: log['page_errors'].append(f'{e.name}: {e.message}'))
    page.on('requestfailed', lambda r: log['failed_requests'].append(f'{r.url} → {r.failure}'))
    page.on('requestfinished', lambda r: log['loaded_files'].append(r.url) if r.url.startswith('file:') else None)
    await ctx.add_init_script(INIT)
    await page.goto(url, wait_until='load')
    await page.wait_for_timeout(2500)
    audit = await page.evaluate('window.__audit')
    log['load_time_missing'] = sorted(set(audit['missing']))
    log['window_errors'] = audit['errors']
    log['has_namespace'] = await page.evaluate("typeof window.Cronache === 'object' ? Object.keys(window.Cronache) : null")
    log['view'] = await page.evaluate('document.body.dataset.v || null')
    styles = {}
    for name, step in STATES:
        try:
            if step and step.startswith('RESIZE:'):
                await page.set_viewport_size({'width': int(step.split(':')[1]), 'height': 900})
            elif step:
                await page.evaluate(step)
            await page.wait_for_timeout(350)
            log['states'][name] = await page.evaluate("({v: document.body.dataset.v || null, dialogs: [...document.querySelectorAll('dialog[open]')].map(d => d.id)})")
            if dump_styles:
                styles[name] = await page.evaluate(STYLE_DUMP)
        except Exception as e:
            log['states'][name] = 'ERRORE: ' + str(e)[:200]
    await browser.close()
    return log, styles

async def main():
    async with async_playwright() as pw:
        with_orig = ORIG not in (None, '', '-')
        proj_log, proj_styles = await run(pw, 'file://' + os.path.abspath(PROJ), 'progetto', with_orig)
        orig_log, orig_styles = await run(pw, 'file://' + os.path.abspath(ORIG), 'originale') if with_orig else (None, {})
    diffs = {}
    for state in (proj_styles if with_orig else []):
        a = dict(orig_styles.get(state, [])); b = dict(proj_styles[state])
        d = []
        for k in sorted(set(a) | set(b)):
            if k not in a or k not in b:
                d.append({'el': k, 'solo_in': 'progetto' if k in b else 'originale'}); continue
            for p in a[k]:
                if a[k][p] != b[k][p]: d.append({'el': k, 'prop': p, 'orig': a[k][p], 'proj': b[k][p]})
        diffs[state] = {'elements': len(b), 'differences': d[:60], 'n': len(d)}
    json.dump({'project': proj_log, 'original': orig_log, 'style_diffs': diffs}, open(OUT, 'w'), indent=1, ensure_ascii=False)

if __name__ == "__main__": asyncio.run(main())

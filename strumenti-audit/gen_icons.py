"""Genera le icone PNG di GRIMORIO dall'emblema reale (Core.APP_BRAND.crestSvg) con Chromium headless (Fase 11D).
Conservato nella Fase 11E: non fa parte dei controlli; si rilancia solo se l'emblema cambia, poi si ricontrollano
verifica.py e check_fase11d.py (icone e precache del Service Worker).
I colori sono quelli del tema predefinito «taverna» di css/theme.css (--bg, --acc, --gold2, --gold3).

uso (dalla radice del repository):  python strumenti-audit/gen_icons.py
"""
import asyncio, os, sys
from playwright.async_api import async_playwright

APP = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'Cronache-DND')
OUT = os.path.join(APP, 'assets', 'icons')
BG, GOLD, GOLD2, GOLD3 = '#0c0f12', '#d9a441', '#f0cf86', '#9c6f22'

# (file, lato, quota dell'emblema sul lato, angoli arrotondati?)
ICONS = [
    ('icon-192.png', 192, 0.80),
    ('icon-512.png', 512, 0.80),
    ('icon-maskable-512.png', 512, 0.60),   # cerchio dell'emblema ~55% del lato: ben dentro la zona sicura (80%)
    ('apple-touch-icon-180.png', 180, 0.74),
]

PAGE = """<!doctype html><html><head><style>
html,body{margin:0;padding:0;background:%(bg)s}
#c{width:%(s)dpx;height:%(s)dpx;display:grid;place-items:center;
 background:radial-gradient(circle at 50%% 42%%, color-mix(in srgb, %(g3)s 34%%, %(bg)s) 0%%, %(bg)s 68%%);}
#c svg{width:%(w)dpx;height:%(w)dpx;color:%(gold)s;filter:drop-shadow(0 0 %(glow)spx color-mix(in srgb, %(g2)s 45%%, transparent))}
</style></head><body><div id="c">%(svg)s</div></body></html>"""


async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(args=['--allow-file-access-from-files'])
        p = await b.new_page()
        await p.goto('file:///' + os.path.join(APP, 'index.html').replace(os.sep, '/'))
        svg = await p.evaluate("Cronache.Core.APP_BRAND.crestSvg('crest')")
        svg = svg.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ', 1)
        for name, size, q in ICONS:
            page = await b.new_page(viewport={'width': size, 'height': size}, device_scale_factor=1)
            w = round(size * q)
            await page.set_content(PAGE % dict(bg=BG, g3=GOLD3, g2=GOLD2, gold=GOLD, s=size, w=w, svg=svg, glow=max(2, round(size / 64))))
            await page.locator('#c').screenshot(path=os.path.join(OUT, name), omit_background=False)
            print(name, size, w)
        await b.close()

asyncio.run(main())

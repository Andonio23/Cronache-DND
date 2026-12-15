#!/usr/bin/env python3
"""Simulazione headless della Fase 9 (Caricamento PDF completo, «0 IA — Solo Libro», «Regola Ferrea: 0 Inventiva» e
8 Storie Pronte) via file:// (Chromium, nessuna rete reale, casualità fissata):
a) libreria: le 8 avventure (2 One-Shot, 2 Campagne Brevi, 2 Campagne Lunghe, 2 Episodiche) complete di autore,
   ispirazione, licenza e 4-6 scene ricche; filtri per tipologia nella Taverna (Tutte / One-Shot / Campagna Breve /
   Campagna Lunga / Episodica), regia della storia con «Regola Ferrea» predefinita; avvio giocabile in «0 IA — Solo
   Libro» anche con una chiave salvata (nessuna richiesta ai provider, Narratore offline, scene a mano), selettore a 3
   livelli nel Menu ≡; telefono 390×844;
b) pdf: un PDF reale di 7 pagine generato dal test viene letto da PDF.js (caricato solo al primo uso, senza Worker) con
   barra di avanzamento, diviso in capitoli con i numeri di pagina (l'indice con i puntini non conta, la sillabazione si
   ricompone), avvio dal capitolo scelto, Navigatore Capitoli nel Menu ≡ con «Cap. N • Pag. a-b», anteprima del testo
   reale, cambio capitolo, «📜 Pubblica Selezione / Intro in Cronaca» (brano selezionato o inizio del capitolo),
   persistenza; lettore di riserva in puro JS sullo stesso PDF (compresso e no); file .md con titoli e .txt senza titoli
   (blocchi da ~3.500 caratteri);
c) fedelta: in «Regola Ferrea» la richiesta al provider ha temperatura 0.15, il divieto assoluto di inventare e SOLO il
   capitolo attivo (nessun altro capitolo, mai l'intero PDF); in «Regia Adattiva» temperatura normale e senza Regola
   Ferrea; in «0 IA — Solo Libro» nessuna fetch verso provider IA (azioni, ✦ Opzioni); Storia Pronta in Regola Ferrea con
   la sola scena corrente; cfg.fedelta validato;
d) isolamento: libro, capitoli, pagine, nome del file e regia restano sul Master; Giocatore e Schermo Tavolo (contesti
   isolati, trasporto simulato) ricevono solo il brano pubblicato, mai il resto, nello stato JS, nel DOM, negli archivi o
   nei messaggi; un'azione del Giocatore in «0 IA» non produce chiamate all'IA.
uso: python -I runtime_fase9.py <index_progetto.html> <out.json> [cartella_screenshot]
(FASE9_ONLY=libreria,pdf,fedelta,isolamento per un solo scenario)
"""
import json, os, sys, asyncio, tempfile, zlib, textwrap
if os.path.isdir('/opt/pw-browsers'): os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH', '/opt/pw-browsers')
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from runtime_fase1 import Run
import runtime_fase3 as F3
import runtime_fase7 as F7

PROJ, OUT = sys.argv[1], sys.argv[2]
SHOTS = sys.argv[3] if len(sys.argv) > 3 else None
ONLY = set(filter(None, os.environ.get('FASE9_ONLY', '').split(',')))

ev, idle, act, prompt_of, setup = F7.ev, F7.idle, F7.act, F7.prompt_of, F7.setup
SCRIPT = "JSON.parse(JSON.stringify(Cronache.Core.game.scriptCampaign && { id: Cronache.Core.game.scriptCampaign.module.id, i: Cronache.Core.game.scriptCampaign.currentSceneIndex, done: Cronache.Core.game.scriptCampaign.completedScenes, n: Cronache.Core.game.scriptCampaign.module.scenes.length }))"
LAST_DM = "(() => { const d = Cronache.Core.game.log.filter(e => e.r === 'dm').at(-1); return d ? d.t : ''; })()"
SMALL = """(sel => [...document.querySelectorAll(sel)].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.height < 43.5 || r.width < 43.5); })
        .map(e => e.id || e.dataset.scf || e.dataset.fdl || e.dataset.scr || e.dataset.scv || e.tagName))"""
PROVIDERS = ('generativelanguage.googleapis.com', 'api.groq.com', 'openrouter.ai', 'api.mistral.ai', 'localhost', '127.0.0.1')
# conta i Web Worker creati (PDF.js deve lavorare sul thread principale: da file:// i Worker sono vietati)
WORKERS = r"""(() => { window.__workers = 0; const W = window.Worker; if (W) window.Worker = function (...a) { window.__workers++; return new W(...a); }; })();"""


async def shot(page, name):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        await page.screenshot(path=os.path.join(SHOTS, name + '.png'))


async def open_menu(page):
    if not await ev(page, "document.body.classList.contains('cl')"):
        await page.click('#cmenu')
        await page.wait_for_timeout(450)


async def close_menu(page):
    if await ev(page, "document.body.classList.contains('cl')"):
        await page.click('#cclose')
        await page.wait_for_timeout(350)


def watch_requests(page):
    """richieste verso i provider IA (qualunque metodo), registrate dal browser"""
    seen = []
    page.on('request', lambda req: seen.append(req.method + ' ' + req.url) if any(host in req.url for host in PROVIDERS) else None)
    return seen


# ======================= PDF di prova, generato qui (Helvetica, WinAnsiEncoding, flussi FlateDecode o in chiaro) =======================
def pdf_string(text):
    raw = text.encode('cp1252')
    return b'(' + raw.replace(b'\\', b'\\\\').replace(b'(', b'\\(').replace(b')', b'\\)') + b')'


def make_pdf(pages, compress=True):
    """pages: lista di pagine; ogni pagina è una lista di (corpo_in_punti, testo) dall'alto verso il basso ('' = riga vuota)"""
    objs = [b'<< /Type /Catalog /Pages 2 0 R >>', None, b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>']
    kids = []
    for lines in pages:
        y, ops = 800, []
        for size, text in lines:
            y -= size * 1.6 if size > 13 else size * 1.35
            if text:
                ops.append(b'BT /F1 %d Tf 1 0 0 1 56 %d Tm ' % (size, int(y)) + pdf_string(text) + b' Tj ET')
        data = b'\n'.join(ops)
        if compress:
            data = zlib.compress(data)
            objs.append(b'<< /Length %d /Filter /FlateDecode >>\nstream\n' % len(data) + data + b'\nendstream')
        else:
            objs.append(b'<< /Length %d >>\nstream\n' % len(data) + data + b'\nendstream')
        objs.append(b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents %d 0 R >>' % len(objs))
        kids.append(len(objs))
    objs[1] = b'<< /Type /Pages /Kids [' + b' '.join(b'%d 0 R' % k for k in kids) + b'] /Count %d >>' % len(kids)
    out, offsets = bytearray(b'%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'), []
    for i, body in enumerate(objs, 1):
        offsets.append(len(out))
        out += b'%d 0 obj\n' % i + body + b'\nendobj\n'
    xref = len(out)
    out += b'xref\n0 %d\n0000000000 65535 f \n' % (len(objs) + 1) + b''.join(b'%010d 00000 n \n' % o for o in offsets)
    out += b'trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n' % (len(objs) + 1, xref)
    return bytes(out)


def para(text):
    return [(11, line) for line in textwrap.wrap(text, 88)] + [(11, '')]


FILL = ("La strada sale tra i castagni e le case di pietra si stringono attorno alla piazza. Le lanterne oscillano nel vento della sera, "
        "i cani abbaiano da lontano e un odore di fumo e di pane caldo arriva dalle finestre socchiuse. ")
P1 = 'MARCA-CAP1-INTRO: la carovana arriva a Torrenera al tramonto, sotto un cielo color rame. ' + FILL * 2
P2 = FILL * 3
P3 = 'Il borgomastro Anselmo vi accoglie con un sorriso stanco e vi offre una stanza alla locanda. ' + FILL * 2
SECRET1 = 'MARCA-CAP1-SEGRETO: il borgomastro è un vampiro e la locanda è la sua dispensa.'
P4 = 'MARCA-CAP2-INTRO: la cripta dei sussurri si apre sotto la chiesa sconsacrata. ' + FILL * 3
P5 = FILL * 3
DEEP2 = 'MARCA-CAP2-PROFONDO: dietro il terzo sarcofago c\'è il passaggio verso il fiume.'
BRANO = 'MARCA-CAP3-BRANO: il patto si firma con una goccia di sangue sulla pietra nera.'
P6 = 'MARCA-CAP3-INTRO: nella torre spezzata vi attende la Dama Velata. ' + FILL
P7 = BRANO + ' ' + FILL
SECRET3 = 'MARCA-CAP3-SEGRETO: la Dama Velata è la figlia perduta del borgomastro.'
P8 = 'MARCA-EPILOGO: all\'alba Torrenera si sveglia libera, e le campane suonano per la prima volta dopo anni.'
TITLES = ["Capitolo 1: L'Arrivo a Torrenera", 'Capitolo 2: La Cripta dei Sussurri', 'Capitolo 3: Il Patto di Sangue', 'Epilogo']
BOOK_PAGES = [
    [(26, 'Le Ombre di Torrenera'), (14, "Un'avventura di prova per Cronache"), (11, ''), (11, 'Indice'),
     (11, TITLES[0] + ' ........ 2'), (11, TITLES[1] + ' ........ 4'), (11, TITLES[2] + ' ........ 6'), (11, 'Epilogo ........ 7')],
    [(20, TITLES[0]), *para(P1), *para(P2)],
    [*para(P3), *para(SECRET1)],
    [(20, TITLES[1]), *para(P4), (11, 'Sull\'altare brilla un antico candela-'), (11, 'bro d\'argento coperto di ragnatele.'), (11, '')],
    [*para(P5), *para(DEEP2)],
    [(20, TITLES[2]), *para(P6), *para(P7), *para(SECRET3)],
    [(20, TITLES[3]), *para(P8)],
]
LABELS = ['Cap. 1 • Pag. 2-3 — ' + TITLES[0], 'Cap. 2 • Pag. 4-5 — ' + TITLES[1], 'Cap. 3 • Pag. 6 — ' + TITLES[2], 'Cap. 4 • Pag. 7 — ' + TITLES[3]]
TMP = tempfile.mkdtemp(prefix='fase9-')
PDF_PATH = os.path.join(TMP, 'Le_Ombre_di_Torrenera.pdf')
open(PDF_PATH, 'wb').write(make_pdf(BOOK_PAGES))
PLAIN_PDF = make_pdf(BOOK_PAGES, compress=False)
MD_PATH = os.path.join(TMP, 'diario.md')
open(MD_PATH, 'w', encoding='utf-8').write('Appunti per il Master.\n\n# Il Mulino Rosso\n\n' + FILL * 2 + '\n\n# La Diga Spezzata\n\n' + FILL * 3 + '\n')
TXT = '\n\n'.join(f'Paragrafo {i + 1}. ' + FILL * 2 for i in range(30))

LOAD_BOOK = f"""(async () => {{ const lines = Cronache.Engine.textLines({json.dumps(TXT)}); const s = Cronache.Engine.splitBook(lines);
    return {{ mode: s.mode, n: s.chapters.length, sizes: s.chapters.map(c => c.text.length), all: s.chapters.map(c => c.text).join(' ').replace(/\\s+/g, ' ').trim(),
             titles: s.chapters.map(c => c.title), pages: s.chapters.map(c => c.pageStart + '-' + c.pageEnd) }}; }})()"""


async def upload_book(page, path=PDF_PATH, wait="document.querySelector('#pdfst').textContent.includes('capitol')"):
    await page.click('#pts')
    await page.wait_for_timeout(150)
    await page.click('#sctf')
    await page.wait_for_timeout(150)
    await page.set_input_files('#pdff', path)
    await F3.until(page, wait + " || document.querySelector('#pdfst').classList.contains('errt')", 15000)
    await page.wait_for_timeout(200)


async def select_text(page, box, needle):
    """seleziona nell'anteprima del Navigatore la frase che contiene needle"""
    return await ev(page, f"""(() => {{ const pv = document.querySelector('{box} [data-scrpv]'), needle = {json.dumps(needle)};
        const walker = document.createTreeWalker(pv, NodeFilter.SHOW_TEXT); let node;
        while ((node = walker.nextNode())) {{ const i = node.data.indexOf(needle); if (i < 0) continue;
          const r = document.createRange(); r.setStart(node, i); r.setEnd(node, i + needle.length);
          const s = getSelection(); s.removeAllRanges(); s.addRange(r); return s.toString(); }}
        return ''; }})()""")


# ======================= a) libreria: 8 storie, filtri, «0 IA — Solo Libro» =======================
EXPECTED = [('deliano', "La Tomba dell'Ordine Deliano", 'oneshot', 4), ('miscela', 'Una Miscela Molto Potente', 'oneshot', 4),
            ('pecora', 'La Caccia alla Pecora Selvaggia', 'breve', 5), ('caveau', 'Il Caveau del Maestro', 'breve', 5),
            ('dannati', "L'Esercito dei Dannati", 'lunga', 6), ('pinargento', 'La Guardia di Pinargento', 'lunga', 6),
            ('phlan', 'Spedizioni a Phlan', 'episodica', 5), ('radiceprofonda', 'Le Rovine di Radiceprofonda', 'episodica', 5)]


async def library_run(pw, run):
    browser, ctx, page = await setup(pw, run, [])
    seen = watch_requests(page)
    st = await ev(page, """({ cats: Cronache.Data.CAMPAIGN_CATEGORIES.map(c => c[0]), modes: Cronache.Data.FIDELITY_MODES.map(m => m[0] + ':' + m[1]),
        lib: Cronache.Data.CAMPAIGNS.map(m => ({ id: m.id, title: m.title, cat: m.category, n: m.scenes.length, credit: !!(m.author && m.inspiredBy && m.license && m.license.includes('SRD 5.1')),
          syn: m.synopsis.length, lv: m.levelRange, tone: m.tone,
          ok: m.scenes.every(s => s.id && s.title && s.readAloud.length > 200 && s.dmNotes.length > 150 && Array.isArray(s.npcs) && s.npcs.every(n => n.name && n.voice && n.attitude && n.knows)
            && s.advanceCondition && typeof s.nextSceneId === 'string' && s.quickActions.length === 3
            && (s.encounter === null || (s.encounter.map && s.encounter.mapName && s.encounter.foes.every(f => f.n >= 1 && Cronache.Data.BESTIARY.some(b => b.nome === f.key))))),
          fights: m.scenes.filter(s => s.encounter).length,
          chain: m.scenes.every((s, i) => s.nextSceneId === (m.scenes[i + 1] ? m.scenes[i + 1].id : '')),
          clean: (() => { const c = Cronache.Core.cleanScriptModule(m); return JSON.stringify(c.scenes) === JSON.stringify(m.scenes) && c.author === m.author && c.license === m.license && c.inspiredBy === m.inspiredBy && c.category === m.category; })() })) })""")
    got = [(m['id'], m['title'], m['cat'], m['n']) for m in st['lib']]
    run.check('libreria: 8 avventure complete, 2 per tipologia (One-Shot, Campagna Breve, Campagna Lunga, Episodica) con 4-6 scene',
              got == EXPECTED and st['cats'] == ['oneshot', 'breve', 'lunga', 'episodica'], got)
    run.check('ogni avventura ha autore, ispirazione dichiarata, licenza (SRD 5.1), livelli, tono e sinossi',
              all(m['credit'] and m['syn'] > 150 and m['lv'] and m['tone'] for m in st['lib']), [m['id'] for m in st['lib'] if not m['credit']])
    run.check('ogni scena ha readAloud, dmNotes, PNG completi, scontro SRD o nessuno, condizione, scena successiva concatenata e 3 azioni; almeno 3 scontri per storia',
              all(m['ok'] and m['chain'] and m['fights'] >= 3 for m in st['lib']), [(m['id'], m['ok'], m['chain'], m['fights']) for m in st['lib']])
    run.check('le storie passano intatte da Core.cleanScriptModule (anche autore, ispirazione, licenza, tipologia)', all(m['clean'] for m in st['lib']), [m['id'] for m in st['lib'] if not m['clean']])
    run.check('regia a 3 livelli: «0 IA — Solo Libro», «Regola Ferrea (0 Inventiva)», «Regia Adattiva»',
              st['modes'] == ['libro:0 IA — Solo Libro', 'ferrea:Regola Ferrea (0 Inventiva)', 'adattiva:Regia Adattiva'], st['modes'])
    # ---- Taverna: filtri per tipologia
    await page.click('#pts')
    await page.wait_for_timeout(150)
    st = await ev(page, """({ f: [...document.querySelectorAll('#scf [data-scf]')].map(b => b.dataset.scf + '|' + b.textContent.trim() + '|' + b.getAttribute('aria-pressed')),
        cards: [...document.querySelectorAll('#scg [data-sc]')].length, mode: document.querySelector('#scmode').value,
        opts: [...document.querySelectorAll('#scmode option')].map(o => o.value), tabs: [...document.querySelectorAll('#pps [data-scv]')].map(t => t.dataset.scv + ':' + t.textContent) })""")
    run.check('Taverna: filtri rapidi Tutte / One-Shot / Campagna Breve / Campagna Lunga / Episodica con il numero di storie',
              st['f'] == ['tutte|Tutte 8|true', 'oneshot|One-Shot 2|false', 'breve|Campagna Breve 2|false', 'lunga|Campagna Lunga 2|false', 'episodica|Episodica 2|false'] and st['cards'] == 8, st)
    run.check('regia della storia scelta nella Taverna, «Regola Ferrea» predefinita; terza scheda «📄 Carica PDF / Copione»',
              st['mode'] == 'ferrea' and st['opts'] == ['libro', 'ferrea', 'adattiva'] and st['tabs'][2] == 'pdf:📄 Carica PDF / Copione', st)
    shown = {}
    for cat in ('oneshot', 'breve', 'lunga', 'episodica', 'tutte'):
        await page.click(f'#scf [data-scf="{cat}"]')
        await page.wait_for_timeout(120)
        shown[cat] = await ev(page, """({ ids: [...document.querySelectorAll('#scg [data-sc]')].map(c => c.dataset.sc), cats: [...new Set([...document.querySelectorAll('#scg [data-sc]')].map(c => c.dataset.cat))],
            on: document.querySelector('#scf [aria-pressed=true]').dataset.scf, sel: document.querySelector('#scg [aria-checked=true]')?.dataset.sc, h: document.querySelector('#scp h2').textContent,
            kind: document.querySelector('#scg [aria-checked=true] .sck')?.textContent })""")
    run.check('ogni filtro mostra solo le 2 storie della tipologia (e «Tutte» le 8), con la tipologia sulla card',
              shown['oneshot']['ids'] == ['deliano', 'miscela'] and shown['breve']['ids'] == ['pecora', 'caveau'] and shown['lunga']['ids'] == ['dannati', 'pinargento']
              and shown['episodica']['ids'] == ['phlan', 'radiceprofonda'] and len(shown['tutte']['ids']) == 8 and all(len(v['cats']) == 1 for k, v in shown.items() if k != 'tutte')
              and shown['lunga']['kind'] == 'Campagna Lunga' and shown['tutte']['on'] == 'tutte', shown)
    run.check('cambiando filtro la storia scelta segue l\'elenco e l\'anteprima si aggiorna',
              shown['oneshot']['sel'] == 'deliano' and shown['breve']['sel'] == 'pecora' and shown['episodica']['h'] == 'Spedizioni a Phlan', {k: v['sel'] for k, v in shown.items()})
    await page.click('#scf [data-scf="oneshot"]')
    await page.click('#scg [data-sc="deliano"]')
    st = await ev(page, "({ cr: document.querySelector('#scp .sccr').textContent, go: document.querySelector('#scgo').textContent, apr: document.querySelector('#scp .apr').textContent })")
    run.check('anteprima con tipologia, ispirazione dichiarata, autore e licenza', 'One-Shot' in st['apr'] and 'Ispirata a' in st['cr'] and 'Matt Colville' in st['cr'] and 'CC-BY-4.0' in st['cr'], st)
    small = await ev(page, SMALL + "('#scf button, #scmode, #pps [data-scv], #scgo')")
    run.check('filtri e comandi della Taverna da almeno 44×44px', not small, small)
    await shot(page, 'f9-taverna-filtri')
    # ---- avvio in «0 IA — Solo Libro» con una chiave salvata
    await page.select_option('#scmode', 'libro')
    await page.wait_for_timeout(100)
    note = await ev(page, "document.querySelector('#scp .apk').textContent")
    run.check('con «0 IA» l\'anteprima avvisa che si gioca senza IA', 'senza IA' in note, note)
    s1 = await ev(page, "JSON.parse(JSON.stringify(Cronache.Data.CAMPAIGNS.find(m => m.id === 'deliano').scenes))")
    await page.click('#scgo')
    await page.wait_for_timeout(900)
    if await ev(page, 'Cronache.UI.tourStep') >= 0: await page.click('#tourskip')
    st = await ev(page, f"""({{ sc: {SCRIPT}, fd: Cronache.Core.game.cfg.fedelta, eff: Cronache.AI.fidelity(), bo: Cronache.AI.bookOnly(), hp: Cronache.UI.hasProvider(),
        keys: Cronache.Core.providers.some(p => p.on && p.key), t: {LAST_DM} }})""")
    run.check('avvio immediato in «0 IA — Solo Libro» anche con una chiave salvata: Scena 1 in cronaca, nessun provider in uso',
              st['sc'] and st['sc']['id'] == 'deliano' and st['sc']['i'] == 0 and st['fd'] == 'libro' and st['eff'] == 'libro' and st['bo'] and not st['hp'] and st['keys']
              and s1[0]['readAloud'] in st['t'], st)
    await page.click('#qa [data-qa="0"]')
    await page.wait_for_timeout(400)
    await idle(page)
    await act(page, 'Chiedo alla vedova Ortensia del frutteto.')
    st = await ev(page, "Cronache.Core.game.log.slice(-4).map(e => e.r)")
    run.check('azioni (anche rapide) ricevono il Narratore offline e nessuna richiesta parte verso i provider IA',
              st == ['pg', 'dm', 'pg', 'dm'] and run.n == 0 and not seen, {'log': st, 'calls': run.n, 'req': seen[:3]})
    await page.click('#opt')
    await page.wait_for_timeout(600)
    await idle(page)
    err = await ev(page, "document.querySelector('#err').textContent")
    run.check('«✦ Opzioni» in «0 IA» non chiama l\'IA e spiega il perché', not seen and run.n == 0 and 'Solo Libro' in err, {'err': err, 'req': seen[:3]})
    await open_menu(page)
    st = await ev(page, """({ b: [...document.querySelectorAll('#fdl [data-fdl]')].map(b => b.dataset.fdl + ':' + b.getAttribute('aria-checked') + (b.disabled ? ':off' : '')),
        sec: document.querySelector('#fdl').closest('.msec').querySelector('h4').textContent, note: document.querySelector('#fdl .fdln').textContent,
        rg: document.querySelector('#scrm .rgnote:last-child').textContent })""")
    run.check('Menu ≡ → Regia IA: selettore a 3 livelli con «0 IA — Solo Libro» attivo',
              st['b'] == ['libro:true', 'ferrea:false', 'adattiva:false'] and st['sec'] == 'Regia IA & Voce/Musica' and 'Nessuna chiamata' in st['note'] and 'Solo Libro' in st['rg'], st)
    small = await ev(page, SMALL + "('#fdl button, #scrm button, #scrm select')")
    run.check('selettore di regia e Copione Attivo con comandi da almeno 44×44px', not small, small)
    await page.click('#scrm [data-scr="next"]')
    await page.wait_for_timeout(250)
    st = await ev(page, f"({{ sc: {SCRIPT}, t: {LAST_DM} }})")
    run.check('in «0 IA» il Master guida la storia con le scene: «Succ. ▶» pubblica la Scena 2', st['sc']['i'] == 1 and s1[1]['readAloud'] in st['t'] and not seen, st['sc'])
    await shot(page, 'f9-zero-ia-menu')
    # ---- da «0 IA» alla Regola Ferrea: l'IA torna disponibile, a temperatura 0.15
    await page.click('#fdl [data-fdl="ferrea"]')
    await page.wait_for_timeout(200)
    await close_menu(page)
    await act(page, 'Scendo nella voragine con la corda.')
    body = run.bodies[-1] if run.bodies else '{}'
    temp = json.loads(body).get('temperature') if body.startswith('{') else None
    run.check('passando a «Regola Ferrea» il Narratore IA risponde (una chiamata, temperatura 0.15)', run.n == 1 and temp == 0.15 and await ev(page, 'Cronache.Core.game.cfg.fedelta') == 'ferrea', {'calls': run.n, 'temp': temp})
    await browser.close()

    # telefono: filtri e selettore di regia senza uscire dallo schermo
    run2 = Run('libreria-telefono')
    browser, ctx, page = await setup(pw, run2, [], viewport=(390, 844), touch=True)
    await page.tap('#pts')
    await page.wait_for_timeout(200)
    await page.tap('#scf [data-scf="episodica"]')
    await page.wait_for_timeout(150)
    st = await ev(page, """({ sw: document.documentElement.scrollWidth, small: """ + SMALL + """('#scf button, #pps [data-scv], #scmode, #schero'),
        out: [...document.querySelectorAll('#scf button, #scg [data-sc]')].filter(c => c.getBoundingClientRect().right > 391).length, cards: document.querySelectorAll('#scg [data-sc]').length })""")
    run2.check('telefono 390×844: filtri per tipologia e regia senza scorrimento orizzontale, comandi da 44px', st['sw'] <= 390 and not st['small'] and not st['out'] and st['cards'] == 2, st)
    await shot(page, 'f9-taverna-telefono')
    await browser.close()
    run.checks += run2.checks
    run.errors += run2.errors


# ======================= b) PDF: lettura, capitoli con pagine, navigatore, pubblicazione =======================
async def pdf_run(pw, run):
    browser, ctx, page = await setup(pw, run, [], (WORKERS,))
    seen = watch_requests(page)
    files = []
    page.on('request', lambda req: files.append(req.url.split('/')[-1]) if req.url.startswith('file:') and '/vendor/' in req.url else None)
    st = await ev(page, "({ lib: typeof window.pdfjsLib, tag: !!document.querySelector('script[src*=\"vendor/pdf\"]') })")
    run.check('PDF.js non si carica all\'avvio (solo al primo PDF)', st == {'lib': 'undefined', 'tag': False}, st)
    await upload_book(page)
    st = await ev(page, """({ st: document.querySelector('#pdfst').textContent, v: document.querySelector('#pdfp').value, max: document.querySelector('#pdfp').max,
        bar: !document.querySelector('#pdfbar').hidden, ch: [...document.querySelectorAll('#pdfch option')].map(o => o.textContent), li: document.querySelectorAll('#pdfl li').length,
        title: document.querySelector('#pdft').value, lib: typeof window.pdfjsLib, workers: window.__workers, go: !document.querySelector('#pdfres').hidden })""")
    run.check('PDF di 7 pagine letto da PDF.js con barra di avanzamento (7/7) e stato «7 pagine lette: 4 capitoli riconosciuti dai titoli»',
              st['bar'] and st['v'] == 7 and st['max'] == 7 and st['st'].startswith('7 pagine lette: 4 capitoli riconosciuti dai titoli') and st['lib'] == 'object', st)
    run.check('capitoli estratti con i numeri di pagina (l\'indice con i puntini non crea capitoli)', st['ch'] == LABELS and st['li'] == 4, st['ch'])
    run.check('PDF.js lavora senza Web Worker (compatibile con file://) e solo da vendor/, senza rete', st['workers'] == 0 and sorted(set(files)) == ['pdf.min.js', 'pdf.worker.min.js'] and not seen, {'w': st['workers'], 'files': files})
    run.check('titolo proposto dal nome del file e pulsante d\'avvio', st['title'] == 'Le Ombre di Torrenera' and st['go'], st['title'])
    small = await ev(page, SMALL + "('#pdfres button, #pdfres select, #pdfres input, #pps [data-scv]')")
    run.check('comandi della scheda PDF da almeno 44×44px', not small, small)
    await shot(page, 'f9-pdf-taverna')
    await page.select_option('#scmode', 'ferrea')
    await page.click('#pdfgo')
    await page.wait_for_timeout(900)
    if await ev(page, 'Cronache.UI.tourStep') >= 0: await page.click('#tourskip')
    st = await ev(page, f"""(() => {{ const sc = Cronache.Core.game.scriptCampaign, m = sc.module;
        return {{ sc: {SCRIPT}, book: m.book, title: m.title, pages: m.scenes.map(s => s.pageStart + '-' + s.pageEnd), titles: m.scenes.map(s => s.title),
                 t1: m.scenes[0].text, t2: m.scenes[1].text, t: {LAST_DM}, fd: Cronache.Core.game.cfg.fedelta, log: Cronache.Core.game.log.length }}; }})()""")
    run.check('partita dal libro: modulo con 4 capitoli, pagine 2-3 / 4-5 / 6-6 / 7-7 e dati del PDF',
              st['sc']['n'] == 4 and st['sc']['i'] == 0 and st['pages'] == ['2-3', '4-5', '6-6', '7-7'] and st['titles'] == TITLES
              and st['book'] == {'name': 'Le_Ombre_di_Torrenera.pdf', 'kind': 'pdf', 'pages': 7, 'parser': 'pdf.js'} and st['fd'] == 'ferrea', st)
    run.check('testo reale estratto: accenti, paragrafi, sillabazione ricomposta («candelabro»), segreti nel testo del capitolo',
              'è un vampiro' in st['t1'] and 'MARCA-CAP1-SEGRETO' in st['t1'] and 'candelabro d\'argento' in st['t2'] and '\n\n' in st['t1'] and 'MARCA-CAP2' not in st['t1'], st['t2'][-200:])
    run.check('in cronaca solo l\'inizio del Capitolo 1 (titolo e primi paragrafi), non i segreti più avanti',
              st['log'] == 1 and st['t'].startswith('**' + TITLES[0] + '**') and 'MARCA-CAP1-INTRO' in st['t'] and 'MARCA-CAP1-SEGRETO' not in st['t'], st['t'][:160])
    # ---- Navigatore Capitoli nel Menu ≡
    await open_menu(page)
    st = await ev(page, """(() => { const m = document.querySelector('#scrm');
        return { opts: [...m.querySelectorAll('[data-scrsel] option')].map(o => o.textContent), n: m.querySelector('[data-scrn]').textContent, lab: m.querySelector('.scrsel span').textContent,
                 pv: m.querySelector('[data-scrpv]').textContent, btn: m.querySelector('[data-scr=intro]').textContent, notes: !!m.querySelector('.scrnotes') }; })()""")
    run.check('Menu ≡ → Navigatore Capitoli PDF: tendina con «Cap. N • Pag. a-b», «Capitolo 1 di 4», anteprima del testo reale',
              st['opts'] == LABELS and st['n'] == 'Capitolo 1 di 4' and st['lab'] == 'Navigatore Capitoli' and 'MARCA-CAP1-SEGRETO' in st['pv'] and 'MARCA-CAP2' not in st['pv']
              and st['btn'] == '📜 Pubblica Selezione / Intro in Cronaca' and not st['notes'], st)
    await page.select_option('#scrm [data-scrsel]', '2')
    await page.wait_for_timeout(250)
    st = await ev(page, f"({{ sc: {SCRIPT}, n: document.querySelector('#scrm [data-scrn]').textContent, pv: document.querySelector('#scrm [data-scrpv]').textContent, log: Cronache.Core.game.log.length }})")
    run.check('cambio capitolo dalla tendina: Capitolo 3 di 4 attivo, anteprima aggiornata, nulla pubblicato da solo',
              st['sc']['i'] == 2 and st['n'] == 'Capitolo 3 di 4' and BRANO in st['pv'] and 'MARCA-CAP1' not in st['pv'] and st['log'] == 1, st['sc'])
    picked = await select_text(page, '#scrm', BRANO)
    await page.click('#scrm [data-scr="intro"]')
    await page.wait_for_timeout(250)
    st = await ev(page, f"({{ t: {LAST_DM}, n: Cronache.Core.game.log.length, dom: [...document.querySelectorAll('#log .m.dm')].at(-1).textContent, sel: getSelection().toString() }})")
    run.check('«📜 Pubblica Selezione»: in cronaca esattamente il brano selezionato nell\'anteprima, senza IA',
              picked == BRANO and st['t'] == BRANO and st['n'] == 2 and BRANO[18:60] in st['dom'] and run.n == 0 and not st['sel'], st)
    await page.click('#scrm [data-scr="intro"]')
    await page.wait_for_timeout(250)
    st = await ev(page, f"({{ t: {LAST_DM}, n: Cronache.Core.game.log.length }})")
    run.check('senza selezione lo stesso pulsante pubblica l\'intro del capitolo attivo',
              st['n'] == 3 and st['t'].startswith('**' + TITLES[2] + '**') and 'MARCA-CAP3-INTRO' in st['t'] and run.n == 0, st['t'][:120])
    small = await ev(page, SMALL + "('#scrm button, #scrm select')")
    run.check('Navigatore Capitoli con comandi da almeno 44×44px', not small, small)
    await shot(page, 'f9-navigatore-capitoli')
    await page.click('#scrm [data-scr="next"]')
    await page.wait_for_timeout(250)
    st = await ev(page, f"({{ sc: {SCRIPT}, t: {LAST_DM} }})")
    run.check('«Succ. ▶» porta all\'Epilogo (Capitolo 4) e ne pubblica l\'inizio', st['sc']['i'] == 3 and st['sc']['done'] == ['cap3'] and 'MARCA-EPILOGO' in st['t'], st)
    await close_menu(page)
    # ---- persistenza
    saved = await ev(page, SCRIPT)
    await page.reload(wait_until='load')
    await page.wait_for_timeout(1200)
    await ev(page, "document.querySelector('#cont') && !document.querySelector('#cont').hidden && document.querySelector('#cont').click()")
    await page.wait_for_timeout(900)
    st = await ev(page, f"({{ sc: {SCRIPT}, book: Cronache.Core.game.scriptCampaign.module.book.pages, txt: Cronache.Core.game.scriptCampaign.module.scenes[2].text.includes('MARCA-CAP3-SEGRETO'), fd: Cronache.Core.game.cfg.fedelta }})")
    run.check('dopo il ricaricamento il libro riprende dallo stesso capitolo, con testo, pagine e regia', st['sc'] == saved and st['book'] == 7 and st['txt'] and st['fd'] == 'ferrea', st)
    # ---- lettore di riserva in puro JS sullo stesso PDF (compresso e in chiaro)
    plain = list(PLAIN_PDF)
    deflated = list(open(PDF_PATH, 'rb').read())
    st = await page.evaluate("""async ([a, b]) => { const out = [];
        for (const bytes of [a, b]) { const raw = await Cronache.Engine.parseSimplePdf(new Uint8Array(bytes)); const s = Cronache.Engine.splitBook(raw.lines);
          out.push({ pages: raw.pages, parser: raw.parser, titles: s.chapters.map(c => c.title), range: s.chapters.map(c => c.pageStart + '-' + c.pageEnd), t2: s.chapters[1] && s.chapters[1].text }); }
        return out; }""", [deflated, plain])
    run.check('lettore di riserva in puro JS (FlateDecode e flussi in chiaro): stessi 4 capitoli con le stesse pagine',
              all(r['pages'] == 7 and r['parser'] == 'interno' and r['titles'] == TITLES and r['range'] == ['2-3', '4-5', '6-6', '7-7'] and 'candelabro' in (r['t2'] or '') for r in st), st)
    st = await ev(page, LOAD_BOOK)
    run.check('testo senza titoli: ripiego a blocchi da ~3.500 caratteri, a fine paragrafo, senza perdere testo',
              st['mode'] == 'blocchi' and st['n'] == 4 and all(3000 <= n <= 5600 for n in st['sizes'][:-1]) and 0 < st['sizes'][-1] <= 5600 and st['all'] == TXT.replace('\n\n', ' ').replace('  ', ' ').strip()
              and st['titles'][:2] == ['Parte 1: Paragrafo 1', 'Parte 2: Paragrafo 9'], {k: st[k] for k in ('mode', 'n', 'sizes', 'titles')})
    await browser.close()
    # ---- file .md con titoli «# …» dalla Taverna
    run2 = Run('pdf-markdown')
    browser, ctx, page = await setup(pw, run2, [])
    await upload_book(page, MD_PATH)
    st = await ev(page, "({ st: document.querySelector('#pdfst').textContent, ch: [...document.querySelectorAll('#pdfch option')].map(o => o.textContent), bar: document.querySelector('#pdfp').value })")
    run2.check('file .md: testo letto e diviso dai titoli «# …», con l\'introduzione come primo capitolo solo se abbastanza lunga',
               st['st'].startswith('Testo letto: 2 capitoli') and st['ch'] == ['Cap. 1 • Pag. 1 — Il Mulino Rosso', 'Cap. 2 • Pag. 1 — La Diga Spezzata'] and st['bar'] == 1, st)
    await browser.close()
    run.checks += run2.checks
    run.errors += run2.errors


# ======================= c) Regola Ferrea, Regia Adattiva e 0 IA: ciò che parte (o non parte) verso l'IA =======================
async def fidelity_run(pw, run):
    browser, ctx, page = await setup(pw, run, [])
    seen = watch_requests(page)
    await upload_book(page)
    await page.click('#pdfgo')
    await page.wait_for_timeout(900)
    if await ev(page, 'Cronache.UI.tourStep') >= 0: await page.click('#tourskip')
    run.check('libro avviato in «Regola Ferrea» (predefinita) senza chiamate all\'IA', await ev(page, 'Cronache.AI.fidelity()') == 'ferrea' and run.n == 0 and not seen)
    await ev(page, "Cronache.UI.chooseScene(1)")
    await act(page, 'Scendo nella cripta e ascolto i sussurri.')
    body = run.bodies[-1] if run.bodies else '{}'
    data = json.loads(body)
    prompt = prompt_of(body)
    need = ['REGOLA FERREA: 0 INVENTIVA', 'divieto assoluto di inventare PNG, luoghi, indizi, mostri', 'MODALITÀ COPIONE FEDELE', 'TESTO ATTIVO — CAPITOLO 2 di 4: ' + TITLES[1] + ' (pag. 4–5)',
            'MARCA-CAP2-INTRO', 'MARCA-CAP2-PROFONDO', 'candelabro']
    run.check('«Regola Ferrea»: temperatura 0.15 e istruzioni anti-invenzione nel system prompt', data.get('temperature') == 0.15 and all(n in prompt for n in need), [n for n in need if n not in prompt])
    banned = ['MARCA-CAP1-SEGRETO', 'MARCA-CAP3', 'MARCA-EPILOGO', 'Dama Velata', TITLES[2], 'è un vampiro']
    run.check('il payload contiene esclusivamente il capitolo attivo: nessun altro capitolo e mai l\'intero PDF', not [b for b in banned if b in body] and len(body) < 60000, [b for b in banned if b in body])
    # Regia Adattiva
    await open_menu(page)
    await page.click('#fdl [data-fdl="adattiva"]')
    await close_menu(page)
    await act(page, 'Esamino il terzo sarcofago.')
    body = run.bodies[-1]
    data = json.loads(body)
    prompt = prompt_of(body)
    run.check('«Regia Adattiva»: temperatura normale (0.85), senza Regola Ferrea, sempre con il solo capitolo attivo',
              data.get('temperature') == 0.85 and 'REGOLA FERREA' not in prompt and 'MARCA-CAP2-PROFONDO' in prompt and not [b for b in banned if b in body], data.get('temperature'))
    # 0 IA — Solo Libro
    await open_menu(page)
    await page.click('#fdl [data-fdl="libro"]')
    await close_menu(page)
    calls, before = run.n, len(seen)
    await act(page, 'Grido nel buio della cripta.')
    await page.click('#opt')
    await page.wait_for_timeout(500)
    await idle(page)
    st = await ev(page, "({ log: Cronache.Core.game.log.slice(-2).map(e => e.r), bo: Cronache.AI.bookOnly(), direct: (async () => { try { await Cronache.AI.askAI('x', [{ role: 'user', content: 'y' }]); return 'chiamata'; } catch (e) { return e.message; } })() })")
    direct = await ev(page, "(async () => { try { await Cronache.AI.askAI('x', [{ role: 'user', content: 'y' }]); return 'chiamata'; } catch (e) { return e.message; } })()")
    await page.wait_for_timeout(300)
    run.check('«0 IA — Solo Libro»: nessuna fetch verso provider IA (azione, ✦ Opzioni, chiamata diretta ad AI.askAI)',
              run.n == calls and len(seen) == before and st['bo'] and st['log'] == ['pg', 'dm'] and 'Solo Libro' in direct, {'calls': run.n - calls, 'req': seen[before:][:3], 'direct': direct})
    await browser.close()
    # Storia Pronta in Regola Ferrea: sola scena corrente
    run2 = Run('fedelta-storia')
    browser, ctx, page = await setup(pw, run2, [])
    await page.click('#pts')
    await page.click('#scg [data-sc="pecora"]')
    await page.click('#scgo')
    await page.wait_for_timeout(900)
    if await ev(page, 'Cronache.UI.tourStep') >= 0: await page.click('#tourskip')
    sc = await ev(page, "JSON.parse(JSON.stringify(Cronache.Data.CAMPAIGNS.find(m => m.id === 'pecora').scenes))")
    await act(page, 'Chiedo alla pecora chi è davvero.')
    body = run2.bodies[-1] if run2.bodies else '{}'
    prompt = prompt_of(body)
    run2.check('Storia Pronta in «Regola Ferrea»: temperatura 0.15, regole anti-invenzione e solo la scena corrente',
               json.loads(body).get('temperature') == 0.15 and 'REGOLA FERREA: 0 INVENTIVA' in prompt and sc[0]['dmNotes'][:60] in prompt
               and not [s['dmNotes'][:50] for s in sc[1:] if s['dmNotes'][:50] in body], prompt[-300:])
    st = await ev(page, """(() => { const c = f => Cronache.Core.cleanCampaign({ pl: [{ nome: 'X' }], log: [], cfg: { fedelta: f } }).cfg.fedelta;
        return [c('libro'), c('ferrea'), c('adattiva'), c('zero'), c(7)]; })()""")
    run2.check('cfg.fedelta validato nei salvataggi (valori sconosciuti scartati)', st == ['libro', 'ferrea', 'adattiva', None, None], st)
    await browser.close()
    run.checks += run2.checks
    run.errors += run2.errors


# ======================= d) isolamento: libro e capitoli restano sul Master =======================
ISO_PUBLIC = 'BRANO-PUBBLICO: la nebbia sale dal fiume e copre il ponte.'
ISO_SECRETS = ['SEGRETO-CAP1-RESTO', 'SEGRETO-TITOLO-DUE', 'SEGRETO-CAP2', 'SEGRETO-CAP3', 'SEGRETO-NOMEFILE', 'SEGRETO-LIBRO']
ISO_BOOK = {
    'id': 'libro', 'custom': True, 'title': 'SEGRETO-LIBRO delle Nebbie', 'subtitle': 'PDF di 9 pagine', 'category': 'Libro / PDF', 'synopsis': 'Libro: 3 capitoli.',
    'book': {'name': 'SEGRETO-NOMEFILE.pdf', 'kind': 'pdf', 'pages': 9, 'parser': 'pdf.js'},
    'scenes': [
        {'id': 'cap1', 'title': 'Capitolo 1: Il ponte', 'readAloud': 'Il ponte di legno scricchiola.', 'text': ISO_PUBLIC + ' SEGRETO-CAP1-RESTO: il traghettatore mente su tutto.',
         'pageStart': 2, 'pageEnd': 4},
        {'id': 'cap2', 'title': 'Capitolo 2: SEGRETO-TITOLO-DUE', 'readAloud': 'SEGRETO-CAP2 apertura.', 'text': 'SEGRETO-CAP2: la palude nasconde una torre.', 'pageStart': 5, 'pageEnd': 7},
        {'id': 'cap3', 'title': 'Capitolo 3: La torre', 'readAloud': 'SEGRETO-CAP3 apertura.', 'text': 'SEGRETO-CAP3: il mago è già morto.', 'pageStart': 8, 'pageEnd': 9}]}
ISO_CAMPAIGN = {**F3.PARTY, 'regia': 'ai_full', 'cfg': {'cat': 'Libro / PDF', 'tipo': '', 'fedelta': 'libro'},
                'scriptCampaign': {'module': ISO_BOOK, 'currentSceneIndex': 0, 'completedScenes': [], 'strictScript': True}}


async def isolation_run(pw, run):
    asked = []

    def ai(body):
        asked.append(body)
        return '{}'
    browser = await pw.chromium.launch(args=['--allow-file-access-from-files'])
    bridge = F3.Bridge()
    try:
        ctxs, host, play, tv, code, ready = await F3.table(run, browser, bridge, campaign=ISO_CAMPAIGN, ai=ai)
        run.check('Master, Giocatore e Schermo Tavolo collegati su una partita guidata da un libro PDF', ready)
        if not ready: return
        st = await host.evaluate(f"({{ sc: {SCRIPT}, book: Cronache.Core.game.scriptCampaign.module.book.name, fd: Cronache.AI.fidelity() }})")
        run.check('il Master ha il libro (3 capitoli) in «0 IA — Solo Libro»', st['sc']['n'] == 3 and st['book'] == 'SEGRETO-NOMEFILE.pdf' and st['fd'] == 'libro', st)
        await open_menu(host)
        await host.evaluate("document.querySelector('#scrd').open = true")
        picked = await select_text(host, '#scrm', ISO_PUBLIC)
        await host.click('#scrm [data-scr="intro"]')
        await close_menu(host)
        for name, page in (('Giocatore', play), ('Schermo Tavolo', tv)):
            run.check(f'il brano pubblicato dal Master arriva a {name}', picked == ISO_PUBLIC and await F3.until(page, f"document.querySelector('#log').textContent.includes('la nebbia sale dal fiume')", 10000))
        await play.fill('#in', 'Attraverso il ponte con cautela.')
        await F3.click(play, '#go')
        run.check('l\'azione del Giocatore riceve la risposta del Master in «0 IA» senza alcuna chiamata all\'IA',
                  await F3.until(host, "Cronache.Core.game.log.filter(e => e.r === 'dm').length >= 2", 10000) and not asked, len(asked))
        await host.wait_for_timeout(600)
        host_all = await F3.everything(host)
        run.check('controprova: il Master conserva libro, capitoli, pagine e nome del file', all(x in host_all for x in ISO_SECRETS) and 'pageStart' in host_all,
                  [x for x in ISO_SECRETS if x not in host_all])
        await F3.shot(host, 'f9-isolamento-master')
        for name, page in (('Giocatore', play), ('Schermo Tavolo', tv)):
            found = await F3.everything(page)
            run.check(f'{name}: nessun testo dei capitoli non pubblicati, titolo, nome del file o pagine nello stato JS, nel DOM o negli archivi',
                      not [x for x in ISO_SECRETS if x in found] and 'scriptCampaign' not in found and 'pageStart' not in found and 'fedelta' not in found and ISO_PUBLIC in found,
                      [x for x in ISO_SECRETS + ['scriptCampaign', 'pageStart', 'fedelta'] if x in found])
            sent = F3.wire(bridge, page, code)
            run.check(f'{name}: nei messaggi ricevuti c\'è solo il brano pubblicato',
                      len(sent) > 200 and not [x for x in ISO_SECRETS if x in sent] and 'scriptCampaign' not in sent and 'pageStart' not in sent and 'fedelta' not in sent and 'BRANO-PUBBLICO' in sent,
                      [x for x in ISO_SECRETS if x in sent])
            st = await page.evaluate("""(() => { Cronache.UI.renderScriptPanel(); const f = document.querySelector('#fdl');
                return { key: 'scriptCampaign' in Cronache.Core.game, box: document.querySelector('#scrm').innerHTML, fdl: f.innerHTML, shown: f.getClientRects().length > 0 && !f.hidden,
                         nav: document.querySelectorAll('[data-scrsel], [data-scrpv]').length }; })()""")
            run.check(f'{name}: niente Navigatore Capitoli né selettore di regia', not st['key'] and st['box'] == '' and st['fdl'] == '' and not st['shown'] and st['nav'] == 0, st)
        await F3.shot(play, 'f9-isolamento-giocatore')
        for ctx in ctxs: await ctx.close()
    finally:
        bridge.stop()
        await browser.close()


SCENARIOS = (('libreria', library_run), ('pdf', pdf_run), ('fedelta', fidelity_run), ('isolamento', isolation_run))


async def main():
    async with async_playwright() as pw:
        runs = []
        for name, fn in SCENARIOS:
            if ONLY and name not in ONLY: continue
            run = Run(name)
            try:
                await asyncio.wait_for(fn(pw, run), 180)
            except Exception as e:
                run.errors.append(f'{name}: simulazione interrotta: {type(e).__name__}: {str(e).splitlines()[0][:300] if str(e) else ""}')
            runs.append(run)
    out = {'controlli': [c for r in runs for c in r.checks], 'errori': [e for r in runs for e in r.errors]}
    json.dump(out, open(OUT, 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    ok = sum(c['ok'] for c in out['controlli'])
    print(f"Fase 9: {ok}/{len(out['controlli'])} controlli superati, {len(out['errori'])} errori")
    if os.environ.get('AUDIT_VERBOSE'):
        sys.stdout.reconfigure(errors='replace')
        for c in out['controlli']: print('  ', 'OK ' if c['ok'] else 'KO ', c['controllo'], c.get('dettaglio', ''))
    for e in out['errori']: print('  -', e)
    sys.exit(1 if out['errori'] else 0)

if __name__ == '__main__': asyncio.run(main())

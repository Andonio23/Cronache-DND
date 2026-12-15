#!/usr/bin/env python3
"""Simulazione headless della Fase 3 (multigiocatore) via file://, senza rete reale.
Tre contesti Chromium ISOLATI (Master, Giocatore, Schermo Tavolo) collegati da un trasporto "bridge"
iniettato dal test con la stessa interfaccia di quelli veri (BroadcastChannel non collega contesti diversi);
tutto ciò che viaggia viene registrato, così si può controllare che cosa riceve ogni dispositivo.
Verifica: lobby (codice stanza, link, ruoli, reclamo e assegnazione dei PG, Pronto, riconnessione,
heartbeat), trasporto BroadcastChannel tra schede e adattatore PeerJS (con un Peer finto), CSP; isolamento
reale (note del Master, mostri sotto la nebbia e loro PF assenti da messaggi, stato JS, DOM e archivi dei
dispositivi); viste di Giocatore e Schermo Tavolo (anche senza mappa e su telefono); sync nei due versi
(chat, dadi, pedina, scheda, narrazione, iniziativa, nebbia), regia IA, scontro a turni, permessi,
ricarica e chiusura della stanza.
Uno scenario alla volta: FASE3_ONLY=statico,lobby,sync,ia,turni,schede,peerjs (AUDIT_VERBOSE=1 elenca i controlli).
Nessun errore in console.
uso: python -I runtime_fase3.py <index_progetto.html> <out.json> [cartella_screenshot]
"""
import json, os, re, sys, asyncio, tempfile, pathlib
if os.path.isdir('/opt/pw-browsers'): os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH', '/opt/pw-browsers')
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from runtime_test import INIT
from runtime_play import SEED, CAMPAIGN, sse

PROJ, OUT = sys.argv[1], sys.argv[2]
SHOTS = sys.argv[3] if len(sys.argv) > 3 else None
INDEX_URL = pathlib.Path(PROJ).resolve().as_uri()
ONLY = os.environ.get('FASE3_ONLY', '')

SECOND = {'nome': 'Borin', 'razza': 'Nano', 'classe': 'Chierico', 'livello': 3, 'background': 'Accolito',
          'car': {'FOR': 14, 'DES': 10, 'COS': 16, 'INT': 10, 'SAG': 16, 'CAR': 10}, 'pfmax': 27, 'pf': 27,
          'slot': [{'t': 4, 'u': 0, 'l': 'Cura ferite'}, {'t': 2, 'u': 0, 'l': ''}]}
PARTY = {**CAMPAIGN, 'pl': [CAMPAIGN['pl'][0], SECOND]}

# trasporto iniettato: stessa interfaccia di quelli veri, i messaggi passano da Python
BRIDGE = r"""
(() => {
  const links = new Map();
  window.__bridge = {
    mute: false,
    deliver(me, from, data) { const link = links.get(me); if (link) link.onMessage(from, JSON.parse(data)); }
  };
  document.addEventListener('DOMContentLoaded', () => {
    Cronache.Net.setTiming({ beat: 300, timeout: 2500 });
    Cronache.Net.setTransport({
      name: 'bridge',
      open(opts) {
        const me = opts.isHost ? 'host' : opts.id;
        links.set(me, opts);
        return window.__bridgeOpen(opts.code, me).then(() => ({
          kind: 'bridge',
          send(to, msg) { if (!window.__bridge.mute) window.__bridgeSend(opts.code, me, to, JSON.stringify(msg)); },
          close() { links.delete(me); }
        }));
      }
    });
  });
})();
"""


class Run:
    def __init__(self, name):
        self.name, self.checks, self.errors = name, [], []

    def check(self, label, ok, detail=''):
        self.checks.append({'controllo': label, 'ok': bool(ok), **({'dettaglio': str(detail)[:300]} if detail and not ok else {})})
        if not ok: self.errors.append(f'{self.name}: {label}' + (f' ({str(detail)[:300]})' if detail else ''))


class Bridge:
    """smista i messaggi tra le pagine, in ordine, e li registra"""
    def __init__(self):
        self.pages, self.queues, self.tasks, self.log = {}, {}, [], []

    async def attach(self, ctx):
        await ctx.expose_binding('__bridgeOpen', self._open)
        await ctx.expose_binding('__bridgeSend', self._send)

    def _open(self, source, code, me):
        self.pages[(code, me)] = source['page']

    def _send(self, source, code, me, to, data):
        self.log.append({'code': code, 'from': me, 'to': to, 'data': data})
        page = self.pages.get((code, to))
        if page is None or page.is_closed(): return
        if page not in self.queues:
            self.queues[page] = asyncio.Queue()
            self.tasks.append(asyncio.ensure_future(self._pump(page, self.queues[page])))
        self.queues[page].put_nowait((to, me, data))

    async def _pump(self, page, queue):
        while True:
            to, sender, data = await queue.get()
            try:
                await page.evaluate('([to, from, data]) => window.__bridge && window.__bridge.deliver(to, from, data)', [to, sender, data])
            except Exception:
                pass

    def stop(self):
        for task in self.tasks: task.cancel()


async def new_context(browser, run, bridge, name, viewport=(1366, 900), transport=True, ai=None):
    ctx = await browser.new_context(viewport={'width': viewport[0], 'height': viewport[1]}, reduced_motion='reduce')
    ctx.peer_requests = []
    # SEED fissa anche crypto.getRandomValues: qui servono identificativi diversi tra dispositivi
    await ctx.add_init_script("window.__random = crypto.getRandomValues.bind(crypto);")
    async def handle(route):
        req = route.request
        headers = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'}
        if req.method == 'OPTIONS':
            await route.fulfill(status=204, headers=headers)
        elif req.method == 'POST' and req.url.endswith('/chat/completions'):
            body = req.post_data or ''
            if ai is None: text = 'Il silenzio cala sulla piazza.'
            else: text = ai(body)
            await route.fulfill(status=200, headers={**headers, 'content-type': 'text/event-stream'}, body=sse(text))
        else:
            await route.fulfill(status=200, headers={**headers, 'content-type': 'application/json'}, body='{"data":[]}')
    async def peer_cloud(route):
        ctx.peer_requests.append(route.request.url)
        await route.abort()
    await ctx.route('https://api.groq.com/**', handle)
    await ctx.route('https://0.peerjs.com/**', peer_cloud)
    await ctx.add_init_script(SEED)
    await ctx.add_init_script("crypto.getRandomValues = window.__random;")
    if transport:
        await bridge.attach(ctx)
        await ctx.add_init_script(BRIDGE)
    await ctx.add_init_script(INIT)
    ctx.label = name
    return ctx


async def new_page(ctx, run, url=INDEX_URL):
    page = await ctx.new_page()
    page.on('console', lambda m: run.errors.append(f'{ctx.label}: console.error {m.text}') if m.type == 'error' and 'fonts.g' not in m.text else None)
    page.on('pageerror', lambda e: run.errors.append(f'{ctx.label}: {e.name}: {e.message}'))
    await page.goto(url, wait_until='load')
    await page.wait_for_timeout(900)
    return page


async def until(page, expression, timeout=6000):
    """attende che l'espressione JS diventi vera; restituisce True/False senza sollevare eccezioni.
    (page.wait_for_function usa eval nella pagina, che la CSP dell'app vieta)"""
    loop = asyncio.get_running_loop()
    end = loop.time() + timeout / 1000
    while True:
        try:
            if await page.evaluate('!!(' + expression + ')'): return True
        except Exception:
            pass
        if loop.time() > end: return False
        await asyncio.sleep(0.1)


async def import_campaign(page, data):
    handle = tempfile.NamedTemporaryFile('w', suffix='.json', delete=False, encoding='utf-8')
    json.dump(data, handle)
    handle.close()
    await page.set_input_files('#imp', handle.name)
    await page.wait_for_timeout(800)
    await page.evaluate("document.querySelector('#cont')?.click()")
    await page.wait_for_timeout(800)


async def shot(page, name):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        await page.screenshot(path=os.path.join(SHOTS, name + '.png'))


async def lobby(page):
    return await page.evaluate("JSON.parse(JSON.stringify(Cronache.Core.lobby))")


async def click(page, selector):
    await page.evaluate('s => { const el = document.querySelector(s); if (el) el.click(); }', selector)
    await page.wait_for_timeout(150)


async def open_room(host):
    await click(host, '#lobbyt')
    await click(host, '#lbhostb')
    await until(host, "Cronache.Core.lobby.role === 'host' && !!Cronache.Core.lobby.roomCode")
    return (await lobby(host))['roomCode']


async def join_player(page, name):
    await page.fill('#lbname', name)
    await click(page, '#lbplay')
    return await until(page, "Cronache.Core.lobby.role === 'client' && Cronache.Core.lobby.status === 'connesso'")


def peer(state, name):
    return next((p for p in state['peers'] if p['name'] == name), None)


# ===================================================================== scenari
async def static_checks(run, browser, bridge):
    html = open(PROJ, encoding='utf-8').read()
    csp = re.search(r'http-equiv="Content-Security-Policy" content="([^"]+)"', html).group(1)
    directives = {d.split()[0]: d.split()[1:] for d in csp.split(';') if d.strip()}
    run.check('CSP: script-src resta solo self e file:', directives.get('script-src') == ["'self'", 'file:'], directives.get('script-src'))
    connect = directives.get('connect-src', [])
    run.check('CSP: connect-src ammette il solo signaling di PeerJS', 'wss://0.peerjs.com' in connect and 'https://0.peerjs.com' in connect
              and not any(x in connect for x in ('wss:', 'https:', '*', 'ws:')), connect)
    run.check('nessuno script caricato da un CDN', not re.search(r'<script[^>]*src="(https?:)?//', html))
    run.check('PeerJS è copiato nel repository', os.path.isfile(os.path.join(os.path.dirname(PROJ), 'vendor', 'peerjs.min.js'))
              and os.path.isfile(os.path.join(os.path.dirname(PROJ), 'vendor', 'peerjs.LICENSE')))
    ctx = await new_context(browser, run, bridge, 'statico')
    page = await new_page(ctx, run)
    info = await page.evaluate("""() => ({peer: typeof window.Peer, net: !!Cronache.Net,
        codes: ['ab3k', 'CRONACHE-AB3K', ' cronache ab3k ', 'AB', 'AB3K9', 'AB0O'].map(c => Cronache.Net.normalizeRoomCode(c)),
        made: Array.from({length: 40}, () => Cronache.Net.makeRoomCode()),
        link: Cronache.Net.roomLink('CRONACHE-AB3K'), tv: Cronache.Net.roomLink('CRONACHE-AB3K', true), role: Cronache.Core.lobby.role,
        pg: (() => { const c = Cronache.Core.cleanCharacter({nome: 'X', ownerPeerId: 'abcdefghij0123456789', ownerName: 'Sam'});
                     const bad = Cronache.Core.cleanCharacter({nome: 'X', ownerPeerId: '<img>', ownerName: 'y'.repeat(99)});
                     return [c.ownerPeerId, c.ownerName, bad.ownerPeerId, bad.ownerName.length]; })()})""")
    run.check('libreria PeerJS caricata e livello Cronache.Net presente', info['peer'] == 'function' and info['net'], info)
    run.check('codici stanza normalizzati (CRONACHE-XXXX)', info['codes'] == ['CRONACHE-AB3K', 'CRONACHE-AB3K', 'CRONACHE-AB3K', '', '', ''], info['codes'])
    run.check('codici generati leggibili e diversi', all(re.fullmatch(r'CRONACHE-[A-HJ-NP-Z2-9]{4}', c) for c in info['made']) and len(set(info['made'])) > 35, info['made'][:3])
    run.check('link Giocatore e Schermo Tavolo relativi alla pagina', info['link'] == INDEX_URL + '?room=CRONACHE-AB3K'
              and info['tv'] == INDEX_URL + '?room=CRONACHE-AB3K&mode=display', (info['link'], info['tv']))
    run.check('senza lobby il ruolo è solo', info['role'] == 'solo')
    run.check('i PG conservano proprietario e nome (ripuliti)', info['pg'] == ['abcdefghij0123456789', 'Sam', '', 40], info['pg'])
    await ctx.close()


async def lobby_checks(run, browser, bridge):
    host_ctx = await new_context(browser, run, bridge, 'master')
    play_ctx = await new_context(browser, run, bridge, 'giocatore', viewport=(900, 900))
    tv_ctx = await new_context(browser, run, bridge, 'tavolo')
    host = await new_page(host_ctx, run)
    run.check('Lobby raggiungibile dalla schermata iniziale e in partita',
              await host.evaluate("!!document.querySelector('#home #lobbyb') && !!document.querySelector('#camps #lobbyt')"))
    await click(host, '#lobbyb')
    run.check('senza campagna aperta non si può ospitare', await host.evaluate("document.querySelector('#lobbyd').open && document.querySelector('#lbhostb').disabled"))
    await click(host, '#lbx')
    await import_campaign(host, PARTY)
    code = await open_room(host)
    run.check('il Master apre la stanza e vede il codice', re.fullmatch(r'CRONACHE-[A-Z2-9]{4}', code or '') is not None
              and code in await host.inner_text('#lobbyd'), code)
    links = await host.evaluate("[...document.querySelectorAll('#lbroom [data-lblink]')].map(i => i.value)")
    run.check('pulsanti e campi con i due link', links == [INDEX_URL + '?room=' + code, INDEX_URL + '?room=' + code + '&mode=display']
              and await host.evaluate("document.querySelectorAll('#lbroom [data-lbcopy]').length === 2"), links)

    play = await new_page(play_ctx, run, links[0])
    run.check('il link Giocatore apre la lobby con il codice precompilato',
              await until(play, f"document.querySelector('#lobbyd').open && document.querySelector('#lbcode').value === '{code}'"))
    run.check('il Giocatore entra nella stanza', await join_player(play, 'Sam'))
    run.check('il Giocatore vede i PG liberi del party',
              await until(play, "document.querySelectorAll('#lbroom [data-lbclaim]').length === 2"), await play.inner_text('#lobbyd'))
    await click(play, '#lbroom [data-lbclaim="1"]')
    owned = await until(host, "!!Cronache.Core.game.pl[1].ownerPeerId && Cronache.Core.game.pl[1].ownerName === 'Sam'")
    run.check('reclamo del PG: il Master registra proprietario e nome', owned)
    run.check('il PG reclamato risulta "tuo" al Giocatore', await until(play, "Cronache.Core.lobby.pgs.some(p => p.i === 1 && p.mine)"))

    tv = await new_page(tv_ctx, run, links[1])
    run.check('lo Schermo Tavolo entra subito dal link &mode=display',
              await until(tv, "Cronache.Core.lobby.role === 'display' && Cronache.Core.lobby.status === 'connesso'"))
    run.check('lo Schermo Tavolo non crea né reclama alcun PG',
              await host.evaluate("Cronache.Core.game.pl.length === 2 && !Cronache.Core.game.pl[0].ownerPeerId"))
    await until(host, "Cronache.Core.lobby.peers.length === 2")
    state = await lobby(host)
    run.check('il Master elenca Giocatore e Schermo Tavolo online',
              peer(state, 'Sam') and peer(state, 'Sam')['role'] == 'client' and peer(state, 'Sam')['online']
              and any(p['role'] == 'display' and p['online'] for p in state['peers']), state['peers'])
    run.check('elenco dispositivi a schermo con assegnazione del PG',
              await until(host, "document.querySelector('#lbroom [data-lbassign]')?.value === '1' && /Schermo Tavolo/.test(document.querySelector('#lbroom').textContent)"))

    await click(play, '#lbready')
    run.check('il toggle Pronto arriva al Master', await until(host, "Cronache.Core.lobby.peers.some(p => p.name === 'Sam' && p.ready)"))
    await shot(host, 'lobby-master')
    await shot(play, 'lobby-giocatore')

    # permessi di lobby: un PG di un altro non si può prendere
    await host.evaluate("(() => { const c = Cronache.Core.game.pl[0]; c.ownerPeerId = 'zzzzzzzzzzzzzzzzzzzz'; c.ownerName = 'Altra'; })()")
    await play.evaluate("Cronache.Net.claimPg(0)")
    await play.wait_for_timeout(600)
    run.check('il Giocatore non può prendere un PG di un altro',
              await host.evaluate("Cronache.Core.game.pl[0].ownerName === 'Altra' && Cronache.Core.game.pl[1].ownerName === 'Sam'"))
    await host.evaluate("(() => { const c = Cronache.Core.game.pl[0]; c.ownerPeerId = ''; c.ownerName = ''; })()")

    # assegnazione da parte del Master
    await host.evaluate("""(() => { const sel = document.querySelector('#lbroom [data-lbassign]'); sel.value = '0';
        sel.dispatchEvent(new Event('change', {bubbles: true})); })()""")
    run.check('il Master assegna un PG (e libera il precedente)',
              await until(play, "Cronache.Core.lobby.pgs.some(p => p.i === 0 && p.mine) && Cronache.Core.lobby.pgs.some(p => p.i === 1 && p.free)"))

    # il Giocatore porta un proprio personaggio
    await play.evaluate("""(() => { const c = Cronache.Core.blankCharacter(); c.id = Cronache.Core.newId(); c.nome = 'Lyra';
        c.pfmax = 21; c.pf = 21; Cronache.Core.roster.push(c); Cronache.Core.saveRoster(); Cronache.Events.emit('lobby'); })()""")
    run.check('i personaggi del Giocatore si possono portare al tavolo',
              await until(play, "!!document.querySelector('#lbroom [data-lbbring]') && !!document.querySelector('#lbroom [data-lbnew]')"))
    await click(play, '#lbroom [data-lbbring]')
    run.check('nuovo PG aggiunto al party e assegnato al Giocatore',
              await until(host, "Cronache.Core.game.pl.length === 3 && Cronache.Core.game.pl[2].nome === 'Lyra' && Cronache.Core.game.pl[2].ownerName === 'Sam' && !Cronache.Core.game.pl[0].ownerPeerId"))

    # refresh del Giocatore: stessa identità, nessun doppione
    before = await host.evaluate("Cronache.Core.game.pl[2].ownerPeerId")
    await play.reload(wait_until='load')
    run.check('dopo il refresh il Giocatore rientra da solo',
              await until(play, "Cronache.Core.lobby.role === 'client' && Cronache.Core.lobby.status === 'connesso' && Cronache.Core.lobby.pgs.some(p => p.mine)", 8000))
    state = await lobby(host)
    run.check('stessa identità, senza doppioni', len([p for p in state['peers'] if p['role'] == 'client']) == 1
              and await host.evaluate("Cronache.Core.game.pl[2].ownerPeerId") == before, state['peers'])

    # heartbeat: uno schermo che sparisce risulta offline
    await tv.close()
    run.check('heartbeat: il dispositivo chiuso risulta offline',
              await until(host, "Cronache.Core.lobby.peers.filter(p => p.role === 'display').every(p => !p.online)", 8000), (await lobby(host))['peers'])

    # refresh del Master: la stanza riapre con lo stesso codice e il Giocatore si ricollega
    await host.reload(wait_until='load')
    run.check('dopo il refresh il Master riapre la stessa stanza',
              await until(host, f"Cronache.Core.lobby.role === 'host' && Cronache.Core.lobby.roomCode === '{code}'", 8000))
    run.check('il Giocatore si ricollega al Master ricaricato',
              await until(host, "Cronache.Core.lobby.peers.some(p => p.name === 'Sam' && p.online)", 9000),
              {'master': (await lobby(host))['peers'], 'giocatore': await lobby(play), 'ultimi': [(m['from'][:4], m['to'][:4], m['data'][:30]) for m in bridge.log[-6:]]})

    # chiusura della stanza
    await click(host, '#lobbyt')
    await click(host, '#lbroom [data-lbclose]')
    run.check('chiusa la stanza, il Giocatore torna in modalità solo',
              await until(play, "Cronache.Core.lobby.role === 'solo'", 8000))
    run.check('il Master torna in modalità solo e la campagna resta intatta',
              await host.evaluate("Cronache.Core.lobby.role === 'solo' && Cronache.Core.game.pl.length === 3 && Cronache.Core.game.started"))
    await host_ctx.close()
    await play_ctx.close()
    await tv_ctx.close()


async def broadcast_checks(run, browser, bridge):
    """trasporto automatico tra schede dello stesso browser, senza PeerJS"""
    ctx = await new_context(browser, run, bridge, 'schede', transport=False)
    await ctx.add_init_script("document.addEventListener('DOMContentLoaded', () => Cronache.Net.setPeerLibrary(null));")
    host = await new_page(ctx, run)
    await import_campaign(host, PARTY)
    code = await open_room(host)
    guest = await new_page(ctx, run, INDEX_URL + '?room=' + code + '&mode=display')
    run.check('BroadcastChannel: schede dello stesso browser collegate senza rete',
              await until(guest, "Cronache.Core.lobby.status === 'connesso' && Cronache.Net.transportKind === 'broadcast'", 8000),
              await guest.evaluate("[Cronache.Core.lobby.status, Cronache.Net.transportKind]"))
    run.check('nessuna richiesta al servizio di signaling', not ctx.peer_requests, ctx.peer_requests)
    await ctx.close()


# Peer finto, in memoria: serve a provare l'adattatore PeerJS senza rete
FAKE_PEER = r"""
() => {
  const peers = new Map();
  const emitter = () => { const h = {}; return { on(n, f) { (h[n] = h[n] || []).push(f); }, emit(n, v) { (h[n] || []).forEach(f => f(v)); } }; };
  function FakePeer(id) {
    const self = Object.assign(this, emitter(), { id, destroyed: false });
    setTimeout(() => {
      if (peers.has(id)) return self.emit('error', { type: 'unavailable-id' });
      peers.set(id, self); self.emit('open', id);
    }, 5);
    self.connect = target => {
      const a = emitter(), b = emitter();
      a.send = d => setTimeout(() => b.emit('data', d), 1); b.send = d => setTimeout(() => a.emit('data', d), 1);
      a.close = () => { setTimeout(() => b.emit('close'), 1); }; b.close = () => { setTimeout(() => a.emit('close'), 1); };
      a.peer = target; b.peer = id;
      setTimeout(() => {
        const other = peers.get(target);
        if (!other) return self.emit('error', { type: 'peer-unavailable' });
        other.emit('connection', b); b.emit('open'); a.emit('open');
      }, 5);
      return a;
    };
    self.destroy = () => { peers.delete(id); self.destroyed = true; };
    self.reconnect = () => {};
  }
  return FakePeer;
}
"""


async def peer_checks(run, browser, bridge):
    ctx = await new_context(browser, run, bridge, 'peerjs', transport=False)
    page = await new_page(ctx, run)
    result = await page.evaluate("""async fake => {
        const Fake = (0, eval)('(' + fake + ')')();
        const t = Cronache.Net.peerTransport(Fake), got = [], back = [];
        const host = await t.open({code: 'CRONACHE-TEST', id: 'host', isHost: true, onMessage: (from, msg) => got.push([from, msg]), onDown() {}});
        const a = await t.open({code: 'CRONACHE-TEST', id: 'aaaaaaaaaaaaaaaaaaaa', isHost: false, onMessage: (from, msg) => back.push([from, msg]), onDown() {}});
        const wait = () => new Promise(r => setTimeout(r, 40));
        a.send('host', {t: 'hello'}); await wait();
        host.send('aaaaaaaaaaaaaaaaaaaa', {t: 'welcome'}); await wait();
        let missing = '';
        await t.open({code: 'CRONACHE-NONE', id: 'bbbbbbbbbbbbbbbbbbbb', isHost: false, onMessage() {}, onDown() {}}).catch(e => (missing = e.message));
        return {got, back, missing};
    }""", FAKE_PEER) if await page.evaluate("typeof Cronache.Net?.peerTransport === 'function'") else None
    run.check('adattatore PeerJS: messaggi in entrambe le direzioni',
              bool(result) and result['got'] == [['aaaaaaaaaaaaaaaaaaaa', {'t': 'hello'}]] and result['back'] == [['host', {'t': 'welcome'}]], result)
    run.check('adattatore PeerJS: stanza inesistente segnalata', bool(result) and 'Stanza' in result['missing'], result)
    # la CSP deve lasciar passare il signaling (la richiesta arriva all'intercettazione di rete, che la blocca)
    await page.evaluate("fetch('https://0.peerjs.com/peerjs/id').catch(() => {})")
    await page.wait_for_timeout(500)
    run.check('la CSP non blocca il signaling di PeerJS', bool(ctx.peer_requests), ctx.peer_requests)
    run.errors[:] = [e for e in run.errors if '0.peerjs.com' not in e and 'ERR_FAILED' not in e]
    await ctx.close()


# ===================================================================== partita sincronizzata
SECRETS = ['SEGRETO-NOTE', 'SEGRETO-BOZZA', 'SEGRETO-DADI', 'SEGRETO-SUGGERITORE', 'SEGRETO-GOBBO', 'SEGRETO-TRAMA',
           'SEGRETO-CRONACA', 'SEGRETO-PNG', 'SEGRETO-ELEMENTO', 'SEGRETO-ARIA', 'Orco Nascosto', 'orco-nascosto', 'test-key']
FOG = ''.join('000000111111' for _ in range(8))  # coperte le colonne da 6 a 11
TABLE = {
    **PARTY,
    'regia': 'human_master',
    'pl': [{**CAMPAIGN['pl'][0], 'storia': 'SEGRETO-ARIA: è la figlia del re.'}, SECOND],
    'log': [{'r': 'dm', 't': 'Il corridoio si perde nel buio.\n[PEDINA id="orco-nascosto" nome="Orco Nascosto" x=9 y=3 pf=31/31]\n[PNG_ATTACCO: Orco Nascosto, Ascia, +5, Borin, 1d12+3]'},
            {'r': 'sys', 't': 'La sessione comincia.'}],
    'secret': 'SEGRETO-TRAMA: il re è l’orco.', 'notes': 'SEGRETO-CRONACA',
    'world': {'place': 'Cripta di Valdorn', 'time': 'Notte', 'quests': [], 'foes': [],
              'npcs': [{'name': 'Ilvar', 'role': 'mentore', 'attitude': 'ostile', 'note': 'SEGRETO-PNG'}]},
    'pend': [{'id': 'prova1', 'k': 'prova', 'w': 1, 'sk': 'percezione', 'cd': 12, 'adv': 0}],
    'map': {'id': 'mappa001', 'w': 12, 'h': 8, 'tema': 'dungeon', 'dg': 0, 'fog': FOG,
            'el': [{'tipo': 'muro', 'x': 8, 'y': 1, 'w': 2, 'h': 1, 'label': 'SEGRETO-ELEMENTO'},
                   {'tipo': 'acqua', 'x': 4, 'y': 6, 'w': 4, 'h': 1, 'label': ''}],
            'tk': [{'id': 'aria', 'nome': 'Aria', 'fz': 'pg', 'x': 1, 'y': 2, 'dim': 1},
                   {'id': 'borin', 'nome': 'Borin', 'fz': 'pg', 'x': 1, 'y': 4, 'dim': 1},
                   {'id': 'goblin', 'nome': 'Goblin', 'fz': 'nemico', 'x': 4, 'y': 3, 'dim': 1, 'pf': 5, 'pfmax': 12},
                   {'id': 'orco-nascosto', 'nome': 'Orco Nascosto', 'fz': 'nemico', 'x': 9, 'y': 3, 'dim': 1, 'pf': 31, 'pfmax': 31}]},
    'master': {'notes': 'SEGRETO-NOTE', 'draft': 'SEGRETO-BOZZA', 'wait': True,
               'rolls': [{'f': '1d20', 'l': 'SEGRETO-DADI', 'd': '1d20 [7]', 't': 7}],
               'chat': [{'r': 'ai', 't': 'SEGRETO-SUGGERITORE'}], 'gobbo': [{'t': 'SEGRETO-GOBBO', 'at': 1, 'rolls': []}],
               'init': {'turn': 0, 'round': 1, 'list': [
                   {'id': 'init01', 'nome': 'Aria', 'ini': 18, 'pg': 0},
                   {'id': 'init02', 'nome': 'Orco Nascosto', 'ini': 15, 'tk': 'orco-nascosto', 'pf': 31, 'pfmax': 31},
                   {'id': 'init03', 'nome': 'Goblin', 'ini': 12, 'tk': 'goblin', 'pf': 5, 'pfmax': 12},
                   {'id': 'init04', 'nome': 'Borin', 'ini': 8, 'pg': 1}]}}
}


async def everything(page):
    """tutto ciò che un utente curioso potrebbe ispezionare: stato JS, DOM e archivi del browser"""
    return await page.evaluate("""async () => {
        const db = [];
        for (const store of ['camps', 'kv', 'pgs']) db.push(JSON.stringify(await Cronache.Core.CronacheDB.all(store)));
        return JSON.stringify(Cronache.Core.game) + JSON.stringify(Cronache.Core.lobby) + document.documentElement.outerHTML
            + [...document.querySelectorAll('input,textarea,select')].map(e => e.value).join('|') + db.join('')
            + JSON.stringify(localStorage).replace(/test-key/g, 'chiave-propria') + JSON.stringify(sessionStorage);
    }""")


def wire(bridge, page, code):
    """i messaggi consegnati a una pagina"""
    names = {me for (c, me), p in bridge.pages.items() if p is page and c == code}
    return ''.join(m['data'] for m in bridge.log if m['to'] in names)


async def table(run, browser, bridge, campaign=TABLE, ai=None):
    ctxs = [await new_context(browser, run, bridge, 'master', ai=ai),
            await new_context(browser, run, bridge, 'giocatore'),
            await new_context(browser, run, bridge, 'tavolo', viewport=(1600, 900))]
    host = await new_page(ctxs[0], run)
    await import_campaign(host, campaign)
    code = await open_room(host)
    await click(host, '#lbx')
    play = await new_page(ctxs[1], run, INDEX_URL + '?room=' + code)
    await join_player(play, 'Sam')
    await until(play, "document.querySelector('#lbroom [data-lbclaim=\"1\"]')")
    await click(play, '#lbroom [data-lbclaim="1"]')
    tv = await new_page(ctxs[2], run, INDEX_URL + '?room=' + code + '&mode=display')
    ready = await until(play, "Cronache.Core.game.remote && Cronache.Core.game.you === 1", 8000)
    ready = ready and await until(tv, "Cronache.Core.game.remote && Cronache.Core.game.pl.length === 2", 8000)
    await click(play, '#lbx')
    return ctxs, host, play, tv, code, ready


async def drag_cell(page, start, end):
    await click(page, '[data-t="m"]')
    await page.wait_for_timeout(400)
    a = await page.evaluate(f'Cronache.UI.mapCellCenter({start[0]}, {start[1]})')
    b = await page.evaluate(f'Cronache.UI.mapCellCenter({end[0]}, {end[1]})')
    await page.mouse.move(a['x'], a['y'])
    await page.mouse.down()
    await page.mouse.move(b['x'], b['y'], steps=8)
    await page.mouse.up()
    await page.wait_for_timeout(500)


def pos(token):
    return f"(() => {{ const t = Cronache.Core.game.map.tk.find(t => t.id === '{token}'); return t ? t.x + ',' + t.y : ''; }})()"


async def sync_checks(run, browser, bridge):
    ctxs, host, play, tv, code, ready = await table(run, browser, bridge)
    run.check('Giocatore e Schermo Tavolo ricevono la partita dal Master', ready)
    if not ready: return
    seats = await host.evaluate("Cronache.Core.lobby.peers.map(p => [p.role, p.name, p.online]).sort()")
    run.check('il Master vede un Giocatore e uno Schermo Tavolo nella stanza',
              seats == [['client', 'Sam', True], ['display', 'Schermo Tavolo', True]], seats)
    owners = await host.evaluate("Cronache.Core.game.pl.map(p => p.ownerName)")
    run.check('il personaggio è assegnato al Giocatore; lo Schermo Tavolo entra senza crearne uno',
              owners == ['', 'Sam'] and await host.evaluate("Cronache.Core.game.pl.length === 2")
              and await tv.evaluate("Cronache.Core.game.you === -1 && !document.querySelector('#lobbyd').open"), owners)

    # ---------------- isolamento reale
    host_all = await everything(host)
    run.check('il Master ha i segreti (controprova)', all(x in host_all for x in SECRETS if x not in ('test-key',)),
              [x for x in SECRETS if x not in host_all])
    for name, page in (('Giocatore', play), ('Schermo Tavolo', tv)):
        found = await everything(page)
        run.check(f'{name}: nessun segreto nello stato JS, nel DOM o negli archivi', not [x for x in SECRETS if x in found],
                  [x for x in SECRETS if x in found])
        sent = wire(bridge, page, code)
        run.check(f'{name}: nessun segreto nei messaggi ricevuti', len(sent) > 200 and not [x for x in SECRETS if x in sent],
                  [x for x in SECRETS if x in sent])
        state = await page.evaluate("(() => { const m = Cronache.Core.game.map; return {tk: m.tk.map(t => [t.id, t.pf, t.pfmax]), el: m.el, fog: m.fog}; })()")
        run.check(f'{name}: pedine nella nebbia assenti e PF dei mostri nascosti',
                  [t[0] for t in state['tk']] == ['aria', 'borin', 'goblin'] and all(t[1] is None and t[2] is None for t in state['tk']), state['tk'])
        cells = {(x, y) for e in state['el'] for x in range(e['x'], e['x'] + e['w']) for y in range(e['y'], e['y'] + e['h'])}
        run.check(f'{name}: gli elementi sotto la nebbia non arrivano', cells == {(4, 6), (5, 6)} and state['fog'] == FOG, sorted(cells))
        hp = await page.evaluate("Cronache.Engine.mapTokenHp(Cronache.Core.game.map.tk.find(t => t.id === 'goblin'))")
        run.check(f'{name}: dello stato del mostro solo un’etichetta qualitativa', hp['t'] and not re.search(r'\d', hp['t']), hp)

    # ---------------- vista del Giocatore
    run.check('Giocatore: vista bloccata in modalità giocatore',
              await play.evaluate("document.body.dataset.remote === 'client' && document.body.dataset.mv === 'players' && !Cronache.UI.isMasterView()"))
    await play.evaluate("Cronache.UI.setMasterView(true); document.querySelector('#mvb').click()")
    run.check('Giocatore: la Vista Master non si può attivare (nessun PIN da aggirare)',
              await play.evaluate("!Cronache.UI.isMasterView() && !document.querySelector('#mpind').open"))
    await click(play, '[data-t="m"]')
    hidden = ['#mvb', '[data-t="g"]', '[data-t="q"]', '#gpan', '[data-mtool="disegna"]', '[data-mtool="pedina"]', '[data-mtool="nebbia"]',
              '.madd', '#mpgs', '.mopt', '#mtoks input', '#mtoks select', '#mtoks [data-mtdel]', '#opt', '#rg', '#who', '#clist', '#cnew']
    shown = [sel for sel in hidden if await play.evaluate(f"[...document.querySelectorAll({json.dumps(sel)})].some(e => e.getClientRects().length)")]
    run.check('Giocatore: nascosti Schermo del Master, Gobbo, Suggeritore, editor mappa e comandi di regia', not shown, shown)
    await click(play, '[data-t="a"]')
    run.check('Giocatore: la propria scheda completa', await until(play, "document.querySelector('#mini .mn')?.textContent === 'Borin' && !!document.querySelector('#mini [data-hp]') && !!document.querySelector('#mini .inv')"))
    party = await play.evaluate("document.querySelector('#party').textContent")
    run.check('Giocatore: barra compatta degli altri membri del party', 'Aria' in party and 'Borin' not in party and '28/28' in party, party)
    await shot(play, 'giocatore')

    # ---------------- vista dello Schermo Tavolo
    layout = await tv.evaluate("""(() => ({remote: document.body.dataset.remote, canvas: document.querySelector('#mcv').getBoundingClientRect().width,
        controls: [...document.querySelectorAll('#play input, #play select, #play textarea')].filter(e => e.getClientRects().length).map(e => e.id || e.outerHTML.slice(0, 60)),
        composer: [...document.querySelectorAll('.bar')].some(e => e.getClientRects().length), tabs: [...document.querySelectorAll('.tabs button')].some(e => e.getClientRects().length),
        log: document.querySelector('#log').getBoundingClientRect().width, party: document.querySelector('#party').textContent}))()""")
    run.check('Schermo Tavolo: mappa grande in primo piano e cronaca accanto', layout['remote'] == 'display' and layout['canvas'] > 800 and layout['log'] > 250, layout)
    run.check('Schermo Tavolo: nessun campo, chat o controllo di modifica', not layout['controls'] and not layout['composer'] and not layout['tabs'], layout)
    run.check('Schermo Tavolo: barra con stato e PF dei PG', 'Aria' in layout['party'] and 'Borin' in layout['party'] and '27/27' in layout['party'], layout['party'])
    names = await tv.evaluate("[...document.querySelectorAll('#trk li')].map(li => li.querySelector('b').textContent + (li.classList.contains('on') ? '*' : ''))")
    run.check('Schermo Tavolo: tracker d’iniziativa senza il mostro nascosto', names == ['Aria*', 'Goblin', 'Borin'], names)
    await shot(tv, 'schermo-tavolo')

    # ---------------- intent: dadi, chat, pedina, scheda
    run.check('il Giocatore vede il tiro richiesto', await until(play, "document.querySelector('#req [data-roll=\"prova1\"]')"))
    await click(play, '#req [data-roll="prova1"]')
    for name, page in (('Master', host), ('Schermo Tavolo', tv)):
        run.check(f'DICE_ROLL: il tiro del Giocatore compare su {name}', await until(page, "document.querySelector('#log').textContent.includes('Borin · Prova di Percezione')", 9000))
    run.check('DICE_ROLL: la richiesta è evasa', await until(play, "!document.querySelector('#req [data-roll]')"))
    await play.fill('#in', 'Sollevo la torcia sopra la testa.')
    await click(play, '#go')
    run.check('CHAT_ACTION: l’azione entra nel registro del Master firmata col PG',
              await until(host, "Cronache.Core.game.log.some(e => e.r === 'pg' && e.t.includes('torcia') && e.n === 'Borin')", 9000))
    run.check('CHAT_ACTION: compare sullo Schermo Tavolo', await until(tv, "document.querySelector('#log').textContent.includes('Sollevo la torcia')"))
    await drag_cell(play, (1, 4), (3, 4))
    run.check('MOVE_TOKEN: il Giocatore muove la propria pedina sul Master', await until(host, pos('borin') + " === '3,4'"), await host.evaluate(pos('borin')))
    run.check('MOVE_TOKEN: la mossa arriva allo Schermo Tavolo', await until(tv, pos('borin') + " === '3,4'"), await tv.evaluate(pos('borin')))
    await drag_cell(play, (1, 2), (2, 2))
    await play.evaluate("""['aria', 'goblin'].forEach(token => Cronache.Net.sendToHost({t: 'MOVE_TOKEN', token, x: 2, y: 1}))""")
    await play.evaluate("Cronache.Net.sendToHost({t: 'MOVE_TOKEN', token: 'borin', x: 9, y: 5})")
    await play.wait_for_timeout(900)
    run.check('permessi: il Giocatore non muove pedine altrui, né col mouse né forgiando messaggi',
              await host.evaluate(pos('aria') + " === '1,2' && " + pos('goblin') + " === '4,3'"), await host.evaluate(pos('aria') + "+' '+" + pos('goblin')))
    run.check('permessi: niente mosse dentro la nebbia', await host.evaluate(pos('borin') + " === '3,4'"), await host.evaluate(pos('borin')))
    await click(play, '[data-t="a"]')
    await click(play, '#mini [data-hpd="-5"]')
    run.check('SHEET_UPDATE: i PF cambiati dal Giocatore arrivano al Master', await until(host, "Cronache.Core.game.pl[1].pf === 22"))
    run.check('SHEET_UPDATE: e allo Schermo Tavolo', await until(tv, "document.querySelector('#party').textContent.includes('22/27')"))
    await click(play, '#mini [data-sl="0"][data-sf="1"]')
    run.check('SHEET_UPDATE: slot speso', await until(host, "Cronache.Core.game.pl[1].slot[0].u === 1"))
    await play.evaluate("Cronache.Net.sendToHost({t: 'SHEET_UPDATE', patch: {nome: 'Aria', ownerPeerId: '', note: 'diario'}, log: ['Il Master regala 1000 monete']})")
    await until(host, "Cronache.Core.game.pl[1].note === 'diario'")
    run.check('SHEET_UPDATE: nome e proprietà non si possono cambiare, né scrivere messaggi altrui',
              await host.evaluate("Cronache.Core.game.pl[1].nome === 'Borin' && !!Cronache.Core.game.pl[1].ownerPeerId && Cronache.Core.game.pl[0].note !== 'diario' && !Cronache.Core.game.log.some(e => e.t.includes('regala'))"))
    before = await host.evaluate("Cronache.Core.game.log.length")
    await tv.evaluate("Cronache.Net.sendToHost({t: 'CHAT_ACTION', text: 'dal tavolo'}); Cronache.Net.sendToHost({t: 'MOVE_TOKEN', token: 'borin', x: 0, y: 0}); Cronache.Net.sendToHost({t: 'DICE_ROLL', kind: 'die', sides: 20})")
    await tv.wait_for_timeout(900)
    run.check('permessi: lo Schermo Tavolo non può agire', await host.evaluate(f"Cronache.Core.game.log.length === {before} && " + pos('borin') + " === '3,4'"))

    await click(play, '#mini [data-rest="long"]')
    await play.wait_for_timeout(700)
    run.check('durante lo scontro il Giocatore non può riposare', await host.evaluate("Cronache.Core.game.pl[1].pf === 22"),
              await host.evaluate("Cronache.Core.game.pl[1].pf"))

    # ---------------- tiri liberi del Giocatore
    await click(play, '[data-t="b"]')
    await click(play, '#frgo')
    run.check('tiro libero del Giocatore: lo esegue il Master', await until(host, "Cronache.Core.game.log.some(e => /^Borin · Prova di .*tiro libero/.test(e.t))", 9000))
    await click(play, '#dice [data-d="20"]')
    run.check('dado singolo del Giocatore', await until(tv, "document.querySelector('#log').textContent.includes('Borin · d20 (tiro libero)')", 9000))
    await play.fill('#ff', '2d6+1')
    await click(play, '#ffgo')
    run.check('formula libera del Giocatore', await until(tv, "document.querySelector('#log').textContent.includes('Borin · 2d6+1 (tiro libero)')", 9000))
    await click(play, '[data-t="a"]')

    # ---------------- il Master guida la scena
    await click(host, '[data-t="g"]')
    await host.fill('#gnar', 'Un soffio gelido spegne mezza torcia.')
    await click(host, '#gpub')
    for name, page in (('Giocatore', play), ('Schermo Tavolo', tv)):
        run.check(f'la narrazione del Master arriva subito a {name}', await until(page, "document.querySelector('#log').textContent.includes('soffio gelido')", 4000))
    await click(host, '#ginext')
    run.check('turno di un mostro nascosto: il tavolo non ne vede il nome',
              await until(tv, "!document.querySelector('#trk li.on') && /Master/.test(document.querySelector('#trk').textContent) && !document.body.innerHTML.includes('Orco')"))
    await click(host, '#ginext')
    for name, page in (('Giocatore', play), ('Schermo Tavolo', tv)):
        run.check(f'il turno d’iniziativa avanza su {name}', await until(page, "document.querySelector('#trk li.on b')?.textContent === 'Goblin'"))
    await click(host, '[data-t="m"]')
    await click(host, '[data-mtool="nebbia"]')
    await click(host, '#mfogclr')
    for name, page in (('Giocatore', play), ('Schermo Tavolo', tv)):
        run.check(f'nebbia rivelata: {name} vede ora la pedina, senza i suoi PF',
                  await until(page, "(() => { const t = Cronache.Core.game.map.tk.find(t => t.id === 'orco-nascosto'); return t && t.pf === null && !Cronache.Core.game.map.fog; })()"))
    await click(host, '#mfogall')
    run.check('nebbia richiusa: i mostri spariscono di nuovo, i PG restano',
              await until(tv, "Cronache.Core.game.map.tk.map(t => t.id).join() === 'aria,borin'"))

    # ---------------- scena senza mappa e telefono
    await host.evaluate("window.__map = Cronache.Core.game.map; Cronache.Core.game.map = null; Cronache.Core.save()")
    run.check('Schermo Tavolo senza mappa: la cronaca occupa tutto lo schermo',
              await until(tv, "document.querySelector('#log').getBoundingClientRect().width > 1400 && !document.querySelector('aside').getClientRects().length"),
              await tv.evaluate("document.querySelector('#log').getBoundingClientRect().width"))
    await host.evaluate("Cronache.Core.game.map = window.__map; Cronache.Core.save()")
    run.check('tornata la mappa, torna in primo piano', await until(tv, "document.querySelector('#mcv').getBoundingClientRect().width > 800"))
    await play.set_viewport_size({'width': 390, 'height': 844})
    await play.wait_for_timeout(500)
    phone = await play.evaluate("({log: document.querySelector('#log').getBoundingClientRect().height, input: document.querySelector('#in').getBoundingClientRect().bottom, over: document.documentElement.scrollWidth - innerWidth})")
    run.check('Giocatore su telefono: cronaca leggibile e casella di scrittura sullo schermo',
              phone['log'] > 300 and phone['input'] <= 844 and phone['over'] <= 0, phone)
    await shot(play, 'giocatore-telefono')
    await play.set_viewport_size({'width': 1366, 'height': 900})

    # ---------------- refresh e uscita
    await play.reload(wait_until='load')
    run.check('dopo il refresh il Giocatore ritrova scheda e partita',
              await until(play, "Cronache.Core.game.remote && Cronache.Core.game.you === 1 && Cronache.Core.game.pl[1].pf === 22 && document.querySelector('#log').textContent.includes('soffio gelido')", 9000))
    await play.evaluate("Cronache.Net.leaveRoom()")
    run.check('uscendo il Giocatore torna ai propri dati, senza copie della partita del Master',
              await play.evaluate("(async () => !Cronache.Core.game.remote && document.body.dataset.v === 'home' && !document.body.dataset.remote && (await Cronache.Core.CronacheDB.keys('camps')).length === 0)()"))
    for ctx in ctxs: await ctx.close()


async def ai_checks(run, browser, bridge):
    """con la regia Narratore IA l'azione del Giocatore fa rispondere l'IA sul dispositivo del Master"""
    asked = []
    def ai(body):
        asked.append(body)
        return 'Un’eco profonda risponde dal pozzo.' if 'pozzo' in body else '{}'
    campaign = {**PARTY, 'regia': 'ai_full'}
    ctxs, host, play, tv, code, ready = await table(run, browser, bridge, campaign=campaign, ai=ai)
    run.check('regia IA: dispositivi collegati', ready)
    if not ready: return
    await play.fill('#in', 'Grido dentro il pozzo.')
    await click(play, '#go')
    for name, page in (('Master', host), ('Giocatore', play), ('Schermo Tavolo', tv)):
        run.check(f'regia IA: la risposta del Narratore arriva a {name}', await until(page, "document.querySelector('#log').textContent.includes('eco profonda')", 10000))
    run.check('regia IA: l’IA è chiamata solo dal Master', len(asked) >= 1 and not await play.evaluate("Cronache.UI.busy"))
    for ctx in ctxs: await ctx.close()


async def turn_checks(run, browser, bridge):
    """scontro a turni, riposo fuori scontro, ricarica e chiusura della stanza da parte del Master"""
    fight = {'active': True, 'began': True, 'round': 1, 'turnIdx': 0, 'acted': False, 'auto': 0, 'kl': -1, 'done': 0, 'held': [], 'turnLog': 0,
             'order': [{'name': 'Aria', 'init': 18, 'tb': 2, 'isPg': True, 'pgIdx': 0}, {'name': 'Borin', 'init': 11, 'tb': 0, 'isPg': True, 'pgIdx': 1}]}
    campaign = {**PARTY, 'regia': 'human_master', 'combat': fight, 'pl': [PARTY['pl'][0], {**SECOND, 'pf': 20}]}
    ctxs, host, play, tv, code, ready = await table(run, browser, bridge, campaign=campaign)
    run.check('scontro: dispositivi collegati', ready)
    if not ready: return
    names = await tv.evaluate("[...document.querySelectorAll('#trk li')].map(li => li.querySelector('b').textContent + (li.classList.contains('on') ? '*' : ''))")
    run.check('scontro: ordine e turno attivo sullo Schermo Tavolo', names == ['Aria*', 'Borin'], names)
    before = await host.evaluate("Cronache.Core.game.log.length")
    await play.fill('#in', 'Attacco comunque!')
    await click(play, '#go')
    run.check('fuori turno: il Master rifiuta e il testo torna al Giocatore',
              await until(play, "document.querySelector('#in').value === 'Attacco comunque!' && /tocca a Aria/.test(document.querySelector('#toasts').textContent)"))
    run.check('fuori turno: nulla entra nel registro', await host.evaluate(f"Cronache.Core.game.log.length === {before} && Cronache.Core.game.cur === 0"))
    await host.evaluate("Cronache.Engine.advanceTurn()")
    run.check('scontro: il turno passa al Giocatore sui dispositivi', await until(tv, "document.querySelector('#trk li.on b')?.textContent === 'Borin'"))
    await click(play, '#go')
    run.check('nel proprio turno l’azione viene accettata',
              await until(host, "Cronache.Core.game.log.some(e => e.r === 'pg' && e.n === 'Borin' && e.t === 'Attacco comunque!')"))
    await host.evaluate("Cronache.Engine.endCombat(); Cronache.Core.save()")
    run.check('fine dello scontro: il tracker si chiude', await until(tv, "document.querySelector('#trk').hidden"))
    await click(play, '[data-t="a"]')
    await click(play, '#mini [data-rest="long"]')
    run.check('riposo lungo del Giocatore: PF e riga di registro sul Master',
              await until(host, "Cronache.Core.game.pl[1].pf === 27 && Cronache.Core.game.log.some(e => e.t.startsWith('Borin completa un riposo lungo'))", 9000))

    await host.reload(wait_until='load')
    resumed = await until(host, "Cronache.Core.lobby.role === 'host' && Cronache.Core.lobby.peers.filter(p => p.online).length === 2", 9000)
    run.check('ricaricando, il Master ritrova stanza e dispositivi', resumed)
    await host.evaluate("Cronache.UI.logSystem('Il Master è di nuovo al tavolo.'); Cronache.Core.save()")
    for name, page in (('Giocatore', play), ('Schermo Tavolo', tv)):
        run.check(f'dopo la ricarica del Master {name} continua a ricevere', await until(page, "document.querySelector('#log').textContent.includes('di nuovo al tavolo')", 9000))
    await host.evaluate("Cronache.Net.leaveRoom()")
    for name, page in (('Giocatore', play), ('Schermo Tavolo', tv)):
        run.check(f'stanza chiusa: {name} torna ai propri dati senza copie della partita',
                  await until(page, "!Cronache.Core.game.remote && document.body.dataset.v === 'home' && !document.body.dataset.remote")
                  and await page.evaluate("(async () => (await Cronache.Core.CronacheDB.keys('camps')).length === 0)()"))
    for ctx in ctxs: await ctx.close()


SCENARIOS = [('statico', static_checks), ('lobby', lobby_checks), ('sync', sync_checks), ('ia', ai_checks), ('turni', turn_checks), ('schede', broadcast_checks), ('peerjs', peer_checks)]


async def main():
    run = Run('fase 3')
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(args=['--allow-file-access-from-files'])
        for name, scenario in SCENARIOS:
            if ONLY and name not in ONLY.split(','): continue
            bridge = Bridge()
            try:
                await asyncio.wait_for(scenario(run, browser, bridge), 120)
            except Exception as e:
                run.check(f'scenario "{name}" completato', False, f'{type(e).__name__}: {str(e).strip().splitlines()[:1]}')
            bridge.stop()
        await browser.close()
    json.dump({'controlli': run.checks, 'errori': run.errors}, open(OUT, 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    if os.environ.get('AUDIT_VERBOSE'):
        for c in run.checks: print('OK ' if c['ok'] else 'NO ', c['controllo'], c.get('dettaglio', ''))
    print(f"{sum(c['ok'] for c in run.checks)}/{len(run.checks)} controlli; {len(run.errors)} errori")
    for e in run.errors[:25]: print('  -', e)
    sys.exit(1 if run.errors else 0)


if __name__ == '__main__': asyncio.run(main())

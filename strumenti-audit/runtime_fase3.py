#!/usr/bin/env python3
"""Simulazione headless della Fase 3 (multigiocatore) via file://, senza rete reale.
Tre contesti Chromium ISOLATI (Master, Giocatore, Schermo Tavolo) collegati da un trasporto "bridge"
iniettato dal test con la stessa interfaccia di quelli veri (BroadcastChannel non collega contesti diversi);
tutto ciò che viaggia viene registrato, così si può controllare che cosa riceve ogni dispositivo.
Verifica: lobby (codice stanza, link, ruoli, reclamo e assegnazione dei PG, Pronto, riconnessione,
heartbeat), trasporto BroadcastChannel tra schede e adattatore PeerJS (con un Peer finto), CSP.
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
              await host.evaluate("!!document.querySelector('#home #lobbyb') && !!document.querySelector('.top #lobbyt')"))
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


SCENARIOS = [('statico', static_checks), ('lobby', lobby_checks), ('schede', broadcast_checks), ('peerjs', peer_checks)]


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

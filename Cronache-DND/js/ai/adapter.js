/* =====================================================================================
   GRIMORIO — js/ai/adapter.js (Fase 11E): aiAdapter, l'UNICO punto d'uscita delle richieste di rete verso IA e voce
   Esposto come AI.adapter. Si carica prima di js/media/voice.js e di js/ai/client.js, che lo usano solo al momento
   della chiamata; dopo questo file nessun altro script del progetto chiama fetch() verso un provider.

   CONTRATTO
   - Facciata (la logica resta dov'era, invariata al 100%):
       complete(sys, msgs, opts) → Promise<testo>   = AI.askAI (rotazione dei provider, auto-retry silenzioso,
                                                      «0 IA — Solo Libro», Regola Ferrea, timeout 45 s / 40 s, JSON)
       listModels(provider)      → Promise<{ list, free? }> = AI.listModels (Gemini, OpenAI-compatibili, AI locale)
       synthesizeSpeech({ engine: 'gemini' | 'eleven', text, signal?, previousText? }) → Promise<AudioBuffer>
                                                    = Media.VoceBardo.synthesize (profilo vocale attivo, stessi errori)
   - Trasporto (la sola parte da sostituire, es. con un proxy backend tipo Cloudflare Worker):
       request({ kind, service, url, method, headers, body, signal }) → Promise<Response>
         kind:    'text' (risposta SSE) | 'models' (JSON) | 'tts' (audio o JSON con audio)
         service: 'gemini' | 'openai' (API compatibili: Groq, OpenRouter, Mistral) | 'locale' | 'elevenlabs'
       setTransport({ name, request(req, fallback) }) registra un trasporto; setTransport(null) torna al predefinito.
         Il trasporto riceve una copia congelata della richiesta e il trasporto predefinito come «fallback»; deve
         restituire una Response (o un oggetto con ok, status, json(), text(), arrayBuffer() e body).
       Le richieste 'locale' (AI sul PC del giocatore, localhost / 127.0.0.1) passano SEMPRE dal predefinito: un
       proxy remoto non le raggiungerebbe e non deve mai vederle.
       transportName → 'predefinito' | nome del trasporto registrato.
   - Diagnostica: un errore di rete o una risposta HTTP non riuscita lasciano in Core.Diagnostics solo operazione,
     servizio e codice/tipo. Mai URL, intestazioni (chiavi API), corpo della richiesta o della risposta.
   ===================================================================================== */
(function (C) {
'use strict';
const { AI, Core } = C;

const KINDS = ['text', 'models', 'tts'],
  SERVICES = ['gemini', 'openai', 'locale', 'elevenlabs'];

/* predefinito: fetch del browser, letto al momento della chiamata */
const defaultTransport = Object.freeze({
  name: 'predefinito',
  request: req =>
    fetch(req.url, {
      method: req.method,
      headers: req.headers,
      ...(req.body === undefined ? {} : { body: req.body }),
      signal: req.signal
    })
});
let transport = defaultTransport;

function setTransport(next) {
  if (next === null || next === undefined) {
    transport = defaultTransport;
    return transport.name;
  }
  if (!next || typeof next.request !== 'function')
    throw new TypeError('aiAdapter: un trasporto deve offrire request(req, fallback) → Promise<Response>');
  const name = String(next.name || 'personalizzato').slice(0, 40);
  transport = Object.freeze({ name: name === defaultTransport.name ? 'personalizzato' : name, request: next.request.bind(next) });
  return transport.name;
}

const noteFailure = (req, info) => {
  try {
    if (Core.Diagnostics) Core.Diagnostics.note(req.kind === 'tts' ? 'voce' : 'ia', { op: req.kind, service: req.service, ...info });
  } catch (err) {}
};

async function request(input) {
  const raw = input || {};
  if (!KINDS.includes(raw.kind)) throw new TypeError('aiAdapter: tipo di richiesta sconosciuto');
  if (!SERVICES.includes(raw.service)) throw new TypeError('aiAdapter: servizio sconosciuto');
  if (typeof raw.url !== 'string' || !/^https?:\/\//i.test(raw.url)) throw new TypeError('aiAdapter: indirizzo non valido');
  const req = Object.freeze({
    kind: raw.kind,
    service: raw.service,
    url: raw.url,
    method: raw.method === 'POST' ? 'POST' : 'GET',
    headers: Object.freeze({ ...(raw.headers || {}) }),
    body: raw.body,
    signal: raw.signal
  });
  const active = req.service === 'locale' ? defaultTransport : transport;
  let response;
  try {
    response = await active.request(req, defaultTransport.request);
  } catch (err) {
    if (!(req.signal && req.signal.aborted)) noteFailure(req, { type: 'rete non raggiungibile' });
    throw err;
  }
  if (!response || typeof response.ok !== 'boolean' || typeof response.status !== 'number') {
    noteFailure(req, { type: 'risposta non valida' });
    throw new TypeError('aiAdapter: il trasporto non ha restituito una risposta valida');
  }
  if (!response.ok) noteFailure(req, { status: response.status });
  return response;
}

/* ----- facciata: instrada verso la logica esistente, letta al momento della chiamata ----- */
const complete = (sys, msgs, opts) => AI.askAI(sys, msgs, opts);
const listModels = provider => AI.listModels(provider);
const synthesizeSpeech = (opts = {}) => C.Media.VoceBardo.synthesize(opts);

/* ----- esportazione nel namespace ----- */
AI.adapter = Object.freeze({
  KINDS,
  SERVICES,
  complete,
  listModels,
  synthesizeSpeech,
  request,
  setTransport,
  defaultTransport,
  get transportName() {
    return transport.name;
  },
  get custom() {
    return transport !== defaultTransport;
  }
});
})(window.Cronache);

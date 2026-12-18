/* =====================================================================================
   CRONACHE — js/ai/client.js
   Client dei provider IA
   Chiamate ai provider (Gemini, API compatibili OpenAI), lettura dello streaming SSE, errori
   HTTP 429/503, pausa e fallback tra modelli e provider, modalità JSON nativa, elenco dei
   modelli.
   Il codice è quello dell'originale, riga per riga; cambiano solo i riferimenti ad altri moduli
   (nome → Layer.nome) e l'import iniziale dei dati statici. Il corpo non è indentato di proposito.
   ===================================================================================== */
(function (C) {
'use strict';
const { AI, Core, Data, Events } = C;
const { LIGHT_MODEL_RE } = Data;
const { $ } = Core;

async function throwHttpError(response) {
  let detail = '';
  try {
    const j = await response.json();
    detail = (Array.isArray(j) ? j[0] : j)?.error?.message || '';
  } catch (httpError2) {}
  const httpError = new Error(response.status + (detail ? ': ' + detail.slice(0, 160) : ''));
  httpError.status = response.status;
  throw httpError;
}
/* COOLDOWN e DEAD sono per singolo modello: chiave "Provider|modello" */
const COOLDOWN = {},
  DEAD = new Set(),
  COOLDOWN_MS = 60000;
const modelKey = (provider, model) => provider.name + '|' + model,
  providerModels = provider =>
    String(provider.model || '')
      .split(',')
      .map(part => part.trim())
      .filter(Boolean);
/* un provider è in pausa solo se tutti i suoi modelli utilizzabili lo sono */
const providerPaused = (provider, now) => {
  const list = providerModels(provider).filter(model => !DEAD.has(modelKey(provider, model)));
  return list.length > 0 && list.every(item => COOLDOWN[modelKey(provider, item)] > now);
};
function clearProviderState(name) {
  const pre = name + '|';
  Object.keys(COOLDOWN).forEach(key => {
    if (key === name || key.startsWith(pre)) delete COOLDOWN[key];
  });
  [...DEAD].forEach(key => {
    if (key.startsWith(pre)) DEAD.delete(key);
  });
}
/* ===== pensiero silenzioso da regista (Fase 7): <regia>…</regia> =====
   splitDirection separa il piano dalla narrazione pubblica. Robusto per risposte complete e per lo streaming:
   - più blocchi, maiuscole/minuscole, spazi o attributi nel tag, blocco racchiuso in un recinto di codice;
   - <regia> non ancora chiuso: tutto ciò che segue è piano (in streaming non si mostra nulla finché non si chiude);
   - </regia> senza apertura: ciò che lo precede è piano (il modello ha dimenticato di aprirlo);
   - con open=true sparisce anche un tag scritto a metà in fondo al testo («<reg», «</regi»). */
const REGIA_OPEN_RE = /<\s*regia\b[^>]*>/i,
  REGIA_CLOSE_RE = /<\s*\/\s*regia\s*>/i,
  REGIA_BLOCK_RE = /<\s*regia\b[^>]*>([\s\S]*?)<\s*\/\s*regia\s*>/gi,
  SCENE_TAG_RE = /\*{0,2}\[\s*AVANZA[ _-]?SCENA\s*\]\*{0,2}/gi,
  PARTIAL_TAG_RE = /<\s*\/?\s*(?:r(?:e(?:g(?:i(?:a)?)?)?)?|t(?:h(?:i(?:n(?:k)?)?)?)?)?\s*$/i;
function splitDirection(text, open) {
  text = String(text ?? '');
  const plan = [];
  text = text.replace(REGIA_BLOCK_RE, (all, inner) => {
    plan.push(inner);
    return '';
  });
  /* chiusura senza apertura: il piano è tutto ciò che viene prima */
  const close = text.search(REGIA_CLOSE_RE);
  if (close >= 0 && !REGIA_OPEN_RE.test(text.slice(0, close))) {
    plan.push(text.slice(0, close));
    text = text.slice(close).replace(REGIA_CLOSE_RE, '');
  }
  /* apertura senza chiusura: il resto è piano (in streaming arriverà la chiusura) */
  const start = text.search(REGIA_OPEN_RE);
  if (start >= 0) {
    plan.push(text.slice(start).replace(REGIA_OPEN_RE, ''));
    text = text.slice(0, start);
  }
  text = text.replace(REGIA_CLOSE_RE, '').replace(/```[a-z]*\s*```/gi, '');
  /* il tag del copione (Fase 8, js/ai/script.js) scritto per sbaglio nel testo pubblico finisce nel piano */
  text = text.replace(SCENE_TAG_RE, () => {
    plan.push('[AVANZA_SCENA]');
    return '';
  });
  if (open) text = text.replace(PARTIAL_TAG_RE, '');
  return {
    text: open ? text.replace(/^\s+/, '') : text.replace(/^\s+/, '').replace(/\n{3,}/g, '\n\n'),
    plan: plan.map(part => part.trim()).filter(Boolean).join('\n')
  };
}
const stripDirection = (text, open) => splitDirection(text, open).text;
/* toglie il ragionamento interno dei modelli "pensanti" e il piano <regia>; con open=true nasconde anche un <think>
   o un <regia> non ancora chiusi */
const stripThinking = (text, open) => {
  text = String(text ?? '').replace(/<think>[\s\S]*?<\/think>/gi, '');
  if (open) {
    const i = text.search(/<think>/i);
    if (i >= 0) text = text.slice(0, i);
  } else text = text.replace(/<\/?think>/gi, '');
  text = stripDirection(text, open);
  return open ? text : text.trim();
};
async function readSSE(res, onData, tick) {
  if (!res.body) {
    const all = await res.text();
    all.split('\n').forEach(line => {
      line = line.trim();
      if (line.startsWith('data:')) {
        const payload = line.slice(5).trim();
        if (payload && payload !== '[DONE]') onData(payload);
      }
    });
    return;
  }
  const reader = res.body.getReader(),
    dec = new TextDecoder();
  let buf = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      tick();
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, '');
        buf = buf.slice(i + 1);
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload) continue;
        if (payload === '[DONE]') return;
        onData(payload);
      }
    }
    const line = buf.trim();
    if (line.startsWith('data:')) {
      const payload = line.slice(5).trim();
      if (payload && payload !== '[DONE]') onData(payload);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch (err) {}
  }
}
/* Fase 11E: ogni richiesta esce dall'aiAdapter (js/ai/adapter.js), mai da fetch diretto; la chiave si ripulisce
   (Core.cleanApiKey) anche qui, prima di ogni invio, nel caso arrivi «sporca» da un salvataggio vecchio */
const apiKey = provider => Core.cleanApiKey(provider && provider.key);
const serviceOf = provider => (provider.type === 'gemini' ? 'gemini' : provider.local ? 'locale' : 'openai');
/* OpenRouter chiede di identificare l'app chiamante */
function openRouterHeaders(provider, headers) {
  if (/openrouter\.ai/i.test(provider.url || '')) {
    headers['HTTP-Referer'] =
      location.origin && location.origin !== 'null' ? location.origin : 'https://cronache.local';
    headers['X-Title'] = (Core.APP_BRAND && Core.APP_BRAND.name) || 'GRIMORIO';
  }
  return headers;
}
const REASON_ERR =
  'il modello ha consumato il turno nel ragionamento senza scrivere risposta (passo al modello di riserva; se succede spesso metti per primo un modello non-reasoning)';
/* modelli che hanno rifiutato l'output JSON nativo: per loro si usa subito il testo libero con estrazione via regex */
const NO_JSON_MODE = new Set();
async function callModelOnce(provider, model, sys, msgs, opts) {
  const ctl = new AbortController();
  let timer,
    out = '',
    thought = false;
  const arm = delayMs => {
    clearTimeout(timer);
    timer = setTimeout(() => ctl.abort(), delayMs);
  };
  const onUser = () => ctl.abort();
  if (opts.signal) {
    if (opts.signal.aborted) onUser();
    else opts.signal.addEventListener('abort', onUser, { once: true });
  }
  arm(45000);
  try {
    let response;
    if (provider.type === 'gemini')
      response = await AI.adapter.request({
        kind: 'text',
        service: 'gemini',
        url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey(provider))}`,
        method: 'POST',
        signal: ctl.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: sys }] },
          contents: msgs.map(npc => ({
            role: npc.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: npc.content }]
          })),
          generationConfig: {
            temperature: opts.temperature,
            ...(opts.json ? { responseMimeType: 'application/json' } : {})
          }
        })
      });
    else {
      const headers = { 'Content-Type': 'application/json' };
      if (apiKey(provider)) headers.Authorization = 'Bearer ' + apiKey(provider);
      openRouterHeaders(provider, headers);
      response = await AI.adapter.request({
        kind: 'text',
        service: serviceOf(provider),
        url: provider.url + '/chat/completions',
        method: 'POST',
        signal: ctl.signal,
        headers: headers,
        body: JSON.stringify({
          model,
          temperature: opts.temperature,
          stream: true,
          ...(opts.json ? { response_format: { type: 'json_object' } } : {}),
          messages: [{ role: 'system', content: sys }, ...msgs]
        })
      });
    }
    if (!response.ok) await throwHttpError(response);
    arm(40000);
    await readSSE(
      response,
      data => {
        let j;
        try {
          j = JSON.parse(data);
        } catch (err) {
          return;
        }
        if (j.error) {
          const err = new Error(
            (j.error.code || '') + ': ' + String(j.error.message || 'errore del provider').slice(0, 160)
          );
          err.status = +j.error.code || +j.error.status || 0;
          throw err;
        }
        let timeoutErr = '';
        if (provider.type === 'gemini') {
          const parts = j.candidates?.[0]?.content?.parts || [];
          if (parts.some(part => part.thought)) {
            thought = true;
            arm(40000);
          }
          timeoutErr = parts.map(part => (part.thought ? '' : part.text || '')).join('');
        } else {
          const delta =
            j.choices?.[0]?.delta ||
            {}; /* i modelli reasoning (es. gpt-oss su Groq) mandano il pensiero in delta.reasoning: non è narrazione, ma tiene viva la connessione */
          if (delta.reasoning || delta.reasoning_content) {
            thought = true;
            arm(40000);
          }
          timeoutErr = typeof delta.content === 'string' ? delta.content : '';
        }
        if (timeoutErr) {
          out += timeoutErr;
          opts.onDelta && opts.onDelta(out);
        }
      },
      () => arm(40000)
    );
  } catch (err) {
    if (ctl.signal.aborted && !opts.signal?.aborted) {
      const timeoutErr = new Error('nessuna risposta per troppo tempo');
      timeoutErr.status = 0;
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
    ctl.abort();
    opts.signal && opts.signal.removeEventListener('abort', onUser);
  }
  const raw = out;
  /* il piano di regia va solo a chi lo chiede (il Narratore sul dispositivo del Master), poi sparisce dal testo */
  if (opts.onPlan) opts.onPlan(splitDirection(raw.replace(/<think>[\s\S]*?<\/think>/gi, '')).plan);
  out = stripThinking(out);
  if (!out) throw new Error(thought || /<think>/i.test(raw) ? REASON_ERR : 'risposta vuota');
  return out;
}
/* con o.json chiede l'output JSON nativo (Gemini: responseMimeType; OpenAI-compatibili: response_format); se il modello lo rifiuta (400/422) ripete la richiesta in testo libero */
async function callModel(provider, model, sys, msgs, opts) {
  const key = modelKey(provider, model);
  if (opts.json && !NO_JSON_MODE.has(key)) {
    try {
      return await callModelOnce(provider, model, sys, msgs, opts);
    } catch (err) {
      if (
        opts.signal?.aborted ||
        !(err.status === 400 || err.status === 422) ||
        /api key|credential|permission/i.test(err.message || '')
      )
        throw err;
      NO_JSON_MODE.add(key);
    }
  }
  return callModelOnce(provider, model, sys, msgs, { ...opts, json: false });
}
/* ===== auto-retry silenzioso (Fase 10) =====
   Un errore di rete o una scadenza transitoria (connessione caduta, 500/502/504, nessuna risposta per troppo tempo)
   non arriva subito al giocatore: la stessa richiesta riparte UNA volta, dopo una breve pausa, dallo stesso modello.
   Limiti, chiavi, modelli spariti e risposte vuote seguono le regole di sempre (riserva o errore). */
const TRANSIENT_HTTP = [500, 502, 504, 520, 522, 524];
const RETRY_DELAY_MS = 700;
let retryCount = 0;
const isTransient = err => {
  if (!err || err.stopped) return false;
  const msg = String(err.message || '');
  if (err.status === 0 && /troppo tempo/i.test(msg)) return true;
  if (TRANSIENT_HTTP.includes(err.status)) return true;
  return !err.status && /failed to fetch|networkerror|network error|load failed|network connection|err_network|err_connection/i.test(msg);
};
/* testi d'errore per chi gioca: niente nomi di modelli, codici HTTP o gergo tecnico */
function friendlyError(err) {
  const msg = String((err && err.message) || err || '');
  if (!msg) return 'Il Narratore non ha risposto. Riprova tra poco.';
  if (err && err.stopped) return msg;
  if (/Solo Libro/.test(msg)) return msg;
  if (/^Nessun provider attivo/.test(msg)) return 'Il Narratore IA non è ancora collegato: aggiungi una chiave gratuita in Impostazioni (oppure gioca senza IA).';
  const pause = /riprova tra (\d+) secondi/i.exec(msg);
  if (pause) return `L'IA ha ricevuto troppe richieste ravvicinate: riprova tra ${pause[1]} secondi. La partita è salvata.`;
  if (/^Nessun provider ha risposto/.test(msg)) {
    if (/chiave non valida|senza permessi|credito esaurito/i.test(msg)) return 'Il Narratore IA non accetta la chiave salvata: controllala in Impostazioni → Provider IA. La partita è salvata.';
    return 'Il Narratore non riesce a raggiungere l\'IA in questo momento. Controlla la connessione e riprova: la partita è salvata.';
  }
  return msg;
}
async function askAI(sys, msgs, opts = {}) {
  /* «0 IA — Solo Libro» (Fase 9, js/ai/script.js): nessuna richiesta parte verso i provider, anche con una chiave salvata */
  if (AI.bookOnly()) throw new Error('Modalità «0 IA — Solo Libro»: nessuna chiamata all’IA. Cambiala nel Menu ≡ → Regia IA per usare il Narratore IA.');
  let active = Core.providers.filter(provider => provider.on && (apiKey(provider) || provider.local));
  if (!active.length) throw new Error('Nessun provider attivo: apri Impostazioni e inserisci almeno una chiave.');
  if (opts.background) active = [...active.filter(provider => provider.bg), ...active.filter(provider => !provider.bg)];
  const now = Date.now(),
    okP = active.filter(provider => !providerPaused(provider, now));
  if (!okP.length) {
    const stopErr = Math.ceil(
      (Math.min(
        ...active.flatMap(provider =>
          providerModels(provider).map(model => COOLDOWN[modelKey(provider, model)] || Infinity)
        )
      ) -
        now) /
        1000
    );
    throw new Error(
      `Tutti i modelli dei provider attivi sono in pausa per il limite di richieste: riprova tra ${stopErr} secondi.`
    );
  }
  const errs = [];
  let retried = false;
  for (const provider of okP) {
    let models = providerModels(provider);
    if (opts.background)
      models = [
        ...models.filter(model => LIGHT_MODEL_RE.test(model)),
        ...models.filter(model => !LIGHT_MODEL_RE.test(model))
      ];
    const live = models.filter(model => !DEAD.has(modelKey(provider, model)));
    if (!live.length) {
      errs.push(`${provider.name} (nessun modello disponibile: controlla i nomi)`);
      continue;
    }
    const avail = live.filter(model => !(COOLDOWN[modelKey(provider, model)] > Date.now()));
    for (const model of avail) {
      opts.onReset && opts.onReset();
      const attempt = () =>
        callModel(provider, model, sys, msgs, {
          signal: opts.signal,
          onDelta: opts.onDelta,
          onPlan: opts.onPlan,
          temperature: opts.temperature ?? 0.85,
          json: !!opts.json
        });
      try {
        let text;
        try {
          text = await attempt();
        } catch (first) {
          /* un solo nuovo tentativo silenzioso per richiesta, e solo per gli errori di rete transitori */
          if (retried || opts.signal?.aborted || !isTransient(first)) throw first;
          retried = true;
          retryCount++;
          Events.emit('aiRetry', { provider: provider.name, count: retryCount });
          await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS));
          if (opts.signal?.aborted) throw first;
          opts.onReset && opts.onReset();
          text = await attempt();
        }
        if (!opts.background) $('#st').textContent = `Risposta da ${provider.name}`;
        return text;
      } catch (err) {
        if (opts.signal?.aborted) {
          const stopErr = new Error('Generazione interrotta.');
          stopErr.stopped = true;
          throw stopErr;
        }
        const httpStatus = err.status || 0,
          msg = err.message === 'Failed to fetch' ? 'connessione bloccata dal browser o dalla rete' : err.message;
        /* limite sul singolo modello: pausa solo per lui e si prova subito il modello di riserva dello stesso provider */
        if (httpStatus === 429 || httpStatus === 503) {
          COOLDOWN[modelKey(provider, model)] = Date.now() + COOLDOWN_MS;
          errs.push(`${provider.name} · ${model} (${httpStatus}: limite raggiunto, modello in pausa per 60 secondi)`);
          continue;
        }
        if (
          httpStatus === 404 ||
          (httpStatus === 400 && /model|not found|decommission|does not exist|no endpoints|not supported/i.test(msg))
        ) {
          DEAD.add(modelKey(provider, model));
          errs.push(`${provider.name} · ${model} (modello non disponibile, passo al successivo)`);
          continue;
        }
        /* solo autenticazione o credito chiudono il provider: con un'altra chiave non cambierebbe nulla tra i modelli */
        if (httpStatus === 401 || httpStatus === 402 || httpStatus === 403) {
          errs.push(
            `${provider.name} (${httpStatus}: ${httpStatus === 402 ? 'credito esaurito' : 'chiave non valida o senza permessi'})`
          );
          break;
        }
        errs.push(`${provider.name} · ${model} (${msg})`);
        continue;
      }
    }
  }
  const paused = active.flatMap(provider =>
    providerModels(provider)
      .filter(model => COOLDOWN[modelKey(provider, model)] > Date.now())
      .map(model => provider.name + ' · ' + model)
  );
  throw new Error(
    'Nessun provider ha risposto: ' +
      errs.join('; ') +
      (paused.length ? `. In pausa: ${paused.join(', ')}` : '') +
      '. Controlla chiavi, nomi dei modelli o limiti giornalieri.'
  );
}
/* interroga l'API ufficiale del provider per l'elenco dei modelli reali */
async function listModels(provider) {
  const ctl = new AbortController(),
    timer = setTimeout(() => ctl.abort(), 20000);
  const getJson = async (url, headers) => {
    const response = await AI.adapter.request({
      kind: 'models',
      service: serviceOf(provider),
      url,
      headers: headers || {},
      signal: ctl.signal
    });
    if (!response.ok) await throwHttpError(response);
    return response.json();
  };
  try {
    if (provider.type === 'gemini') {
      if (!apiKey(provider)) throw new Error('inserisci prima la chiave API');
      const out = [];
      let tok = '';
      do {
        const j = await getJson(
          `https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&key=${encodeURIComponent(apiKey(provider))}${tok ? '&pageToken=' + encodeURIComponent(tok) : ''}`
        );
        (j.models || []).forEach(model => {
          if ((model.supportedGenerationMethods || []).includes('generateContent') && model.name)
            out.push(String(model.name).replace(/^models\//, ''));
        });
        tok = j.nextPageToken || '';
      } while (tok && out.length < 3000);
      return { list: [...new Set(out)].sort() };
    }
    /* AI locale con endpoint modificabile (LM Studio, Ollama, llama.cpp…): elenco OpenAI /models, chiave facoltativa;
       se il server non lo espone si prova l'elenco nativo di Ollama */
    if (provider.custom) {
      const headers = {};
      if (apiKey(provider)) headers.Authorization = 'Bearer ' + apiKey(provider);
      let list = [];
      try {
        const j = await getJson(provider.url + '/models', headers);
        list = (Array.isArray(j.data) ? j.data : Array.isArray(j.models) ? j.models : [])
          .map(model => model && (model.id || model.name || model.model))
          .filter(Boolean)
          .map(String);
      } catch (err) {
        if (ctl.signal.aborted) throw err;
        const j = await getJson(String(provider.url).replace(/\/v1\/?$/, '') + '/api/tags');
        list = (j.models || []).map(model => model.name || model.model).filter(Boolean);
      }
      return { list: [...new Set(list)].sort() };
    }
    if (provider.local) {
      const j = await getJson(String(provider.url).replace(/\/v1\/?$/, '') + '/api/tags');
      return {
        list: (j.models || [])
          .map(model => model.name || model.model)
          .filter(Boolean)
          .sort()
      };
    }
    const isOR = /openrouter\.ai/i.test(provider.url);
    if (!apiKey(provider) && !isOR) throw new Error('inserisci prima la chiave API');
    const headers = {};
    if (apiKey(provider)) headers.Authorization = 'Bearer ' + apiKey(provider);
    openRouterHeaders(provider, headers);
    const j = await getJson(provider.url + '/models', headers);
    let list = (Array.isArray(j.data) ? j.data : Array.isArray(j) ? j : [])
      .filter(
        model =>
          model &&
          model.id &&
          model.active !== false &&
          model.capabilities?.completion_chat !== false &&
          !/embed|whisper|tts|moderation|guard|transcri|ocr/i.test(model.id)
      )
      .map(model => String(model.id));
    list = [...new Set(list)];
    if (isOR) {
      const free = model => model === 'openrouter/free' || /:free$/.test(model);
      list.sort((left, right) => free(right) - free(left) || left.localeCompare(right));
      return { list: list, free };
    }
    return { list: list.sort() };
  } catch (err) {
    if (ctl.signal.aborted) throw new Error('nessuna risposta dal provider');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/* ----- esportazione nel namespace ----- */
Object.defineProperty(AI, 'retryCount', {
  get: () => retryCount,
  enumerable: true,
  configurable: true
});
Object.assign(AI, {
  throwHttpError,
  COOLDOWN,
  DEAD,
  COOLDOWN_MS,
  modelKey,
  providerModels,
  providerPaused,
  clearProviderState,
  splitDirection,
  stripDirection,
  stripThinking,
  readSSE,
  openRouterHeaders,
  REASON_ERR,
  NO_JSON_MODE,
  callModelOnce,
  callModel,
  isTransient,
  friendlyError,
  askAI,
  listModels
});
})(window.Cronache);

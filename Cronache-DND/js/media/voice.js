/* =====================================================================================
   CRONACHE — js/media/voice.js
   VoceBardo — narrazione vocale
   Voce del Narratore: segmentazione in frasi del testo in streaming, coda di sintesi, Gemini
   TTS, ElevenLabs, voci del browser (Web Speech) come ripiego, e ducking automatico della
   musica di BardoAudio.
   Il codice è quello dell'originale, riga per riga; cambiano solo i riferimenti ad altri moduli
   (nome → Layer.nome) e l'import iniziale dei dati statici. Il corpo non è indentato di proposito.
   ===================================================================================== */
(function (C) {
'use strict';
const { AI, Core, Data, Events, Media } = C;
const { clampInt, clampStr, store } = Core;


/* ================= voce: il Narratore =================
   Narrazione vocale neurale, senza librerie esterne.
   Motori: Google Gemini TTS (primario) → ElevenLabs (facoltativo) → voci del browser (ripiego offline).
   Le frasi complete entrano in coda mentre il Master scrive, così la voce parte dopo 1-2 secondi.
   Mentre il Narratore parla, BardoAudio abbassa la musica di sottofondo (ducking). */
const VoceBardo = (() => {
  const STORAGE_KEY = 'cr_voce';
  const { PRESETS, LEGACY_PRESETS, ENGINES, GEM_MODELS, EL_MODEL, EL_DEFAULT_VOICES, MERGE_MAX, MIN_LEN, SAMPLE, CHUNK_MIN, CHUNK_MAX, PREV_MAX } = Data.TTS;
  /* velocità del Narratore: da 0.7x a 2.0x a passi di 0.05 (Fase 10; vale per tutte le letture, Riascolta e Prova voce compresi) */
  const RATE_MIN = 0.7,
    RATE_MAX = 2,
    RATE_PRESETS = [
      [0.85, 'Lenta'],
      [1, 'Normale'],
      [1.2, 'Vivace'],
      [1.4, 'Svelta'],
      [2, 'Rapida']
    ];
  const cleanRate = value => {
    const num = Number(value);
    if (!Number.isFinite(num)) return 1;
    return Math.round(Math.min(RATE_MAX, Math.max(RATE_MIN, num)) * 20) / 20;
  };
  const prefs = { on: true, preset: 'brando', engine: 'auto', vol: 90, elKey: '', elVoice: '', rate: 1 };
  try {
    const j = JSON.parse(store.get(STORAGE_KEY));
    if (j && typeof j === 'object') {
      prefs.on = j.on !== false;
      const savedPreset = LEGACY_PRESETS[j.preset] || j.preset;
      if (PRESETS.some(presetDef => presetDef.id === savedPreset)) prefs.preset = savedPreset;
      if (ENGINES.some(engine => engine[0] === j.engine)) prefs.engine = j.engine;
      prefs.vol = clampInt(j.vol, 90, 0, 100);
      prefs.elKey = Core.cleanApiKey(j.elKey, 200);
      prefs.elVoice = clampStr(j.elVoice, 60).trim();
      if (j.rate !== undefined) prefs.rate = cleanRate(j.rate);
    }
  } catch (err) {}
  const save = () => store.set(STORAGE_KEY, JSON.stringify(prefs));
  /* durante «Ascolta anteprima» di un profilo vale quel profilo, senza cambiare la scelta salvata */
  let previewId = '';
  const preset = () => PRESETS.find(presetDef => presetDef.id === (previewId || prefs.preset)) || PRESETS[0];
  const speed = () => Math.min(2.4, prefs.rate * (preset().rm || 1));
  const sleep = delayMs => new Promise(resolve => setTimeout(resolve, delayMs));

  /* ---------- stato ---------- */
  const listeners = [],
    waiters = [],
    engineCooldown = {},
    deadModels = new Set(),
    CACHE = new Map();
  let statusMsg = '',
    used = '',
    usedModel = '',
    replayFor = null,
    lastItem = null; /* ultimo blocco accodato: il suo testo diventa previous_text del successivo (ElevenLabs) */
  let queue = [],
    currentItem = null,
    generation = 0,
    epoch = 0,
    itemSeq = 0,
    running = false,
    paused = false,
    chainOnce = false;
  let audioCtx = null,
    voiceGain = null,
    srcNode = null,
    duckTimer = 0,
    ducking = false,
    speechUnlocked = false;
  const newStream = () => ({ pos: 0, carry: '', last: '', live: false, spoke: false, first: false });
  let stream = newStream();
  const active = () => !paused && (!!currentItem || queue.length > 0 || (stream.live && stream.spoke));
  function setDuck(active2) {
    if (ducking === active2) return;
    ducking = active2;
    try {
      Media.BardoAudio.duck(active2);
    } catch (err) {}
  }
  /* la musica risale solo dopo una breve esitazione, per non "pompare" tra una frase e l'altra */
  function updateDuck() {
    if (active()) {
      clearTimeout(duckTimer);
      duckTimer = 0;
      setDuck(true);
    } else if (ducking && !duckTimer)
      duckTimer = setTimeout(() => {
        duckTimer = 0;
        if (!active()) setDuck(false);
      }, 1200);
  }
  function notify() {
    updateDuck();
    listeners.forEach(listener => {
      try {
        listener();
      } catch (err) {}
    });
  }

  /* ---------- pulizia del testo ---------- */
  function sanitize(text) {
    return String(text || '')
      .replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, ' ')
      .replace(/```[\s\S]*?(?:```|$)/g, ' ')
      .replace(/`[^`\n]*`/g, ' ')
      .replace(/\[[^\]\n]{0,300}\]/g, ' ')
      .replace(/[\[\]]/g, ' ')
      .replace(/^\s*[-•]\s+/gm, '')
      .replace(/[*_#>]+/g, '')
      .replace(/\s+([,.;:!?…])/g, '$1')
      .replace(/\s+/g, ' ')
      .trim();
  }
  const speakable = text => /[\p{L}\p{N}]/u.test(text);

  /* ---------- da testo in arrivo a frasi complete ---------- */
  const ABBREVIATION_RE = /(?:^|[\s(«"“'])(?:sig|sigg|dott|dr|prof|ing|avv|cap|ca|pag|fig|art|sr|sra)$/i;
  /* Smart Buffering (motori neurali): la prima frase parte subito, per una voce pronta in 1-2 secondi; le
     successive si raggruppano in blocchi da CHUNK_MIN–CHUNK_MAX caratteri (280–400) chiusi su fine frase
     (. ! ? …), così ogni richiesta TTS ha abbastanza contesto per un'intonazione continua. Con le voci del
     browser resta la segmentazione frase per frase (latenza minima, nessun limite di durata). */
  const smartBuffering = () => order()[0] !== 'browser';
  const SENTENCE_END_RE = /[.!?…]["'»”’)]*$/;
  function emitSmart(sentence, streamState, final) {
    if (!streamState.first) {
      const txt = streamState.carry ? streamState.carry + ' ' + sentence : sentence;
      if (!final && txt.length < MIN_LEN) {
        streamState.carry = txt;
        return;
      }
      streamState.carry = '';
      streamState.first = true;
      enqueue(txt);
      return;
    }
    if (streamState.carry && streamState.carry.length + 1 + sentence.length > CHUNK_MAX) {
      enqueue(streamState.carry);
      streamState.carry = '';
    }
    streamState.carry = streamState.carry ? streamState.carry + ' ' + sentence : sentence;
    if (streamState.carry.length >= CHUNK_MIN && SENTENCE_END_RE.test(streamState.carry)) {
      enqueue(streamState.carry);
      streamState.carry = '';
    }
  }
  function emitSentence(raw, streamState, final) {
    let sentence = sanitize(raw);
    if (!sentence || !speakable(sentence)) return;
    /* titoli ed elenchi senza punteggiatura: un punto fermo dà la pausa che altrimenti la voce non farebbe */
    if (!/[.!?…,;:»"”’)]$/.test(sentence)) sentence += '.';
    if (smartBuffering()) {
      emitSmart(sentence, streamState, final);
      return;
    }
    const txt = streamState.carry ? streamState.carry + ' ' + sentence : sentence;
    streamState.carry = '';
    if (!final && txt.length < MIN_LEN) {
      streamState.carry = txt;
      return;
    }
    enqueue(txt);
  }
  /* t è il testo visibile finora (cumulativo); st.pos indica da dove non è ancora stato inviato nulla.
     Una frase si chiude con . ! ? … seguiti da spazio, oppure con un a capo. I tag [..] non spezzano le frasi
     e, se ancora aperti, fanno attendere. */
  function scan(text, streamState, final) {
    let i = streamState.pos,
      start = streamState.pos;
    const cut = end => {
      emitSentence(text.slice(start, end), streamState, false);
      start = end;
      streamState.pos = end;
    };
    while (i < text.length) {
      const char = text[i];
      if (char === '[') {
        const j = text.indexOf(']', i),
          index = text.indexOf('\n', i);
        if (j >= 0 && (index < 0 || index > j) && j - i <= 300) {
          i = j + 1;
          continue;
        }
        if (!final && j < 0 && index < 0 && text.length - i < 300) break;
        i++;
        continue;
      }
      if (char === '\n') {
        cut(i);
        while (i < text.length && /\s/.test(text[i])) i++;
        start = streamState.pos = i;
        continue;
      }
      if (char === '.' || char === '!' || char === '?' || char === '…') {
        let end = i + 1;
        while (end < text.length && /[.!?…]/.test(text[end])) end++;
        while (end < text.length && /["'»”’)\]*_]/.test(text[end])) end++;
        if (end >= text.length) {
          if (!final) break;
          i = end;
          break;
        }
        if (/\s/.test(text[end])) {
          if (char === '.' && end === i + 1 && ABBREVIATION_RE.test(text.slice(Math.max(start, i - 12), i))) {
            i = end;
            continue;
          }
          cut(end);
          i = end;
          continue;
        }
        i = end;
        continue;
      }
      if ((char === ',' || char === ';' || char === ':') && i - start > 240) {
        if (i + 1 >= text.length) {
          if (!final) break;
        } else if (/\s/.test(text[i + 1])) {
          cut(i + 1);
          i++;
          continue;
        }
      }
      i++;
    }
    if (final) {
      emitSentence(text.slice(start), streamState, true);
      streamState.pos = text.length;
      if (streamState.carry) {
        const carry = streamState.carry;
        streamState.carry = '';
        enqueue(carry);
      }
    }
  }

  /* ---------- Web Audio per la voce (contesto separato da quello della musica) ---------- */
  const volumeCurve = () => Math.pow(prefs.vol / 100, 1.5);
  function voiceContext() {
    if (audioCtx && audioCtx.state !== 'closed') return audioCtx;
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return null;
    try {
      audioCtx = new AudioContext();
    } catch (err) {
      audioCtx = null;
      return null;
    }
    voiceGain = audioCtx.createGain();
    voiceGain.gain.value = volumeCurve();
    voiceGain.connect(audioCtx.destination);
    return audioCtx;
  }
  /* i browser (Safari in particolare) sbloccano l'audio solo dentro un gesto: lo si prepara a ogni tocco */
  function unlock() {
    if (!prefs.on) return;
    try {
      const context = voiceContext();
      if (context && context.state !== 'running' && !paused) context.resume().catch(() => {});
    } catch (err) {}
    try {
      if (!speechUnlocked && 'speechSynthesis' in window && prefs.engine !== 'gemini' && prefs.engine !== 'eleven') {
        speechUnlocked = true;
        const utterance = new SpeechSynthesisUtterance(' ');
        utterance.volume = 0;
        speechSynthesis.speak(utterance);
      }
    } catch (err) {}
  }
  ['pointerdown', 'keydown', 'touchend'].forEach(eventName =>
    document.addEventListener(eventName, unlock, { capture: true, passive: true })
  );
  function pcmBuf(context, samples, rate, channels) {
    channels = Math.max(1, Math.min(2, channels | 0 || 1));
    const value = Math.floor(samples.length / channels);
    if (value < 1) throw new Error('audio vuoto');
    const buffer = context.createBuffer(channels, value, rate);
    for (let channel = 0; channel < channels; channel++) {
      const channelData = buffer.getChannelData(channel);
      for (let i = 0; i < value; i++) channelData[i] = samples[i * channels + channel];
    }
    return buffer;
  }
  /* toglie il silenzio ai bordi: tra una frase e l'altra non restano pause da "buco" */
  function trimBuf(context, buffer) {
    try {
      const channelData = buffer.getChannelData(0),
        threshold = 0.012,
        sampleRate = buffer.sampleRate;
      let start = 0,
        end = channelData.length - 1;
      while (start < end && Math.abs(channelData[start]) < threshold) start++;
      while (end > start && Math.abs(channelData[end]) < threshold) end--;
      start = Math.max(0, start - Math.floor(sampleRate * 0.05));
      end = Math.min(channelData.length - 1, end + Math.floor(sampleRate * 0.14));
      if (end <= start || (start < sampleRate * 0.04 && channelData.length - 1 - end < sampleRate * 0.04))
        return buffer;
      const trimmed = context.createBuffer(buffer.numberOfChannels, end - start + 1, sampleRate);
      for (let channel = 0; channel < buffer.numberOfChannels; channel++)
        trimmed.getChannelData(channel).set(buffer.getChannelData(channel).subarray(start, end + 1));
      return trimmed;
    } catch (err) {
      return buffer;
    }
  }
  function parseWav(bytes) {
    if (bytes.byteLength < 44) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let offset = 12,
      fmt = null,
      data = null;
    while (offset + 8 <= bytes.byteLength) {
      const id = String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
      let size = view.getUint32(offset + 4, true);
      const body = offset + 8;
      if (id === 'fmt ')
        fmt = {
          tag: view.getUint16(body, true),
          ch: view.getUint16(body + 2, true),
          rate: view.getUint32(body + 4, true),
          bits: view.getUint16(body + 14, true)
        };
      else if (id === 'data') {
        if (body + size > bytes.byteLength || size === 0xffffffff) size = bytes.byteLength - body;
        data = [body, size];
        break;
      }
      offset = body + size + (size & 1);
    }
    if (!fmt || !data || fmt.bits !== 16 || (fmt.tag !== 1 && fmt.tag !== 0xfffe)) return null;
    const value = Math.floor(data[1] / 2),
      samples = new Float32Array(value);
    for (let i = 0; i < value; i++) samples[i] = view.getInt16(data[0] + i * 2, true) / 32768;
    return { samples: samples, rate: fmt.rate, ch: fmt.ch || 1 };
  }
  const decodeCont = (context, arrayBuffer) =>
    new Promise((resolve, reject) => {
      try {
        const promise = context.decodeAudioData(arrayBuffer, resolve, reject);
        if (promise && promise.then) promise.then(resolve, reject);
      } catch (err) {
        reject(err);
      }
    });
  /* PCM lineare (24 kHz, 16 bit, mono) oppure un contenitore standard (WAV, MP3, OGG, FLAC, AAC) */
  async function toBuffer(bytes, mime) {
    const context = voiceContext();
    if (!context) throw new Error("questo browser non supporta l'audio");
    mime = String(mime || '');
    const riff = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46;
    let buf = null;
    if (riff) {
      try {
        const wav = parseWav(bytes);
        if (wav) buf = pcmBuf(context, wav.samples, wav.rate, wav.ch);
      } catch (err) {}
    }
    if (!buf) {
      const isPcm = /l16|pcm/i.test(mime),
        cont =
          riff ||
          (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) ||
          (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) ||
          (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) ||
          (bytes[0] === 0x66 && bytes[1] === 0x4c && bytes[2] === 0x61 && bytes[3] === 0x43) ||
          (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70);
      if (!isPcm && (cont || /wav|mpeg|mp3|ogg|opus|flac|aac|mp4|webm/i.test(mime)))
        buf = await decodeCont(context, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
      else {
        const rate = +(/rate=(\d+)/i.exec(mime) || [])[1] || 24000,
          value = Math.floor(bytes.byteLength / 2),
          view = new DataView(bytes.buffer, bytes.byteOffset, value * 2),
          samples = new Float32Array(value);
        for (let i = 0; i < value; i++) samples[i] = view.getInt16(i * 2, true) / 32768;
        buf = pcmBuf(context, samples, rate, 1);
      }
    }
    return trimBuf(context, buf);
  }
  const b64dec = base64 => {
    const bin = atob(base64),
      bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  };

  /* ---------- rete ----------
     Ogni richiesta TTS passa dall'aiAdapter (js/ai/adapter.js, Fase 11E): stesso punto d'uscita del testo, così un
     futuro proxy sostituisce solo il trasporto. opt.service = 'gemini' | 'elevenlabs'. */
  async function fetchT(url, opt, sig, timeoutMs) {
    const ctl = new AbortController(),
      onAbort = () => ctl.abort();
    let timedOut = false;
    if (sig) {
      if (sig.aborted) ctl.abort();
      else sig.addEventListener('abort', onAbort, { once: true });
    }
    const timer = setTimeout(() => {
      timedOut = true;
      ctl.abort();
    }, timeoutMs);
    try {
      return await AI.adapter.request({ ...opt, kind: 'tts', url, signal: ctl.signal });
    } catch (err) {
      if (sig && sig.aborted) throw err;
      const netErr = new Error(timedOut ? 'tempo scaduto' : 'connessione non riuscita');
      netErr.status = 0;
      netErr.cool = 20000;
      throw netErr;
    } finally {
      clearTimeout(timer);
      sig && sig.removeEventListener('abort', onAbort);
    }
  }
  async function httpErr(response, label) {
    let detail = '';
    try {
      const j = await response.json();
      detail =
        (j && j.error && j.error.message) ||
        (j && j.detail && (j.detail.message || (typeof j.detail === 'string' ? j.detail : ''))) ||
        (j && j.message) ||
        '';
    } catch (httpError2) {}
    detail = String(detail);
    const httpError = new Error(label + ' (' + response.status + (detail ? ': ' + detail.slice(0, 140) : '') + ')');
    httpError.status = response.status;
    httpError.apiMsg = detail;
    httpError.cool =
      response.status === 429
        ? 60000
        : response.status === 401 ||
            response.status === 403 ||
            (response.status === 400 && /api key|credential|permission|billing/i.test(detail))
          ? 600000
          : 15000;
    if (
      response.status === 404 ||
      (response.status === 400 &&
        /not found|no longer|deprecat|shut ?down|decommission/i.test(detail) &&
        !/api key/i.test(detail))
    )
      httpError.dead = true;
    return httpError;
  }

  /* Google Gemini TTS: usa la chiave Gemini già inserita tra i provider IA */
  const gKey = () => {
    try {
      const found = Core.providers.find(
        provider => provider && provider.type === 'gemini' && Core.cleanApiKey(provider.key)
      );
      return found ? Core.cleanApiKey(found.key) : '';
    } catch (err) {
      return '';
    }
  };
  async function gemCall(model, key, text, sig, presetInfo) {
    const isV3 = /^gemini-3/.test(model),
      stile = 'voce ' + presetInfo.stile;
    const makeBody = classic =>
      isV3
        ? {
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text,
                    speech_metadata: {
                      style:
                        'Narratore teatrale di un gioco di ruolo fantasy, in lingua italiana: ' +
                        stile +
                        '; ritmo calmo, pause drammatiche, intonazione espressiva.'
                    }
                  }
                ]
              }
            ],
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: classic
                  ? { prebuiltVoiceConfig: { voiceName: presetInfo.gem } }
                  : { voice: presetInfo.gem }
              }
            }
          }
        : {
            contents: [
              {
                parts: [
                  {
                    text:
                      'Recita in italiano come un narratore teatrale di un gioco di ruolo fantasy, con ' +
                      stile +
                      ', ritmo calmo, pause drammatiche e intonazione espressiva. Leggi soltanto il testo seguente, senza aggiungere nulla:\n\n' +
                      text
                  }
                ]
              }
            ],
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: presetInfo.gem } } }
            }
          };
    const url =
      'https://generativelanguage.googleapis.com/v1beta/models/' +
      encodeURIComponent(model) +
      ':generateContent?key=' +
      encodeURIComponent(key);
    let last = null;
    for (const classic of isV3 ? [false, true] : [true]) {
      for (let att = 0; att < 2; att++) {
        const response = await fetchT(
          url,
          {
            service: 'gemini',
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(makeBody(classic))
          },
          sig,
          30000
        );
        if (!response.ok) {
          last = await httpErr(response, 'Gemini TTS');
          if (response.status >= 500 && att === 0 && !sig.aborted) {
            await sleep(500);
            continue;
          }
          break;
        }
        const j = await response.json().catch(() => null);
        const part =
          j &&
          j.candidates &&
          j.candidates[0] &&
          j.candidates[0].content &&
          (j.candidates[0].content.parts || []).find(part2 => part2.inlineData && part2.inlineData.data);
        if (!part) {
          last = new Error('Gemini TTS: risposta senza audio');
          last.cool = 15000;
          if (att === 0) continue;
          break;
        }
        return toBuffer(b64dec(part.inlineData.data), part.inlineData.mimeType);
      }
      /* se il modello 3.x rifiuta il formato (400), si riprova con lo schema classico delle voci */
      if (!(last && last.status === 400 && !/api key/i.test(last.apiMsg || ''))) break;
    }
    throw last || new Error('Gemini TTS non disponibile');
  }
  async function gemini(text, sig, presetInfo) {
    const key = gKey();
    if (!key) {
      const err = new Error('Gemini TTS: inserisci la chiave Gemini tra i provider IA');
      err.cool = 60000;
      throw err;
    }
    let last = null;
    for (const model of GEM_MODELS) {
      if (deadModels.has(model)) continue;
      try {
        const audioBuf = await gemCall(model, key, text, sig, presetInfo);
        usedModel = model;
        return audioBuf;
      } catch (err) {
        if (sig.aborted) throw err;
        last = err;
        if (err.dead) {
          deadModels.add(model);
          continue;
        }
        throw err;
      }
    }
    throw last || new Error('Gemini TTS: nessun modello vocale disponibile (controlla GEM_MODELS)');
  }

  /* ElevenLabs */
  async function eleven(text, sig, presetInfo, previousText) {
    const key = prefs.elKey.trim();
    if (!key) {
      const err = new Error('ElevenLabs: inserisci la chiave API nelle impostazioni della voce');
      err.cool = 60000;
      throw err;
    }
    const vid = /^[A-Za-z0-9]{10,40}$/.test(prefs.elVoice) ? prefs.elVoice : EL_DEFAULT_VOICES[presetInfo.g];
    const url = 'https://api.elevenlabs.io/v1/text-to-speech/' + vid + '?output_format=mp3_44100_128';
    /* previous_text: il blocco precedente della stessa narrazione, per la continuità prosodica tra le richieste */
    const prev = String(previousText || '').slice(-PREV_MAX);
    const body = lang =>
      JSON.stringify({
        text,
        model_id: EL_MODEL,
        ...(lang ? { language_code: 'it' } : {}),
        ...(lang && prev ? { previous_text: prev } : {}),
        voice_settings: { stability: 0.45, similarity_boost: 0.8 }
      });
    let response = await fetchT(
      url,
      {
        service: 'elevenlabs',
        method: 'POST',
        headers: { 'xi-api-key': key, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
        body: body(true)
      },
      sig,
      30000
    );
    if (!response.ok && (response.status === 400 || response.status === 422))
      response = await fetchT(
        url,
        {
          service: 'elevenlabs',
          method: 'POST',
          headers: { 'xi-api-key': key, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
          body: body(false)
        },
        sig,
        30000
      );
    if (!response.ok) throw await httpErr(response, 'ElevenLabs');
    return toBuffer(new Uint8Array(await response.arrayBuffer()), 'audio/mpeg');
  }
  /* sintesi diretta di un brano per AI.adapter.synthesizeSpeech (Fase 11E): motore 'gemini' o 'eleven', profilo
     attivo, nessuna coda né riproduzione; restituisce un AudioBuffer (stessi limiti, errori e ripieghi della coda) */
  function synthesize({ engine, text, signal, previousText } = {}) {
    const sig = signal || new AbortController().signal,
      clean = String(text || '').trim();
    if (!clean) return Promise.reject(new Error('testo vuoto'));
    if (engine === 'gemini') return gemini(clean, sig, preset());
    if (engine === 'eleven' || engine === 'elevenlabs') return eleven(clean, sig, preset(), previousText);
    return Promise.reject(new Error('motore vocale sconosciuto: usa gemini o eleven'));
  }

  /* ---------- voci del browser ---------- */
  let voices = [];
  const loadV = () => {
    try {
      voices = speechSynthesis.getVoices() || [];
    } catch (err) {
      voices = [];
    }
  };
  try {
    loadV();
    speechSynthesis.addEventListener('voiceschanged', loadV);
  } catch (err) {}
  const MALE_RE = /diego|cosimo|luca|paolo|giorgio|marco|roberto|\bmale\b|uomo|maschi/i,
    FEMALE_RE = /elsa|isabella|alice|federica|paola|francesca|silvia|chiara|female|donna|google italiano/i;
  function pickVoice(gender) {
    const list = voices.filter(utterance => /^it([-_]|$)/i.test(utterance.lang));
    if (!list.length) return null;
    const score = voice => {
      let points = 0;
      const voiceName = voice.name;
      if (/natural|online|neural/i.test(voiceName)) points += 100;
      if (/google/i.test(voiceName)) points += 20;
      if (!voice.localService) points += 5;
      const isMale = MALE_RE.test(voiceName),
        isFemale = FEMALE_RE.test(voiceName);
      if (gender === 'm') {
        if (isMale) points += 50;
        if (isFemale) points -= 50;
      } else {
        if (isFemale) points += 50;
        if (isMale) points -= 50;
      }
      return points;
    };
    return list.slice().sort((left, right) => score(right) - score(left))[0];
  }

  /* ---------- motori in ordine di priorità ---------- */
  function order() {
    const engine = prefs.engine,
      available = {
        gemini: () => !!gKey(),
        eleven: () => !!prefs.elKey.trim(),
        browser: () => 'speechSynthesis' in window
      };
    if (engine !== 'auto') return [engine];
    const now = Date.now(),
      online = navigator.onLine !== false;
    return ['gemini', 'eleven', 'browser'].filter(
      engine2 => available[engine2]() && (engine2 === 'browser' || (online && !(engineCooldown[engine2] > now)))
    );
  }
  const ENGINE_LABELS = { gemini: 'Gemini TTS', eleven: 'ElevenLabs' };
  async function synth(item, sig) {
    const presetInfo = preset(),
      auto = prefs.engine === 'auto';
    let last = null;
    for (const combatant of order()) {
      if (combatant === 'browser') return { kind: 'browser', text: item.text };
      const cacheKey =
          combatant + '|' + (combatant === 'gemini' ? presetInfo.gem : prefs.elVoice || presetInfo.g) + '|' + item.text,
        hit = CACHE.get(cacheKey);
      if (hit) {
        CACHE.delete(cacheKey);
        CACHE.set(cacheKey, hit);
        used = ENGINE_LABELS[combatant];
        return { kind: 'buf', buf: hit };
      }
      try {
        const buf = await (combatant === 'gemini'
          ? gemini(item.text, sig, presetInfo)
          : eleven(item.text, sig, presetInfo, item.prevText));
        CACHE.set(cacheKey, buf);
        if (CACHE.size > 16) CACHE.delete(CACHE.keys().next().value);
        used =
          combatant === 'gemini' && usedModel ? ENGINE_LABELS[combatant] + ' · ' + usedModel : ENGINE_LABELS[combatant];
        statusMsg = '';
        return { kind: 'buf', buf };
      } catch (err) {
        if (sig.aborted) throw err;
        last = err;
        engineCooldown[combatant] = Date.now() + (err.cool || 15000);
        statusMsg = (err.message || 'errore vocale') + (auto ? " — uso un'altra voce" : '');
        notify();
        if (!auto) break;
      }
    }
    if (last) throw last;
    throw new Error(
      prefs.engine === 'browser'
        ? 'Questo browser non ha voci di sintesi.'
        : 'Nessun motore vocale disponibile: inserisci una chiave o scegli Browser Offline.'
    );
  }

  /* ---------- coda ---------- */
  function startSynth(item) {
    item.started = true;
    /* durante la riproduzione le frasi già in attesa si fondono in una sola richiesta: meno chiamate, meno limiti raggiunti */
    if (currentItem && order()[0] !== 'browser') {
      while (
        queue.length > 1 &&
        queue[0] === item &&
        queue[1].epoch === item.epoch &&
        !queue[1].started &&
        item.text.length + queue[1].text.length + 1 <= (smartBuffering() ? CHUNK_MAX : MERGE_MAX)
      ) {
        item.text += ' ' + queue[1].text;
        queue.splice(1, 1);
      }
    }
    item.ac = new AbortController();
    item.p = synth(item, item.ac.signal);
    item.p.catch(() => {});
  }
  function prefetch() {
    if (queue.length && !queue[0].started) startSynth(queue[0]);
  }
  function enqueue(text) {
    const item = {
      id: ++itemSeq,
      text,
      epoch,
      started: false,
      p: null,
      ac: null,
      skipped: false,
      playing: false,
      stopFn: null,
      prevText: lastItem && lastItem.epoch === epoch ? lastItem.text.slice(-PREV_MAX) : ''
    };
    lastItem = item;
    queue.push(item);
    stream.spoke = true;
    prefetch();
    loop();
    notify();
  }
  const holdIfPaused = async gen => {
    while (paused && gen === generation) await new Promise(resolve => waiters.push(resolve));
  };
  async function audioReady(gen) {
    const context = voiceContext();
    if (!context) return false;
    if (context.state !== 'running') {
      try {
        await context.resume();
      } catch (err) {}
      if (context.state !== 'running' && gen === generation) {
        paused = true;
        statusMsg = "Il browser ha bloccato l'audio: premi ▶ per riprendere.";
        notify();
        await holdIfPaused(gen);
        try {
          await context.resume();
        } catch (err) {}
      }
    }
    return gen === generation && context.state === 'running';
  }
  function playBuf(buf, item) {
    return new Promise(res => {
      const context = voiceContext(),
        source = context.createBufferSource();
      source.buffer = buf;
      source.playbackRate.value = speed();
      source.connect(voiceGain);
      srcNode = source;
      source.onended = () => {
        if (srcNode === source) srcNode = null;
        res();
      };
      item.stopFn = () => {
        try {
          source.onended = null;
          source.stop();
        } catch (err) {}
        if (srcNode === source) srcNode = null;
        res();
      };
      try {
        source.start();
      } catch (err) {
        res();
      }
    });
  }
  function playBrowser(text, item) {
    return new Promise(res => {
      const speech = window.speechSynthesis;
      if (!speech) {
        res();
        return;
      }
      const presetInfo = preset(),
        voiceObj = pickVoice(presetInfo.g),
        utterance = new SpeechSynthesisUtterance(text);
      if (voiceObj) {
        utterance.voice = voiceObj;
        utterance.lang = voiceObj.lang;
      } else utterance.lang = 'it-IT';
      const known = voiceObj && (presetInfo.g === 'm' ? MALE_RE.test(voiceObj.name) : FEMALE_RE.test(voiceObj.name));
      utterance.rate = speed();
      /* timbro del profilo: intonazione propria, corretta se la voce del browser non è del sesso giusto */
      utterance.pitch = Math.max(0.5, Math.min(1.6, (presetInfo.pitch || 1) * (known ? 1 : presetInfo.g === 'm' ? 0.85 : 1.06)));
      utterance.volume = prefs.vol / 100;
      used = 'Voce del browser' + (voiceObj ? ' · ' + voiceObj.name.replace(/^Microsoft\s+/, '') : '');
      let done = false,
        watchdog = 0;
      const fin = () => {
        if (done) return;
        done = true;
        clearTimeout(watchdog);
        res();
      };
      /* alcuni browser non emettono mai "end": una scadenza stimata, riarmata da ogni evento della voce, evita che la coda si blocchi */
      const budget = () => Math.max(4000, (text.length * 95) / utterance.rate) + 3000;
      const arm = delayMs => {
        clearTimeout(watchdog);
        watchdog = setTimeout(() => {
          if (done) return;
          if (paused || speech.speaking || speech.pending) arm(2500);
          else fin();
        }, delayMs);
      };
      utterance.onend = fin;
      utterance.onerror = fin;
      utterance.onstart = () => arm(budget());
      utterance.onboundary = () => arm(budget());
      utterance.onresume = () => arm(budget());
      item.stopFn = () => {
        try {
          speech.cancel();
        } catch (err) {}
        fin();
      };
      arm(budget() + 4000);
      try {
        speech.speak(utterance);
      } catch (err) {
        fin();
      }
    });
  }
  async function loop() {
    if (running) return;
    running = true;
    const gen = generation;
    try {
      while (gen === generation && queue.length) {
        const item = queue.shift();
        currentItem = item;
        if (!item.started) startSynth(item);
        notify();
        prefetch();
        let result = null;
        try {
          result = await item.p;
        } catch (err) {
          if (gen !== generation) return;
          if (!item.skipped && !statusMsg) statusMsg = (err && err.message) || 'errore vocale';
          currentItem = null;
          notify();
          continue;
        }
        if (gen !== generation) return;
        if (item.skipped) {
          currentItem = null;
          notify();
          continue;
        }
        await holdIfPaused(gen);
        if (gen !== generation) return;
        if (item.skipped) {
          currentItem = null;
          notify();
          continue;
        }
        if (result.kind === 'buf' && !(await audioReady(gen))) {
          if (gen !== generation) return;
          currentItem = null;
          notify();
          continue;
        }
        if (item.skipped) {
          currentItem = null;
          notify();
          continue;
        }
        item.playing = true;
        notify();
        try {
          if (result.kind === 'buf') await playBuf(result.buf, item);
          else await playBrowser(result.text, item);
        } catch (err) {
          statusMsg = 'Riproduzione non riuscita';
        }
        if (gen !== generation) return;
        currentItem = null;
        notify();
      }
    } finally {
      if (gen === generation) {
        running = false;
        currentItem = null;
        if (!queue.length && paused) {
          paused = false;
          try {
            audioCtx && audioCtx.resume();
          } catch (err) {}
        }
        if (!queue.length) replayFor = null;
        notify();
      }
    }
  }

  /* ---------- comandi ---------- */
  function stop() {
    previewId = '';
    generation++;
    running = false;
    queue.forEach(item => {
      try {
        item.ac && item.ac.abort();
      } catch (err) {}
    });
    queue = [];
    if (currentItem) {
      currentItem.skipped = true;
      try {
        currentItem.ac && currentItem.ac.abort();
      } catch (err) {}
      try {
        currentItem.stopFn && currentItem.stopFn();
      } catch (err) {}
      currentItem = null;
    }
    if (srcNode) {
      try {
        srcNode.onended = null;
        srcNode.stop();
      } catch (err) {}
      srcNode = null;
    }
    try {
      if ('speechSynthesis' in window) {
        speechSynthesis.cancel();
        speechSynthesis.resume();
      }
    } catch (err) {}
    paused = false;
    try {
      audioCtx && audioCtx.state === 'suspended' && audioCtx.resume().catch(() => {});
    } catch (err) {}
    waiters.splice(0).forEach(wake => wake());
    replayFor = null;
    stream = newStream();
    clearTimeout(duckTimer);
    duckTimer = 0;
    setDuck(false);
    notify();
  }
  function skip() {
    if (!currentItem) return;
    currentItem.skipped = true;
    try {
      currentItem.ac && currentItem.ac.abort();
    } catch (err) {}
    try {
      currentItem.stopFn && currentItem.stopFn();
    } catch (err) {}
    notify();
  }
  function pause() {
    if (paused || (!currentItem && !queue.length)) return;
    paused = true;
    try {
      audioCtx && audioCtx.state === 'running' && audioCtx.suspend().catch(() => {});
    } catch (err) {}
    try {
      'speechSynthesis' in window && speechSynthesis.pause();
    } catch (err) {}
    clearTimeout(duckTimer);
    duckTimer = 0;
    setDuck(false);
    notify();
  }
  function resume() {
    if (!paused) return;
    paused = false;
    try {
      audioCtx && audioCtx.resume().catch(() => {});
    } catch (err) {}
    try {
      'speechSynthesis' in window && speechSynthesis.resume();
    } catch (err) {}
    waiters.splice(0).forEach(wake => wake());
    notify();
  }
  /* lettura di un testo intero, a richiesta (Riascolta, prova della voce): funziona anche a voce spenta */
  function speakText(text, button) {
    stop();
    epoch++;
    unlock();
    replayFor = button || null;
    scan(String(text || ''), { pos: 0, carry: '', last: '', live: false, spoke: false }, true);
    if (!queue.length && !currentItem) replayFor = null;
    notify();
  }
  const speakAuto = text => {
    if (prefs.on && document.body.dataset.v === 'play') speakText(text);
  };

  /* ---------- streaming del Master ---------- */
  /* inizio di una risposta: di norma azzera la voce; nelle continuazioni automatiche la coda resta */
  function begin(keep) {
    keep = keep || chainOnce;
    chainOnce = false;
    if (keep) {
      stream = newStream();
    } else stop();
    epoch++;
    stream.live = true;
    notify();
  }
  const chain = () => {
    chainOnce = true;
  };
  function feed(text) {
    if (document.body.dataset.v !== 'play') return;
    text = AI.stripThinking(String(text || ''), true);
    stream.last = text;
    if (stream.pos > text.length) stream.pos = text.length;
    if (!prefs.on) {
      stream.pos = text.length;
      return;
    }
    scan(text, stream, false);
  }
  function flushStream(text) {
    const finalText = typeof text === 'string' ? AI.stripThinking(text) : stream.last;
    stream.live = false;
    if (!prefs.on || document.body.dataset.v !== 'play') {
      stream = newStream();
      notify();
      return;
    }
    if (stream.pos > finalText.length) stream.pos = finalText.length;
    scan(finalText, stream, true);
    stream = newStream();
    notify();
  }
  /* nuovo tentativo di generazione (altro modello): si scarta solo ciò che questa risposta ha già accodato */
  function reset() {
    queue = queue.filter(item => {
      if (item.epoch === epoch) {
        try {
          item.ac && item.ac.abort();
        } catch (err) {}
        return false;
      }
      return true;
    });
    if (currentItem && currentItem.epoch === epoch) skip();
    const live = stream.live;
    stream = newStream();
    stream.live = live;
    notify();
  }

  /* ---------- preferenze ---------- */
  function setOn(enabled) {
    prefs.on = !!enabled;
    save();
    if (!prefs.on) stop();
    else unlock();
    notify();
  }
  /* «Ascolta anteprima»: la frase d'esempio con il timbro del profilo indicato, senza sceglierlo */
  function previewProfile(id) {
    if (!PRESETS.some(presetDef => presetDef.id === id)) return false;
    speakText(SAMPLE);
    previewId = id;
    notify();
    return true;
  }
  function setPreset(id) {
    id = LEGACY_PRESETS[id] || id;
    if (PRESETS.some(presetDef => presetDef.id === id)) {
      previewId = '';
      prefs.preset = id;
      save();
      notify();
    }
  }
  function setEngine(engine) {
    if (ENGINES.some(def => def[0] === engine)) {
      prefs.engine = engine;
      statusMsg = '';
      engineCooldown.gemini = engineCooldown.eleven = 0;
      save();
      notify();
    }
  }
  function setVol(value) {
    prefs.vol = clampInt(value, 90, 0, 100);
    if (voiceGain) voiceGain.gain.setTargetAtTime(volumeCurve(), audioCtx.currentTime, 0.03);
    save();
    notify();
  }
  function setRate(value) {
    prefs.rate = cleanRate(value);
    /* la frase già in riproduzione da un motore neurale accelera subito; quella del browser dalla prossima */
    if (srcNode) {
      try {
        srcNode.playbackRate.value = speed();
      } catch (err) {}
    }
    save();
    notify();
  }
  function setElKey(key) {
    prefs.elKey = Core.cleanApiKey(key, 200);
    engineCooldown.eleven = 0;
    save();
    notify();
  }
  function setElVoice(voiceId) {
    prefs.elVoice = clampStr(voiceId, 60).trim();
    save();
    notify();
  }
  function forgetKeys() {
    prefs.elKey = '';
    engineCooldown.eleven = 0;
    save();
    notify();
  }

  /* la voce tace quando si lascia la partita o si cambia campagna */
  new MutationObserver(() => {
    if (document.body.dataset.v !== 'play') stop();
  }).observe(document.body, { attributes: true, attributeFilter: ['data-v'] });
  let lastS = null;
  Events.on('state', () => {
    try {
      if (lastS === null) lastS = Core.game;
      else if (Core.game !== lastS) {
        lastS = Core.game;
        stop();
      }
    } catch (err) {}
  });
  addEventListener('pagehide', () => {
    try {
      speechSynthesis.cancel();
    } catch (err) {}
  });
  return {
    PRESETS,
    ENGINES,
    SAMPLE,
    begin,
    chain,
    feed,
    flushStream,
    reset,
    stop,
    skip,
    pause,
    resume,
    togglePause: () => (paused ? resume() : pause()),
    speakText,
    speakAuto,
    setOn,
    setPreset,
    previewProfile,
    setEngine,
    setVol,
    setRate,
    RATE_MIN,
    RATE_MAX,
    RATE_PRESETS,
    setElKey,
    setElVoice,
    forgetKeys,
    synthesize,
    onChange: listener => listeners.push(listener),
    get st() {
      return {
        on: prefs.on,
        preset: prefs.preset,
        preview: previewId,
        engine: prefs.engine,
        vol: prefs.vol,
        rate: prefs.rate,
        elKey: prefs.elKey,
        elVoice: prefs.elVoice,
        paused,
        act: !!currentItem || queue.length > 0,
        speaking: !!currentItem && currentItem.playing && !paused,
        loading: !!currentItem && !currentItem.playing,
        q: queue.length,
        used,
        msg: statusMsg,
        replayFor
      };
    }
  };
})();

/* ----- esportazione nel namespace ----- */
Object.assign(Media, {
  VoceBardo
});
})(window.Cronache);

/* =====================================================================================
   CRONACHE — data/providers.js
   Provider IA predefiniti (Gemini, Groq, OpenRouter, Mistral, AI Locale LM Studio/Ollama con endpoint
   modificabile, Ollama) con i loro modelli, elenco dei
   modelli predefiniti delle versioni precedenti (migrazione), riconoscimento dei modelli leggeri e
   configurazione TTS della voce (preset vocali, motori, modelli Gemini TTS, ElevenLabs).
   Pubblica in window.Cronache.Data (DEFAULT_PROVIDERS, OLD_DEFAULT_MODELS, LIGHT_MODEL_RE) e in
   window.Cronache.Data.TTS (il gruppo di costanti che nell'originale stava dentro VoceBardo).
   Dipendenze di caricamento: dopo js/core/namespace.js
   Il corpo del file NON è indentato di proposito: le stringhe multilinea (prompt) devono restare identiche al carattere.
   ===================================================================================== */
(function (C) {
'use strict';
/* ----- provider IA predefiniti e modelli delle versioni precedenti ----- */
const DEFAULT_PROVIDERS = [
  {
    name: 'Google Gemini',
    type: 'gemini',
    url: '',
    model: 'gemini-3.5-flash-lite, gemini-3.1-flash-lite, gemini-2.5-flash',
    on: true,
    bg: true
  },
  {
    name: 'Groq',
    type: 'openai',
    url: 'https://api.groq.com/openai/v1',
    model: 'openai/gpt-oss-120b, openai/gpt-oss-20b, qwen/qwen3.6-27b',
    on: true,
    bg: true
  },
  {
    name: 'OpenRouter',
    type: 'openai',
    url: 'https://openrouter.ai/api/v1',
    model: 'openrouter/free, google/gemma-3-27b-it:free',
    on: true,
    bg: false
  },
  {
    name: 'Mistral',
    type: 'openai',
    url: 'https://api.mistral.ai/v1',
    model: 'mistral-small-latest',
    on: true,
    bg: false
  },
  {
    /* AI locale con endpoint modificabile: LM Studio (predefinito, porta 1234), Ollama (porta 11434), llama.cpp, vLLM…
       La chiave API è facoltativa. Serve un server compatibile OpenAI con CORS abilitato. */
    name: 'AI Locale (LM Studio / Ollama)',
    type: 'openai',
    url: 'http://localhost:1234/v1',
    model: 'local-model',
    on: false,
    bg: false,
    local: true,
    custom: true
  },
  {
    name: 'Ollama (sul tuo PC)',
    type: 'openai',
    url: 'http://localhost:11434/v1',
    model: 'llama3.1',
    on: false,
    bg: false,
    local: true
  }
];
/* valori predefiniti delle versioni precedenti: se non li hai cambiati, passano ai nuovi */
const OLD_DEFAULT_MODELS = {
  'Google Gemini': ['gemini-2.5-flash', 'gemini-3.5-flash-lite', 'gemini-2.5-flash, gemini-3.5-flash-lite'],
  Groq: [
    'llama-3.3-70b-versatile',
    'openai/gpt-oss-120b',
    'openai/gpt-oss-120b, openai/gpt-oss-20b',
    'llama-3.3-70b-versatile, openai/gpt-oss-120b, openai/gpt-oss-20b'
  ],
  OpenRouter: [
    'meta-llama/llama-3.3-70b-instruct:free',
    'deepseek/deepseek-r1-0528:free, meta-llama/llama-3.3-70b-instruct:free',
    'openrouter/free, google/gemma-3-27b-it:free, meta-llama/llama-3.3-70b-instruct:free'
  ]
};

/* ----- riconoscimento dei modelli "leggeri" ----- */
const LIGHT_MODEL_RE = /(?:^|[^a-z])(?:lite|mini|nano|small)|(?:^|[^\d.])(?:20b|8b|9b)/i;

/* ----- configurazione della voce del Narratore (TTS): preset vocali, motori, modelli Gemini TTS, ElevenLabs ----- */
/* 6 profili del Narratore (Fase 10): voce Gemini, sesso per le voci del browser, intonazione (pitch) e passo (rm, moltiplica
   la velocità scelta) per dare a ognuno il suo timbro; «stile» guida Gemini TTS. I vecchi id restano validi (LEGACY). */
const PRESETS = [
  { id: 'brando', g: 'm', nome: 'Brando', tratto: 'deciso e cinematografico', gem: 'Alnilam', pitch: 0.92, rm: 1, stile: 'decisa, profonda e cinematografica, da trailer di una grande saga' },
  { id: 'selene', g: 'f', nome: 'Selene', tratto: 'morbida e mistica', gem: 'Achernar', pitch: 1.08, rm: 0.94, stile: 'morbida, avvolgente e mistica, come una sacerdotessa che sussurra alla luna' },
  { id: 'corvo', g: 'm', nome: 'Corvo', tratto: 'ruvido e misterioso', gem: 'Algenib', pitch: 0.78, rm: 0.95, stile: 'ruvida, roca e misteriosa, quasi sussurrata nei momenti di tensione' },
  { id: 'alba', g: 'f', nome: 'Alba', tratto: 'chiara e calda', gem: 'Sulafat', pitch: 1.12, rm: 1.04, stile: 'chiara, calda e vivace, da cantastorie di taverna' },
  { id: 'vespera', g: 'f', nome: 'Vespera', tratto: 'enigmatica e magica', gem: 'Kore', pitch: 0.97, rm: 0.97, stile: 'enigmatica, solenne e magica, con un tono profetico e ultraterreno' },
  { id: 'bram', g: 'm', nome: 'Bram', tratto: 'calmo, da cronista', gem: 'Charon', pitch: 1, rm: 1, stile: 'calma, misurata e limpida, da cronista che legge un antico diario' }
];
const LEGACY_PRESETS = { epico: 'brando', oscuro: 'corvo', cantastorie: 'alba', oracolo: 'vespera' };
const ENGINES = [
  ['auto', 'Auto (consigliato)'],
  ['gemini', 'Solo Gemini TTS'],
  ['eleven', 'ElevenLabs'],
  ['browser', 'Browser Offline']
];
/* Modelli Gemini TTS in ordine di preferenza (verificati a dicembre 2026). gemini-3.8-flash-lite-tts sostituisce
   gemini-3.1-flash-tts-preview; gemini-2.5-flash-preview-tts è stato spento il 17 novembre 2026 e resta solo come ultima riserva.
   Un modello che risponde "non trovato" viene escluso per la sessione e si passa al successivo, senza bloccare la voce. */
const GEM_MODELS = [
  'gemini-3.8-flash-lite-tts',
  'gemini-3.8-flash-tts',
  'gemini-3.1-flash-tts-preview',
  'gemini-2.5-flash-preview-tts'
];
const EL_MODEL = 'eleven_flash_v2_5',
  EL_DEFAULT_VOICES = { m: 'pNInz6obpgDQGcFmaJgB', f: '21m00Tcm4TlvDq8ikWAM' };
const MERGE_MAX = 260,
  MIN_LEN = 40;
/* Smart Buffering: blocchi da 280–400 caratteri chiusi su fine frase; previous_text di ElevenLabs fino a 600 caratteri */
const CHUNK_MIN = 280,
  CHUNK_MAX = 400,
  PREV_MAX = 600;
const SAMPLE =
  'Il vento ulula tra le rovine, e una voce antica ti dà il benvenuto, viandante. La tua storia comincia adesso.';

Object.assign(C.Data, {
  DEFAULT_PROVIDERS,
  OLD_DEFAULT_MODELS,
  LIGHT_MODEL_RE
});
/* configurazione TTS: in VoceBardo diventerà  const { PRESETS, ENGINES, GEM_MODELS, EL_MODEL, EL_DEFAULT_VOICES, MERGE_MAX, MIN_LEN, SAMPLE } = Cronache.Data.TTS; */
C.Data.TTS = {
  PRESETS,
  LEGACY_PRESETS,
  ENGINES,
  GEM_MODELS,
  EL_MODEL,
  EL_DEFAULT_VOICES,
  MERGE_MAX,
  MIN_LEN,
  SAMPLE,
  CHUNK_MIN,
  CHUNK_MAX,
  PREV_MAX
};
})(window.Cronache);

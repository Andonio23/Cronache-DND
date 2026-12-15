/* =====================================================================================
   CRONACHE — js/ui/theme-customizer.js
   Aspetto & Colori (Fase 6): 6 temi atmosferici pronti, editor dei 4 colori di base
   (sfondo, pannelli, accento, testo) con le varianti calcolate (bordi, testo attenuato,
   ori, trasparenze), trama di sfondo in CSS puro (nessun file, nessuna risorsa esterna).
   Si carica nel <head>, subito dopo js/core/namespace.js: applica il tema salvato prima del
   primo disegno (nessun lampo del tema predefinito). Le variabili sono quelle di css/theme.css;
   il tema «taverna» (Pergamena & Oro) è quello del foglio di stile, senza sostituzioni.
   Preferenza di questo dispositivo: chiave localStorage «cronache_tema».
   Nessun import/export: pubblica in window.Cronache.UI.Theme.
   ===================================================================================== */
(function (C) {
'use strict';
const { Events, UI } = C;

const STORAGE_KEY = 'cronache_tema';
/* colori di base di css/theme.css (tema Pergamena & Oro) */
const BASE = { bg: '#0c0f12', panel: '#15191e', acc: '#d9a441', ink: '#e8e5db' };
const THEMES = [
  { id: 'taverna', nome: 'Pergamena & Oro', colors: BASE },
  { id: 'gothic', nome: 'Cripta Gotica', colors: { bg: '#0d0b0e', panel: '#18131b', acc: '#c93b4b', ink: '#ece2e5' } },
  { id: 'forest', nome: 'Foresta Elfina', colors: { bg: '#0c1410', panel: '#14211b', acc: '#52b788', ink: '#e3ecdf' } },
  { id: 'arcane', nome: 'Abisso Arcano', colors: { bg: '#0b101b', panel: '#131b2e', acc: '#4cc9f0', ink: '#e2e9f5' } },
  { id: 'parchment_day', nome: 'Pergamena Diurna', colors: { bg: '#f4ecd8', panel: '#ebe0c5', acc: '#8c5a2b', ink: '#231a12' } },
  { id: 'custom', nome: 'Personalizzato', colors: null }
];
const TEXTURES = [
  ['nessuna', 'Nessuna'],
  ['grana', 'Grana Pergamena'],
  ['pietra', 'Pietra Antica'],
  ['nebbia', 'Nebbia Runica']
];
const COLOR_KEYS = ['bg', 'panel', 'acc', 'ink'];
/* variabili che il tema può sostituire: tutte le altre tinte dei fogli di stile ne derivano (color-mix) */
const VARS = ['--bg', '--panel', '--panel2', '--line', '--ink', '--mute', '--acc', '--gold2', '--gold3', '--crim', '--bad', '--ok', '--vig', '--shade', '--light'];

/* ---------- colori ---------- */
const HEX_RE = /^#[0-9a-f]{6}$/i;
const cleanHex = (value, fallback) => (typeof value === 'string' && HEX_RE.test(value.trim()) ? value.trim().toLowerCase() : fallback);
const toRgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const toHex = rgb => '#' + rgb.map(v => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
/* mescola due colori: weight è la quota del primo (0–1) */
const mix = (first, second, weight) => {
  const a = toRgb(first),
    b = toRgb(second);
  return toHex(a.map((v, i) => v * weight + b[i] * (1 - weight)));
};
const alpha = (hex, value) => hex + Math.round(value * 255).toString(16).padStart(2, '0');
const luminance = hex =>
  toRgb(hex)
    .map(v => v / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (first, second) => {
  const a = luminance(first) + 0.05,
    b = luminance(second) + 0.05;
  return Math.max(a, b) / Math.min(a, b);
};
const isLight = colors => luminance(colors.bg) > 0.4;

/* le varianti coerenti (bordi, testo attenuato, ori, trasparenze) dai quattro colori di base */
function derive(colors) {
  const light = isLight(colors);
  return {
    '--bg': colors.bg,
    '--panel': colors.panel,
    '--panel2': mix(colors.panel, colors.bg, 0.45),
    '--line': mix(mix(colors.panel, colors.ink, 0.88), colors.acc, 0.9),
    '--ink': colors.ink,
    '--mute': mix(colors.ink, colors.bg, light ? 0.68 : 0.6),
    '--acc': colors.acc,
    '--gold2': light ? mix(colors.acc, colors.ink, 0.72) : mix(colors.acc, '#ffffff', 0.62),
    '--gold3': light ? mix(colors.acc, colors.bg, 0.7) : mix(colors.acc, '#000000', 0.7),
    '--crim': light ? '#9b3a2e' : '#8c342b',
    '--bad': light ? '#a8402f' : '#c9604f',
    '--ok': light ? '#2f7a5c' : '#5fa38a',
    '--vig': light ? alpha(mix(colors.ink, colors.acc, 0.5), 0.22) : '#000000aa',
    /* gli estremi dei color-mix dei fogli di stile: in un tema chiaro «più scuro» vuol dire «più chiaro» e viceversa */
    '--shade': light ? mix(colors.bg, '#ffffff', 0.55) : '#000000',
    '--light': light ? colors.ink : '#ffffff'
  };
}

/* ---------- stato ---------- */
const presetOf = id => THEMES.find(theme => theme.id === id);
const cleanColors = (raw, fallback) => {
  const colors = {};
  COLOR_KEYS.forEach(key => (colors[key] = cleanHex(raw && raw[key], fallback[key])));
  return colors;
};
function cleanState(raw) {
  const state = { preset: 'taverna', custom: { ...BASE }, tex: 'grana' };
  if (!raw || typeof raw !== 'object') return state;
  if (presetOf(raw.preset)) state.preset = raw.preset;
  state.custom = cleanColors(raw.custom, BASE);
  if (TEXTURES.some(tex => tex[0] === raw.tex)) state.tex = raw.tex;
  return state;
}
let state = cleanState(null);
try {
  state = cleanState(JSON.parse(localStorage.getItem(STORAGE_KEY)));
} catch (err) {}
const save = () => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {}
};
const colorsOf = () => (state.preset === 'custom' ? state.custom : presetOf(state.preset).colors);

/* ---------- applicazione (anche prima che il <body> esista) ---------- */
function apply() {
  const root = document.documentElement,
    colors = colorsOf(),
    light = isLight(colors);
  VARS.forEach(name => root.style.removeProperty(name));
  if (state.preset !== 'taverna') {
    const vars = derive(colors);
    Object.keys(vars).forEach(name => root.style.setProperty(name, vars[name]));
  }
  root.dataset.theme = state.preset;
  root.dataset.tex = state.tex;
  root.style.colorScheme = light ? 'light' : '';
  const meta = document.querySelector('meta[name="theme-color"]'),
    scheme = document.querySelector('meta[name="color-scheme"]');
  if (meta) meta.setAttribute('content', colors.bg);
  if (scheme) scheme.setAttribute('content', light ? 'light' : 'dark');
  sync();
  Events.emit('themeChange', { preset: state.preset, tex: state.tex, colors: { ...colors } });
}

/* ---------- comandi ---------- */
function setPreset(id) {
  if (!presetOf(id)) return;
  state.preset = id;
  save();
  apply();
}
/* un colore cambiato a mano parte dai colori del tema in uso e passa al tema Personalizzato */
function setColor(key, value) {
  if (!COLOR_KEYS.includes(key)) return;
  const hex = cleanHex(value, null);
  if (!hex) return;
  if (state.preset !== 'custom') state.custom = { ...colorsOf() };
  state.custom[key] = hex;
  state.preset = 'custom';
  save();
  apply();
}
function setTexture(id) {
  if (!TEXTURES.some(tex => tex[0] === id)) return;
  state.tex = id;
  save();
  apply();
}
function reset() {
  state = cleanState(null);
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch (err) {}
  apply();
}

/* ---------- pannello «Aspetto & Colori» (Menu ≡ → Impostazioni & Esporta) ---------- */
function sync() {
  const panel = document.getElementById('thp');
  if (!panel) return;
  const colors = colorsOf();
  panel.querySelectorAll('[data-theme-preset]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.themePreset === state.preset));
  });
  panel.querySelectorAll('[data-theme-color]').forEach(input => {
    const key = input.dataset.themeColor;
    if (input.value.toLowerCase() !== colors[key]) input.value = colors[key];
    const code = input.closest('.thc') && input.closest('.thc').querySelector('code');
    if (code) code.textContent = colors[key];
  });
  panel.querySelectorAll('[data-theme-tex]').forEach(select => {
    if (select.value !== state.tex) select.value = state.tex;
  });
  const swatch = panel.querySelector('[data-theme-preset="custom"] .ths');
  if (swatch)
    swatch.style.background = `linear-gradient(135deg, ${state.custom.bg} 0 40%, ${state.custom.panel} 40% 70%, ${state.custom.acc} 70%)`;
  const note = document.getElementById('thnote');
  if (note) {
    const ratio = contrast(colors.ink, colors.bg);
    note.textContent =
      ratio < 4.5
        ? `Contrasto basso tra testo e sfondo (${ratio.toFixed(1)}:1): la cronaca potrebbe leggersi male.`
        : `Contrasto testo/sfondo ${ratio.toFixed(1)}:1.`;
    note.classList.toggle('bad', ratio < 4.5);
  }
}
document.addEventListener('click', event => {
  const button = event.target.closest && event.target.closest('[data-theme-preset]');
  if (button) setPreset(button.dataset.themePreset);
  else if (event.target.closest && event.target.closest('#threset')) reset();
});
document.addEventListener('input', event => {
  const key = event.target.dataset && event.target.dataset.themeColor;
  if (key) setColor(key, event.target.value);
});
document.addEventListener('change', event => {
  if (event.target.dataset && event.target.dataset.themeTex !== undefined) setTexture(event.target.value);
});
/* un'altra scheda dello stesso browser ha cambiato il tema */
addEventListener('storage', event => {
  if (event.key !== STORAGE_KEY) return;
  try {
    state = cleanState(JSON.parse(event.newValue));
  } catch (err) {
    state = cleanState(null);
  }
  apply();
});
apply();
document.addEventListener('DOMContentLoaded', sync);

/* ----- esportazione nel namespace ----- */
Object.assign(UI, {
  Theme: {
  THEMES,
  TEXTURES,
  setPreset,
  setColor,
  setTexture,
  reset,
  derive,
  contrast,
  get state() {
    return { preset: state.preset, tex: state.tex, colors: { ...colorsOf() }, custom: { ...state.custom } };
  }
  }
});
})(window.Cronache);

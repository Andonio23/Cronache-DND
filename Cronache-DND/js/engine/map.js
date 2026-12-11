/* =====================================================================================
   CRONACHE — js/engine/map.js
   Mappa tattica a griglia (stile VTT leggero)
   Stato della mappa salvato nella campagna (Core.game.map): dimensioni in quadretti da 1,5 m,
   tema dell'ambientazione, elementi scenici/ostacoli, pedine con posizione (x, y), fazione,
   taglia e velocità. Regole D&D 5e sulla griglia: distanze (diagonale da 1,5 m o variante
   1,5/3 m della Guida del DM), movimento con terreno difficile e ostacoli, aree degli
   incantesimi (linea, sfera, cono). Applica i tag del Narratore ([MAPPA], [ELEMENTO],
   [PEDINA], [MUOVI], [RIMUOVI_PEDINA]), sincronizza le pedine con lo scontro e prepara il
   riassunto delle posizioni che viene inviato all'IA.
   Nessun accesso al DOM: il disegno è in js/ui/render-map.js.
   Dipendenze di caricamento: dopo js/core/utils.js, js/core/state.js e js/engine/combat.js.
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, Engine, UI } = C;
const { clampInt, clampNum, clampStr, isNumeric, isValidId, newId, normText } = Core;

/* ================= costanti ================= */
const MAP_CELL_M = 1.5;
const MAP_MIN = 4,
  MAP_MAX = 40,
  MAP_EL_MAX = 200,
  MAP_TK_MAX = 40;
const MAP_THEMES = {
  dungeon: 'Dungeon',
  taverna: 'Taverna',
  bosco: 'Bosco',
  strada: 'Strada',
  tempio: 'Tempio',
  grotta: 'Grotta'
};
/* parole che il Narratore (o il luogo registrato nel quaderno) può usare al posto del tema esatto */
const MAP_THEME_ALIASES = [
  [/ (dungeon|cript\w*|sotterrane\w*|prigion\w*|segret\w*|catacomb\w*|fortezz\w*|castell\w*|torr\w*|labirint\w*|rovin\w*|cella|celle) /, 'dungeon'],
  [/ (tavern\w*|locand\w*|osteri\w*|bettol\w*|sala|casa|magazzin\w*|emporio|bottega|nave|stiva|palazz\w*|villa) /, 'taverna'],
  [/ (bosc\w*|forest\w*|radur\w*|giungl\w*|selv\w*|palud\w*|giardin\w*|frutteto) /, 'bosco'],
  [/ (strad\w*|sentier\w*|via|villagg\w*|citta|piazz\w*|pont\w*|vicol\w*|accampament\w*|pianur\w*|collin\w*|desert\w*|porto|molo|mercato|campagn\w*) /, 'strada'],
  [/ (tempi\w*|santuar\w*|cattedral\w*|chies\w*|cappell\w*|monaster\w*|abbazi\w*|sacrari\w*) /, 'tempio'],
  [/ (grott\w*|cavern\w*|minier\w*|antro|cunicol\w*|tana|abiss\w*|voragin\w*) /, 'grotta']
];
const MAP_ELEMENTS = {
  muro: { nome: 'Muro', blocca: true, difficile: false, pericolo: false, nota: 'blocca passaggio e visuale' },
  porta: { nome: 'Porta', blocca: false, difficile: false, pericolo: false, nota: 'passaggio' },
  copertura: { nome: 'Copertura', blocca: false, difficile: true, pericolo: false, nota: 'mezza copertura, terreno difficile' },
  acqua: { nome: 'Acqua', blocca: false, difficile: true, pericolo: false, nota: 'terreno difficile' },
  fuoco: { nome: 'Fuoco', blocca: false, difficile: false, pericolo: true, nota: 'pericolo' },
  altare: { nome: 'Altare', blocca: true, difficile: false, pericolo: false, nota: 'ostacolo, copertura' }
};
const MAP_ELEMENT_ALIASES = [
  [/^(muro|mura|muri|parete|pareti|wall|roccia|rocce|colonn|pilastr|mass[oi]|alber|tronc|rup)/, 'muro'],
  [/^(port|cancell|grat|door|varco|botola|arco)/, 'porta'],
  [/^(copert|cass|baril|botti|bott|muretto|tavol|carro|cespugl|siep|cover|bancon|panc|macer|sacch)/, 'copertura'],
  [/^(acqu|fium|pozz|lag|stagn|torrent|water|palud|fango|ruscell)/, 'acqua'],
  [/^(fuoc|fiamm|brac|fal|fire|lava|camin|torc|rog)/, 'fuoco'],
  [/^(altar|piedistall|statu|sarcofag|tron|fonte|leggio)/, 'altare']
];
const MAP_FACTIONS = { pg: 'Personaggio', alleato: 'Alleato', nemico: 'Nemico' };
/* condizioni che azzerano la velocità (PHB, appendice A) */
const MAP_STOP_CONDITIONS = ['Afferrato', 'Trattenuto', 'Paralizzato', 'Pietrificato', 'Privo di sensi', 'Stordito'];
const MAP_SIZES = { minuscola: 1, piccola: 1, media: 1, grande: 2, enorme: 3, mastodontica: 4, colossale: 4 };
/* chiavi accettate nei tag (con sinonimi italiani e inglesi) */
const MAP_KEYS = {
  tema: 'tema', theme: 'tema', ambiente: 'tema', ambientazione: 'tema',
  w: 'w', larghezza: 'w', width: 'w', colonne: 'w',
  h: 'h', altezza: 'h', height: 'h', righe: 'h',
  x: 'x', col: 'x', colonna: 'x',
  y: 'y', riga: 'y', row: 'y',
  tipo: 'tipo', type: 'tipo', elemento: 'tipo',
  label: 'label', etichetta: 'label', descrizione: 'label', titolo: 'nome',
  nome: 'nome', name: 'nome',
  id: 'id',
  fazione: 'fz', faction: 'fz', lato: 'fz', schieramento: 'fz',
  vel: 'vel', velocita: 'vel', speed: 'vel', movimento: 'vel',
  pf: 'pf', hp: 'pf', pfmax: 'pfmax', hpmax: 'pfmax',
  dim: 'dim', taglia: 'dim', size: 'dim'
};

/* ================= utilità ================= */
const slugId = value =>
  normText(value)
    .replace(/ /g, '-')
    .slice(0, 24)
    .replace(/-+$/, '');
/* quadretti → metri in formato italiano (1 → "1,5 m") */
const mapMeters = squares => String(Math.round(squares * MAP_CELL_M * 10) / 10).replace('.', ',') + ' m';
function mapTheme(value) {
  const normalized = normText(value);
  if (Object.hasOwn(MAP_THEMES, normalized)) return normalized;
  const padded = ' ' + normalized + ' ';
  for (const [pattern, theme] of MAP_THEME_ALIASES) if (pattern.test(padded)) return theme;
  return 'dungeon';
}
function mapElementType(value) {
  const normalized = normText(value);
  if (Object.hasOwn(MAP_ELEMENTS, normalized)) return normalized;
  for (const [pattern, type] of MAP_ELEMENT_ALIASES) if (pattern.test(normalized)) return type;
  return null;
}
/* indice del personaggio giocante con questo nome (nome completo o solo il primo nome), -1 se nessuno */
function mapPgIndex(name) {
  const normalized = normText(name);
  if (!normalized) return -1;
  for (let i = 0; i < Core.game.pl.length; i++) {
    const full = normText(Core.pgName(i)),
      first = full.split(' ')[0];
    if (normalized === full || (first.length >= 3 && normalized === first)) return i;
  }
  return -1;
}
function mapFaction(value, name) {
  const normalized = normText(value);
  if (Object.hasOwn(MAP_FACTIONS, normalized)) return normalized;
  if (/^(pg|giocator|personagg|eroe|eroi|player|party|gruppo)/.test(normalized)) return 'pg';
  if (/^(allea|amic|compagn|ally|friend|neutral|png amic)/.test(normalized)) return 'alleato';
  if (/^(nemic|ostil|foe|enemy|mostr|avversar)/.test(normalized)) return 'nemico';
  if (mapPgIndex(name) >= 0) return 'pg';
  const npc = Core.game.world.npcs.find(item => item.name && normText(item.name) === normText(name));
  return npc && npc.attitude === 'amichevole' ? 'alleato' : 'nemico';
}
/* velocità scritta in metri o in piedi ("9 m", "30 ft", "30 piedi") → metri */
function mapParseSpeed(text) {
  const match = /(\d+(?:[.,]\d+)?)\s*(m\b|metri|ft|piedi|feet|')?/i.exec(String(text || ''));
  if (!match) return null;
  let value = parseFloat(match[1].replace(',', '.'));
  if (match[2] && /ft|piedi|feet|'/i.test(match[2])) value = Math.round((value / 5) * 2) * 0.75;
  return clampNum(value, 9, 0, 60);
}
/* attributi del tag: chiave="valore", chiave=valore, chiave:'valore'; se non ce ne sono, valori posizionali */
function mapParseAttrs(raw) {
  const attrs = {},
    text = String(raw || '')
      .replace(/[“”«»„]/g, '"')
      .replace(/[‘’]/g, "'");
  const keyRe = /([A-Za-zÀ-ÿ_]+)\s*[=:]\s*(?:"([^"]*)"|'([^']*)'|([^\s,;|"']+))/g;
  let match,
    found = false;
  const rest = text.replace(keyRe, (all, key, a, b, c) => {
    const name = MAP_KEYS[normText(key).replace(/ /g, '')];
    if (!name) return all;
    found = true;
    attrs[name] = String(a ?? b ?? c ?? '').trim();
    return ' ';
  });
  const nums = [],
    words = [];
  if (!found)
    for (const part of rest.split(/[,;|]/)) {
      const item = part.trim();
      if (!item) continue;
      if ((match = /^-?\d+(?:[.,]\d+)?$/.exec(item))) nums.push(+item.replace(',', '.'));
      else if ((match = /^\(?\s*(-?\d+)\s*[ ,x×]\s*(-?\d+)\s*\)?$/.exec(item))) nums.push(+match[1], +match[2]);
      else words.push(item);
    }
  return { attrs, nums, words };
}
const numOr = (value, fallback) => (isNumeric(value) ? +value : fallback);

/* ================= modello e pulizia ================= */
const cleanFog = (fog, w, h) => (typeof fog === 'string' && fog.length === w * h && /^[01]+$/.test(fog) && fog.includes('1') ? fog : '');
function cleanMap(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const w = clampInt(raw.w, 12, MAP_MIN, MAP_MAX),
    h = clampInt(raw.h, 10, MAP_MIN, MAP_MAX);
  const map = {
    id: isValidId(raw.id) ? raw.id : newId(),
    tema: Object.hasOwn(MAP_THEMES, raw.tema) ? raw.tema : 'dungeon',
    nome: clampStr(raw.nome, 60),
    w,
    h,
    dg: raw.dg === 1 ? 1 : 0,
    rev: clampInt(raw.rev, 0, 0, 1e9),
    el: [],
    tk: [],
    fog: cleanFog(raw.fog, w, h)
  };
  (Array.isArray(raw.el) ? raw.el : []).slice(0, MAP_EL_MAX).forEach(item => {
    if (!item || typeof item !== 'object' || !Object.hasOwn(MAP_ELEMENTS, item.tipo)) return;
    const x = clampInt(item.x, 0, 0, w - 1),
      y = clampInt(item.y, 0, 0, h - 1);
    map.el.push({
      tipo: item.tipo,
      x,
      y,
      w: clampInt(item.w, 1, 1, w - x),
      h: clampInt(item.h, 1, 1, h - y),
      label: clampStr(item.label, 40)
    });
  });
  const seen = new Set();
  (Array.isArray(raw.tk) ? raw.tk : []).slice(0, MAP_TK_MAX).forEach(item => {
    if (!item || typeof item !== 'object') return;
    const nome = clampStr(item.nome, 40).trim();
    let id = slugId(typeof item.id === 'string' ? item.id : '') || slugId(nome);
    if (!nome || !id) return;
    for (let n = 2; seen.has(id); n++) id = id.slice(0, 20) + '-' + n;
    seen.add(id);
    const dim = clampInt(item.dim, 1, 1, 4);
    map.tk.push({
      id,
      nome,
      fz: Object.hasOwn(MAP_FACTIONS, item.fz) ? item.fz : 'nemico',
      x: clampInt(item.x, 0, 0, w - dim),
      y: clampInt(item.y, 0, 0, h - dim),
      dim,
      vel: isNumeric(item.vel) ? clampNum(item.vel, 9, 0, 60) : null,
      pf: isNumeric(item.pf) ? clampInt(item.pf, 0, 0, 9999) : null,
      pfmax: isNumeric(item.pfmax) ? clampInt(item.pfmax, 1, 1, 9999) : null
    });
  });
  return map;
}
const mapActive = () => Core.game.map || null;
function mapTouch(map) {
  if (map) map.rev = (map.rev || 0) + 1;
}

/* ================= griglia: terreno, occupazione, distanze ================= */
const inBounds = (map, x, y) => x >= 0 && y >= 0 && x < map.w && y < map.h;

/* ===== nebbia di guerra (Fase 2): stringa di w×h caratteri, '1' = quadretto coperto; '' = nessuna nebbia ===== */
function mapFogHidden(map, x, y) {
  return !!(map && map.fog) && inBounds(map, x, y) && map.fog[y * map.w + x] === '1';
}
/* una pedina è nascosta se tutti i suoi quadretti sono coperti */
function mapTokenHidden(map, tok) {
  if (!map || !map.fog) return false;
  for (let y = tok.y; y < tok.y + tok.dim; y++) for (let x = tok.x; x < tok.x + tok.dim; x++) if (!mapFogHidden(map, x, y)) return false;
  return true;
}
/* pennello del Master: copre (hide) o rivela un quadrato di lato size centrato sul quadretto */
function mapFogPaint(map, cx, cy, hide, size) {
  if (!map || !inBounds(map, cx, cy)) return false;
  const r = Math.floor((clampInt(size, 1, 1, 9) - 1) / 2),
    cells = (map.fog || '0'.repeat(map.w * map.h)).split(''),
    value = hide ? '1' : '0';
  let changed = false;
  for (let y = cy - r; y <= cy + r; y++)
    for (let x = cx - r; x <= cx + r; x++) {
      if (!inBounds(map, x, y) || cells[y * map.w + x] === value) continue;
      cells[y * map.w + x] = value;
      changed = true;
    }
  if (!changed) return false;
  map.fog = cleanFog(cells.join(''), map.w, map.h);
  mapTouch(map);
  return true;
}
function mapFogAll(map, hide) {
  if (!map) return false;
  const next = hide ? '1'.repeat(map.w * map.h) : '';
  if (map.fog === next) return false;
  map.fog = next;
  mapTouch(map);
  return true;
}
const mapFogCount = map => (map && map.fog ? map.fog.split('1').length - 1 : 0);
/* per ogni quadretto: 1 = bloccato, 2 = terreno difficile, 4 = pericolo. Una porta apre il muro su cui si trova */
function mapTerrain(map) {
  const grid = new Uint8Array(map.w * map.h),
    doors = [];
  for (const item of map.el) {
    const info = MAP_ELEMENTS[item.tipo];
    if (!info) continue;
    if (item.tipo === 'porta') {
      doors.push(item);
      continue;
    }
    const flag = (info.blocca ? 1 : 0) | (info.difficile ? 2 : 0) | (info.pericolo ? 4 : 0);
    for (let y = item.y; y < item.y + item.h; y++)
      for (let x = item.x; x < item.x + item.w; x++) if (inBounds(map, x, y)) grid[y * map.w + x] |= flag;
  }
  for (const item of doors)
    for (let y = item.y; y < item.y + item.h; y++)
      for (let x = item.x; x < item.x + item.w; x++) if (inBounds(map, x, y)) grid[y * map.w + x] &= ~1;
  return grid;
}
/* quadretto → pedina che lo occupa (esclusa la pedina indicata) */
function mapOccupancy(map, exceptId) {
  const occ = new Array(map.w * map.h).fill(null);
  for (const tok of map.tk) {
    if (tok.id === exceptId) continue;
    for (let y = tok.y; y < tok.y + tok.dim; y++)
      for (let x = tok.x; x < tok.x + tok.dim; x++) if (inBounds(map, x, y)) occ[y * map.w + x] = tok;
  }
  return occ;
}
const isHostile = (a, b) => (a.fz === 'nemico') !== (b.fz === 'nemico');
/* la pedina può fermarsi in (x, y)? (dentro la mappa, niente ostacoli, nessun'altra pedina) */
function mapCanStand(map, tok, x, y, terrain, occ) {
  terrain = terrain || mapTerrain(map);
  occ = occ || mapOccupancy(map, tok.id);
  const dim = tok.dim || 1;
  for (let yy = y; yy < y + dim; yy++)
    for (let xx = x; xx < x + dim; xx++) {
      if (!inBounds(map, xx, yy)) return false;
      const i = yy * map.w + xx;
      if (terrain[i] & 1 || occ[i]) return false;
    }
  return true;
}
/* quadretto libero più vicino a (x, y) per la pedina */
function mapFreeCellNear(map, tok, x, y) {
  const terrain = mapTerrain(map),
    occ = mapOccupancy(map, tok.id),
    dim = tok.dim || 1;
  x = clampInt(x, 0, 0, map.w - dim);
  y = clampInt(y, 0, 0, map.h - dim);
  const maxR = Math.max(map.w, map.h);
  for (let r = 0; r <= maxR; r++) {
    let best = null,
      bestD = Infinity;
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const cx = x + dx,
          cy = y + dy;
        if (!mapCanStand(map, tok, cx, cy, terrain, occ)) continue;
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          bestD = d;
          best = { x: cx, y: cy };
        }
      }
    if (best) return best;
  }
  return null;
}
/* quadretti tra due punti della griglia secondo la regola scelta: diagonale = 1 quadretto (PHB) oppure 1-2-1 (variante DMG) */
function mapSquares(dx, dy, dg) {
  dx = Math.abs(dx);
  dy = Math.abs(dy);
  if (!dg) return Math.max(dx, dy);
  const diag = Math.min(dx, dy);
  return Math.max(dx, dy) + Math.floor(diag / 2); /* (rettilinei) + (diagonali) + (una diagonale su due costa doppio) */
}
/* distanza in quadretti tra due pedine (anche di taglia grande): 1 = adiacenti, portata di mischia */
function mapDistance(a, b, dg) {
  const gap = (p, pd, q, qd) => Math.max(0, q - (p + pd - 1), p - (q + qd - 1));
  return mapSquares(gap(a.x, a.dim || 1, b.x, b.dim || 1), gap(a.y, a.dim || 1, b.y, b.dim || 1), dg);
}
function mapTokenPg(tok) {
  return tok && tok.fz === 'pg' ? mapPgIndex(tok.nome) : -1;
}
/* velocità in metri: per i personaggi dalla scheda (con condizioni ed esaurimento), per gli altri dal tag */
function mapTokenSpeed(tok) {
  const pgIdx = mapTokenPg(tok);
  if (pgIdx >= 0) {
    const character = Core.game.pl[pgIdx];
    let speed = mapParseSpeed(character.velocita);
    if (speed == null) speed = 9;
    if (character.pf === 0 || character.cond.some(condition => MAP_STOP_CONDITIONS.includes(condition)) || character.esaur >= 5)
      return 0;
    if (character.esaur >= 2) speed = Math.floor(speed / 2 / MAP_CELL_M) * MAP_CELL_M;
    return speed;
  }
  return tok.vel != null ? tok.vel : 9;
}
/* punti ferita mostrati sulla pedina: esatti per i personaggi, stimati per i nemici dalle note del quaderno */
function mapTokenHp(tok) {
  const pgIdx = mapTokenPg(tok);
  if (pgIdx >= 0) {
    const character = Core.game.pl[pgIdx];
    return {
      r: character.pfmax ? character.pf / character.pfmax : 0,
      known: true,
      down: character.pf === 0,
      dead: character.mF >= 3,
      t: `PF ${character.pf}/${character.pfmax}${character.pft ? ' +' + character.pft : ''}`
    };
  }
  if (tok.pf != null && tok.pfmax)
    return { r: Math.min(1, tok.pf / tok.pfmax), known: true, down: tok.pf === 0, dead: false, t: `PF ${tok.pf}/${tok.pfmax}` };
  const foe = Core.game.world.foes.find(item => item.name && Engine.isSameFoe(normText(item.name), normText(tok.nome))),
    note = foe ? normText(foe.hpNote + ' ' + foe.status) : '';
  let r = null;
  if (/quasi mort|morent|agonizz|fin di vita|stremat/.test(note)) r = 0.12;
  else if (/grav|malridott|malconc|sanguin|a pezzi/.test(note)) r = 0.3;
  else if (/meta/.test(note)) r = 0.5;
  else if (/lieve|graff|contus|ammacc/.test(note)) r = 0.85;
  else if (/ferit|colpit/.test(note)) r = 0.65;
  else if (/illes|intatt|indenn|fresc/.test(note)) r = 1;
  return { r: r == null ? 1 : r, known: false, est: r != null, down: false, dead: false, t: foe && foe.hpNote ? foe.hpNote : '' };
}
/* movimento: costo minimo in quadretti per raggiungere ogni casella (Dijkstra a secchi, costi interi).
   Ostacoli invalicabili, terreno difficile a costo doppio, le creature ostili non si attraversano,
   niente scorciatoie in diagonale tra due muri. Con la variante DMG la parità delle diagonali fa parte dello stato. */
function mapReach(map, tok, maxSquares) {
  const W = map.w,
    H = map.h,
    terrain = mapTerrain(map),
    occ = mapOccupancy(map, tok.id),
    dim = tok.dim || 1,
    states = map.dg ? 2 : 1,
    INF = 1e9;
  const best = new Int32Array(W * H * states).fill(INF),
    cost = new Int32Array(W * H).fill(INF);
  const passable = (x, y) => {
    for (let yy = y; yy < y + dim; yy++)
      for (let xx = x; xx < x + dim; xx++) {
        if (!inBounds(map, xx, yy)) return false;
        const i = yy * W + xx;
        if (terrain[i] & 1) return false;
        if (occ[i] && isHostile(tok, occ[i])) return false;
      }
    return true;
  };
  const difficult = (x, y) => {
    for (let yy = y; yy < y + dim; yy++) for (let xx = x; xx < x + dim; xx++) if (terrain[yy * W + xx] & 2) return true;
    return false;
  };
  const wall = (x, y) => !inBounds(map, x, y) || !!(terrain[y * W + x] & 1);
  const buckets = [[[tok.x, tok.y, 0]]];
  best[(tok.y * W + tok.x) * states] = 0;
  for (let c = 0; c < buckets.length; c++) {
    const bucket = buckets[c];
    if (!bucket) continue;
    for (const [x, y, parity] of bucket) {
      if (best[(y * W + x) * states + parity] !== c) continue;
      if (c < cost[y * W + x]) cost[y * W + x] = c;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = x + dx,
            ny = y + dy;
          if (!passable(nx, ny)) continue;
          const diag = dx && dy;
          if (diag && dim === 1 && wall(x + dx, y) && wall(x, y + dy)) continue;
          const base = diag && map.dg ? (parity ? 2 : 1) : 1,
            np = diag && map.dg ? parity ^ 1 : parity,
            next = c + base * (difficult(nx, ny) ? 2 : 1);
          if (next > maxSquares) continue;
          const key = (ny * W + nx) * states + np;
          if (next >= best[key]) continue;
          best[key] = next;
          (buckets[next] || (buckets[next] = [])).push([nx, ny, np]);
        }
    }
  }
  return cost;
}
/* aree degli incantesimi sulla griglia (coordinate in quadretti, numeri decimali). Origine di sfera e cono
   su un incrocio della griglia; un quadretto è colpito se il suo centro è nell'area (metodo della Guida del DM) */
function mapArea(map, kind, a, b) {
  const cells = [],
    W = map.w,
    H = map.h;
  let squares = 0,
    label = '',
    origin = null;
  if (kind === 'linea') {
    const ax = clampInt(Math.floor(a.x), 0, 0, W - 1),
      ay = clampInt(Math.floor(a.y), 0, 0, H - 1),
      bx = clampInt(Math.floor(b.x), 0, 0, W - 1),
      by = clampInt(Math.floor(b.y), 0, 0, H - 1);
    squares = mapSquares(bx - ax, by - ay, map.dg);
    origin = { x: ax + 0.5, y: ay + 0.5, tx: bx + 0.5, ty: by + 0.5 };
    const vx = bx - ax,
      vy = by - ay,
      len2 = vx * vx + vy * vy;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const px = x - ax,
          py = y - ay,
          t = len2 ? Math.max(0, Math.min(1, (px * vx + py * vy) / len2)) : 0,
          ex = px - t * vx,
          ey = py - t * vy;
        if (ex * ex + ey * ey <= 0.25 + 1e-6) cells.push(y * W + x);
      }
    label = `Linea ${mapMeters(squares)} (${squares} ${squares === 1 ? 'quadretto' : 'quadretti'})`;
  } else {
    const ox = clampInt(Math.round(a.x), 0, 0, W),
      oy = clampInt(Math.round(a.y), 0, 0, H),
      dx = b.x - ox,
      dy = b.y - oy,
      dist = Math.hypot(dx, dy);
    squares = Math.max(1, Math.round(dist));
    origin = { x: ox, y: oy };
    const ux = dist > 1e-6 ? dx / dist : 1,
      uy = dist > 1e-6 ? dy / dist : 0;
    origin.ux = ux;
    origin.uy = uy;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const cx = x + 0.5 - ox,
          cy = y + 0.5 - oy;
        if (kind === 'sfera') {
          if (cx * cx + cy * cy <= squares * squares + 1e-6) cells.push(y * W + x);
        } else {
          const along = cx * ux + cy * uy,
            across = Math.abs(cx * uy - cy * ux);
          if (along > 0 && along <= squares + 1e-6 && across <= along / 2 + 1e-6) cells.push(y * W + x);
        }
      }
    label = kind === 'sfera' ? `Sfera · raggio ${mapMeters(squares)}` : `Cono ${mapMeters(squares)}`;
  }
  const set = new Set(cells),
    hit = map.tk.filter(tok => {
      for (let y = tok.y; y < tok.y + tok.dim; y++) for (let x = tok.x; x < tok.x + tok.dim; x++) if (set.has(y * W + x)) return true;
      return false;
    });
  return { kind, cells, squares, label, origin, hit: hit.map(tok => tok.nome) };
}

/* ================= operazioni sulla mappa (usate dai tag e dai controlli manuali) ================= */
function mapFindToken(map, key) {
  if (!map) return null;
  const id = slugId(key),
    normalized = normText(key);
  if (!normalized) return null;
  let found = map.tk.find(tok => tok.id === id) || map.tk.find(tok => normText(tok.nome) === normalized);
  if (found) return found;
  const pgIdx = mapPgIndex(key);
  if (pgIdx >= 0) found = map.tk.find(tok => mapTokenPg(tok) === pgIdx);
  if (found) return found;
  const similar = map.tk.filter(tok => Engine.isSameFoe(normText(tok.nome), normalized));
  return similar.length === 1 ? similar[0] : null;
}
function uniqueTokenId(map, base) {
  let id = slugId(base) || 'pedina';
  for (let n = 2; map.tk.some(tok => tok.id === id); n++) id = slugId(base).slice(0, 20) + '-' + n;
  return id;
}
/* punto di partenza per piazzare una pedina senza coordinate: vicino ai compagni, altrimenti sul lato giusto */
function autoAnchor(map, fz) {
  const side = tok => (tok.fz === 'nemico') === (fz === 'nemico'),
    mates = map.tk.filter(side),
    others = map.tk.filter(tok => !side(tok));
  if (mates.length)
    return {
      x: Math.round(mates.reduce((sum, tok) => sum + tok.x, 0) / mates.length),
      y: Math.round(mates.reduce((sum, tok) => sum + tok.y, 0) / mates.length)
    };
  const mid = Math.floor(map.h / 2);
  if (others.length) {
    const ox = others.reduce((sum, tok) => sum + tok.x, 0) / others.length;
    return { x: ox < map.w / 2 ? map.w - 2 : 1, y: mid };
  }
  return { x: fz === 'nemico' ? map.w - 2 : 1, y: mid };
}
function mapPlaceToken(map, data, x, y) {
  if (map.tk.length >= MAP_TK_MAX) return null;
  const tok = {
    id: uniqueTokenId(map, data.id || data.nome),
    nome: clampStr(data.nome, 40).trim() || 'Pedina',
    fz: Object.hasOwn(MAP_FACTIONS, data.fz) ? data.fz : 'nemico',
    x: 0,
    y: 0,
    dim: clampInt(data.dim, 1, 1, 4),
    vel: data.vel != null ? clampNum(data.vel, 9, 0, 60) : null,
    pf: data.pf != null ? clampInt(data.pf, 0, 0, 9999) : null,
    pfmax: data.pfmax != null ? clampInt(data.pfmax, 1, 1, 9999) : null
  };
  const anchor = x == null || y == null ? autoAnchor(map, tok.fz) : { x, y },
    spot = mapFreeCellNear(map, tok, anchor.x, anchor.y);
  if (!spot) return null;
  tok.x = spot.x;
  tok.y = spot.y;
  map.tk.push(tok);
  return tok;
}
/* sposta una pedina: true se il quadretto è valido (dentro, libero, senza ostacoli) */
function mapMoveTo(map, id, x, y) {
  const tok = map && map.tk.find(item => item.id === id);
  if (!tok || !mapCanStand(map, tok, x, y)) return false;
  if (tok.x === x && tok.y === y) return false;
  tok.x = x;
  tok.y = y;
  mapTouch(map);
  return true;
}
function mapRemoveToken(map, id) {
  const i = map ? map.tk.findIndex(tok => tok.id === id) : -1;
  if (i < 0) return false;
  map.tk.splice(i, 1);
  mapTouch(map);
  return true;
}
/* nuova mappa vuota (dai controlli manuali) */
function mapCreate(opts) {
  const map = cleanMap({
    tema: mapTheme(opts && opts.tema),
    w: opts && opts.w,
    h: opts && opts.h,
    nome: opts && opts.nome,
    dg: Core.game.map ? Core.game.map.dg : 0
  });
  Core.game.map = map;
  return map;
}
/* cambia tema, dimensioni o regola delle diagonali tenendo elementi e pedine che ci stanno */
function mapResize(map, w, h, tema, dg) {
  w = clampInt(w, map.w, MAP_MIN, MAP_MAX);
  h = clampInt(h, map.h, MAP_MIN, MAP_MAX);
  const next = cleanMap({ ...map, w, h, tema: mapTheme(tema), dg, el: map.el.filter(item => item.x < w && item.y < h), tk: [] });
  next.id = map.id;
  next.rev = map.rev + 1;
  if (map.fog) {
    /* la nebbia resta dov'era; i quadretti nuovi nascono coperti */
    let fog = '';
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) fog += x < map.w && y < map.h ? map.fog[y * map.w + x] : '1';
    next.fog = cleanFog(fog, w, h);
  }
  for (const tok of map.tk) {
    const placed = mapPlaceToken(next, tok, tok.x, tok.y);
    if (placed) placed.id = tok.id;
  }
  Core.game.map = next;
  return next;
}
/* pennello: aggiunge l'elemento al quadretto oppure, se c'è già un elemento di quel tipo, lo toglie */
function mapToggleElement(map, x, y, tipo, mode) {
  if (!map || !inBounds(map, x, y) || !Object.hasOwn(MAP_ELEMENTS, tipo)) return false;
  const covering = map.el.filter(item => x >= item.x && x < item.x + item.w && y >= item.y && y < item.y + item.h);
  const same = covering.find(item => item.tipo === tipo);
  if ((mode === 'add' && same) || (mode === 'del' && !covering.length)) return false;
  if (mode === 'del' || (!mode && same)) {
    for (const item of mode === 'del' ? covering : [same]) {
      map.el.splice(map.el.indexOf(item), 1);
      /* un elemento grande perde solo il quadretto toccato: si spezza in rettangoli */
      for (let yy = item.y; yy < item.y + item.h; yy++)
        for (let xx = item.x; xx < item.x + item.w; xx++)
          if ((xx !== x || yy !== y) && map.el.length < MAP_EL_MAX)
            map.el.push({ tipo: item.tipo, x: xx, y: yy, w: 1, h: 1, label: '' });
    }
    mapTouch(map);
    return true;
  }
  if (map.el.length >= MAP_EL_MAX) return false;
  map.el.push({ tipo, x, y, w: 1, h: 1, label: '' });
  relocateBlocked(map);
  mapTouch(map);
  return true;
}
/* tutti i personaggi giocanti senza pedina vengono messi sulla mappa */
function mapAddParty(map) {
  let added = 0;
  Core.game.pl.forEach((character, i) => {
    if (character.mF >= 3 || map.tk.some(tok => mapTokenPg(tok) === i)) return;
    if (mapPlaceToken(map, { nome: Core.pgName(i), fz: 'pg' })) added++;
  });
  if (added) mapTouch(map);
  return added;
}
/* pedine finite su un ostacolo (un muro aggiunto dopo) si spostano nel quadretto libero più vicino */
function relocateBlocked(map) {
  let moved = false;
  for (const tok of map.tk) {
    if (mapCanStand(map, tok, tok.x, tok.y)) continue;
    const spot = mapFreeCellNear(map, tok, tok.x, tok.y);
    if (spot) {
      tok.x = spot.x;
      tok.y = spot.y;
      moved = true;
    }
  }
  return moved;
}

/* ================= tag del Narratore ================= */
let tagMsg = { created: false, changed: false, prev: null, hadEl: false, hadTk: false };
function mapBeginTags() {
  tagMsg = { created: false, changed: false, prev: null, hadEl: false, hadTk: false };
}
function ensureMap() {
  if (!Core.game.map) {
    Core.game.map = cleanMap({ tema: mapTheme(Core.game.world.place), w: 12, h: 10 });
    tagMsg.created = true;
  }
  return Core.game.map;
}
const TAG_APPLY = {
  MAPPA({ attrs, nums, words }) {
    const prev = Core.game.map;
    tagMsg.prev = tagMsg.prev || (prev ? Core.clone(prev) : null);
    Core.game.map = cleanMap({
      tema: mapTheme(attrs.tema || words[0] || Core.game.world.place),
      w: numOr(attrs.w, nums[0]),
      h: numOr(attrs.h, nums[1]),
      nome: attrs.nome || words.slice(attrs.tema ? 0 : 1).join(', '),
      dg: prev ? prev.dg : 0
    });
    tagMsg.created = true;
    tagMsg.hadEl = false;
    tagMsg.hadTk = false;
  },
  ELEMENTO({ attrs, nums, words }) {
    const tipo = mapElementType(attrs.tipo || words[0]),
      x = numOr(attrs.x, nums[0]),
      y = numOr(attrs.y, nums[1]);
    if (!tipo || x == null || y == null) return;
    const map = ensureMap();
    tagMsg.hadEl = true;
    if (map.el.length >= MAP_EL_MAX) return;
    const ex = clampInt(x, 0, 0, map.w - 1),
      ey = clampInt(y, 0, 0, map.h - 1),
      item = {
        tipo,
        x: ex,
        y: ey,
        w: clampInt(numOr(attrs.w, nums[2]), 1, 1, map.w - ex),
        h: clampInt(numOr(attrs.h, nums[3]), 1, 1, map.h - ey),
        label: clampStr(attrs.label || (attrs.tipo ? words[0] : words[1]) || '', 40)
      };
    if (map.el.some(other => ['tipo', 'x', 'y', 'w', 'h'].every(key => other[key] === item[key]))) return;
    map.el.push(item);
    tagMsg.changed = true;
  },
  PEDINA({ attrs, nums, words }) {
    const name = clampStr(attrs.nome || attrs.label || words[0] || '', 40).trim(),
      key = attrs.id || name;
    if (!slugId(key) || /^\.+$/.test(name)) return;
    const map = ensureMap();
    tagMsg.hadTk = true;
    const x = numOr(attrs.x, nums[0]),
      y = numOr(attrs.y, nums[1]),
      pf = /^(\d{1,4})\s*\/\s*(\d{1,4})$/.exec(attrs.pf || ''),
      dimWord = normText(attrs.dim),
      dim = Object.hasOwn(MAP_SIZES, dimWord) ? MAP_SIZES[dimWord] : isNumeric(attrs.dim) ? clampInt(attrs.dim, 1, 1, 4) : null,
      vel = attrs.vel ? mapParseSpeed(attrs.vel) : null;
    let tok = mapFindToken(map, attrs.id || name) || (name && attrs.id ? mapFindToken(map, name) : null);
    const fz = attrs.fz ? mapFaction(attrs.fz, name) : tok ? tok.fz : mapFaction('', name),
      hp = pf ? +pf[1] : isNumeric(attrs.pf) ? +attrs.pf : null,
      hpMax = pf ? +pf[2] : isNumeric(attrs.pfmax) ? +attrs.pfmax : null;
    if (fz !== 'pg' && hp === 0) {
      if (tok) map.tk.splice(map.tk.indexOf(tok), 1);
      tagMsg.changed = true;
      return;
    }
    if (!tok) {
      tok = mapPlaceToken(
        map,
        { id: attrs.id || name, nome: name || attrs.id, fz, dim: dim || 1, vel, pf: fz === 'pg' ? null : hp, pfmax: fz === 'pg' ? null : hpMax },
        x,
        y
      );
      if (tok) tagMsg.changed = true;
      return;
    }
    if (name) tok.nome = name;
    const wantedId = slugId(attrs.id);
    if (wantedId && wantedId !== tok.id && !map.tk.some(other => other.id === wantedId)) tok.id = wantedId;
    tok.fz = fz;
    if (dim) tok.dim = Math.min(dim, map.w, map.h);
    if (vel != null) tok.vel = vel;
    if (fz !== 'pg' && hp != null) {
      tok.pf = hp;
      tok.pfmax = hpMax != null ? hpMax : Math.max(tok.pfmax || hp, hp);
    }
    if (x != null && y != null) {
      const spot = mapFreeCellNear(map, tok, x, y);
      if (spot) {
        tok.x = spot.x;
        tok.y = spot.y;
      }
    }
    tagMsg.changed = true;
  },
  MUOVI({ attrs, nums, words }) {
    const map = Core.game.map,
      tok = mapFindToken(map, attrs.id || attrs.nome || words[0]),
      x = numOr(attrs.x, nums[0]),
      y = numOr(attrs.y, nums[1]);
    if (!tok || x == null || y == null) return;
    const spot = mapFreeCellNear(map, tok, x, y);
    if (spot && (spot.x !== tok.x || spot.y !== tok.y)) {
      tok.x = spot.x;
      tok.y = spot.y;
      tagMsg.changed = true;
    }
  },
  RIMUOVI_PEDINA({ attrs, words }) {
    const map = Core.game.map,
      tok = mapFindToken(map, attrs.id || attrs.nome || words[0]);
    if (!tok) return;
    map.tk.splice(map.tk.indexOf(tok), 1);
    tagMsg.changed = true;
  }
};
function mapApplyTag(kind, raw) {
  if (!Object.hasOwn(TAG_APPLY, kind)) return false;
  TAG_APPLY[kind](mapParseAttrs(raw));
  return false;
}
/* mappa minima creata dal programma se lo scontro inizia e il Narratore non l'ha generata */
function fallbackMap() {
  const tema = mapTheme(Core.game.world.place),
    map = cleanMap({ tema, w: 12, h: 10, nome: clampStr(Core.game.world.place, 60) || 'Luogo dello scontro' });
  if (!['bosco', 'strada'].includes(tema))
    map.el.push(
      { tipo: 'muro', x: 0, y: 0, w: 12, h: 1, label: '' },
      { tipo: 'muro', x: 0, y: 9, w: 12, h: 1, label: '' },
      { tipo: 'muro', x: 0, y: 1, w: 1, h: 8, label: '' },
      { tipo: 'muro', x: 11, y: 1, w: 1, h: 8, label: '' }
    );
  return map;
}
const DEAD_RE = /\b(mort[oaie]?|uccis\w*|sconfitt\w*|distrutt\w*|abbattut\w*|annientat\w*|esanim\w*|cadaver\w*|0 pf)\b/,
  NOT_DEAD_RE = /quasi|morent|fin di vita|agonizz|finge/;
/* pedine dei combattenti: personaggi a ovest, nemici a est se il Narratore non le ha piazzate */
function syncCombat(map) {
  let changed = false;
  const combat = Core.game.combat;
  Core.game.pl.forEach((character, i) => {
    if (character.mF >= 3 || map.tk.some(tok => mapTokenPg(tok) === i)) return;
    if (mapPlaceToken(map, { nome: Core.pgName(i), fz: 'pg' })) changed = true;
  });
  for (const combatant of combat.order) {
    if (combatant.isPg) continue;
    const name = normText(combatant.name);
    let tok = map.tk.find(item => item.fz !== 'pg' && normText(item.nome) === name);
    if (!tok) {
      const similar = map.tk.filter(item => item.fz !== 'pg' && Engine.isSameFoe(normText(item.nome), name));
      /* "Goblin" sulla mappa e "Goblin 1" nell'ordine: è la stessa creatura solo se non c'è ambiguità */
      if (similar.length === 1 && !combat.order.some(other => other !== combatant && !other.isPg && Engine.isSameFoe(normText(other.name), normText(similar[0].nome))))
        tok = similar[0];
    }
    if (tok) continue;
    if (mapPlaceToken(map, { nome: combatant.name, fz: mapFaction('', combatant.name) })) changed = true;
  }
  return changed;
}
/* nemici che il quaderno dà per morti o sconfitti escono dalla mappa */
function pruneDefeated(map) {
  let changed = false;
  for (const foe of Core.game.world.foes) {
    const note = normText(foe.hpNote + ' ' + foe.status);
    if (!foe.name || !DEAD_RE.test(note) || NOT_DEAD_RE.test(note)) continue;
    const i = map.tk.findIndex(tok => tok.fz !== 'pg' && normText(tok.nome) === normText(foe.name));
    if (i >= 0) {
      map.tk.splice(i, 1);
      changed = true;
    }
  }
  return changed;
}
/* fine elaborazione dei tag di un messaggio del Narratore */
function mapAfterTags(hadInitiative) {
  const game = Core.game;
  /* stessa mappa ripetuta (stesso tema e dimensioni) senza elementi o pedine nuove: si tiene quella che c'era */
  if (tagMsg.prev && game.map) {
    const prev = tagMsg.prev,
      same = prev.tema === game.map.tema && prev.w === game.map.w && prev.h === game.map.h;
    if (same && !tagMsg.hadEl) game.map.el = prev.el;
    if (same && !tagMsg.hadTk)
      prev.tk.forEach(tok => {
        if (!mapFindToken(game.map, tok.id)) {
          const placed = mapPlaceToken(game.map, tok, tok.x, tok.y);
          if (placed) placed.id = tok.id;
        }
      });
    if (same && !tagMsg.hadEl && !tagMsg.hadTk) {
      game.map.id = prev.id;
      tagMsg.created = false;
    }
  }
  let fallback = false;
  if (!game.map && hadInitiative) {
    game.map = fallbackMap();
    tagMsg.created = fallback = true;
  }
  const map = game.map;
  if (!map) return;
  let changed = tagMsg.changed || tagMsg.created;
  if (tagMsg.created && !map.tk.some(tok => tok.fz === 'pg') && mapAddParty(map)) changed = true;
  if ((game.combat.active || hadInitiative) && syncCombat(map)) changed = true;
  if (pruneDefeated(map)) changed = true;
  if (relocateBlocked(map)) changed = true;
  if (changed) mapTouch(map);
  if (fallback)
    UI.logSystem(
      'Mappa tattica di base creata dal programma per lo scontro: personaggi a ovest, nemici a est. Potete spostare le pedine a mano.'
    );
  if (tagMsg.created) UI.mapNotify('new');
  else if (hadInitiative) UI.mapNotify('combat');
  else if (changed) UI.mapNotify('');
}
/* un nemico esce dallo scontro ([SCONTRO: rimuovi], × nel tracker): esce anche dalla mappa */
function mapFoeDown(name) {
  const map = Core.game.map;
  if (!map || !name) return;
  const normalized = normText(name);
  let i = map.tk.findIndex(tok => tok.fz !== 'pg' && (normText(tok.nome) === normalized || tok.id === slugId(name)));
  if (i < 0) {
    const similar = map.tk.filter(tok => tok.fz !== 'pg' && Engine.isSameFoe(normText(tok.nome), normalized));
    if (similar.length === 1) i = map.tk.indexOf(similar[0]);
  }
  if (i < 0) return;
  map.tk.splice(i, 1);
  mapTouch(map);
  UI.mapNotify('');
}

/* ================= riassunto per l'IA ================= */
const cellText = (x, y) => `(${x},${y})`;
function mapSummary() {
  const game = Core.game,
    map = game.map;
  if (!map)
    return "MAPPA TATTICA: nessuna mappa attiva. All'inizio di uno scontro creala con [MAPPA] e posiziona tutte le [PEDINA]; in esplorazione solo se richiesta o per stanze complesse.";
  const active = Engine.combatLive() ? Engine.currentCombatant() : null,
    lines = [];
  lines.push(
    `MAPPA TATTICA${map.nome ? ' «' + map.nome + '»' : ''} (tema ${map.tema}, ${map.w}×${map.h} quadretti da 1,5 m; x da 0 a ${map.w - 1} da ovest a est, y da 0 a ${map.h - 1} da nord a sud; diagonale ${map.dg ? 'alternata 1,5 m / 3 m' : '= 1,5 m'}). Posizioni aggiornate (i giocatori possono spostare le pedine a mano: valgono queste).`
  );
  const tokenLine = tok => {
    const hp = mapTokenHp(tok),
      extra = [];
    if (tok.fz === 'pg' || hp.known) extra.push(hp.dead ? 'morto' : hp.down ? hp.t + ', a terra' : hp.t);
    if (tok.dim > 1) extra.push(`taglia ${['', '', 'grande', 'enorme', 'mastodontica'][tok.dim]} (${tok.dim}×${tok.dim})`);
    extra.push('vel ' + mapMeters(mapTokenSpeed(tok) / MAP_CELL_M));
    const turn = active && (active.isPg ? mapTokenPg(tok) === active.pgIdx : Engine.isSameFoe(normText(active.name), normText(tok.nome)));
    return `${tok.nome} [id=${tok.id}, ${tok.fz}] ${cellText(tok.x, tok.y)}${turn ? ' ← sta agendo' : ''}; ${extra.join(', ')}`;
  };
  lines.push('PEDINE:' + (map.tk.length ? '\n' + map.tk.map(tok => '- ' + tokenLine(tok)).join('\n') : ' nessuna'));
  if (map.el.length) {
    const groups = {};
    let count = 0;
    for (const item of map.el) {
      if (count++ >= 30) break;
      (groups[item.tipo] || (groups[item.tipo] = [])).push(
        (item.w > 1 || item.h > 1 ? `${cellText(item.x, item.y)}→${cellText(item.x + item.w - 1, item.y + item.h - 1)}` : cellText(item.x, item.y)) +
          (item.label ? ` "${item.label}"` : '')
      );
    }
    lines.push(
      'ELEMENTI: ' +
        Object.entries(groups)
          .map(([tipo, list]) => `${tipo} (${MAP_ELEMENTS[tipo].nota}) ${list.join(', ')}`)
          .join('; ') +
        (map.el.length > 30 ? `; … altri ${map.el.length - 30}` : '')
    );
  }
  const live = map.tk.filter(tok => !mapTokenHp(tok).dead);
  if (live.length > 1) {
    const pairs = [];
    for (let i = 0; i < live.length; i++)
      for (let j = i + 1; j < live.length; j++)
        if (live.length <= 8 || isHostile(live[i], live[j])) pairs.push([live[i], live[j]]);
    const shown = pairs.slice(0, 45),
      adjacent = pairs.filter(pair => mapDistance(pair[0], pair[1], map.dg) <= 1 && isHostile(pair[0], pair[1]));
    lines.push(
      'DISTANZE (contando i quadretti sulla griglia): ' +
        shown.map(pair => `${pair[0].nome}–${pair[1].nome} ${mapMeters(mapDistance(pair[0], pair[1], map.dg))}`).join('; ') +
        (pairs.length > shown.length ? '; …' : '') +
        '.\nIN MISCHIA (adiacenti, 1,5 m): ' +
        (adjacent.length ? adjacent.map(pair => `${pair[0].nome} e ${pair[1].nome}`).join('; ') : 'nessuno') +
        '.'
    );
  }
  if (map.fog && game.regia !== 'ai_full')
    lines.push(`NEBBIA DI GUERRA: ${mapFogCount(map)} quadretti su ${map.w * map.h} sono coperti; i giocatori non vedono ciò che vi si trova.`);
  lines.push(
    'Quando una creatura si sposta scrivi [MUOVI id="…" x=… y=…] rispettando la sua velocità (terreno difficile: costo doppio; i muri bloccano).'
  );
  return lines.join('\n');
}

/* ----- esportazione nel namespace ----- */
Object.assign(Engine, {
  MAP_CELL_M,
  MAP_MIN,
  MAP_MAX,
  MAP_THEMES,
  MAP_ELEMENTS,
  MAP_FACTIONS,
  mapMeters,
  mapTheme,
  mapElementType,
  mapPgIndex,
  mapFaction,
  mapParseSpeed,
  mapParseAttrs,
  cleanMap,
  mapActive,
  mapTouch,
  mapTerrain,
  mapOccupancy,
  mapCanStand,
  mapFreeCellNear,
  mapSquares,
  mapDistance,
  mapTokenPg,
  mapTokenSpeed,
  mapTokenHp,
  mapReach,
  mapArea,
  mapFindToken,
  mapPlaceToken,
  mapMoveTo,
  mapRemoveToken,
  mapCreate,
  mapResize,
  mapToggleElement,
  mapAddParty,
  mapFogHidden,
  mapTokenHidden,
  mapFogPaint,
  mapFogAll,
  mapFogCount,
  mapBeginTags,
  mapApplyTag,
  mapAfterTags,
  mapFoeDown,
  mapSummary
});
})(window.Cronache);

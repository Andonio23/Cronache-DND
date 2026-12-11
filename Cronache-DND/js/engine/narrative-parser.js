/* =====================================================================================
   CRONACHE — js/engine/narrative-parser.js
   Regista Narrativo, livello 1: legge la narrazione del Master in italiano libero e ne ricava
   gli eventi di gioco (prove e tiri salvezza, scontri, danni e cure, condizioni, bottino,
   riposi). Funziona offline e non modifica nulla: applicare gli eventi spetta a
   js/engine/narrative-director.js.
   Prudenza contro i falsi positivi: valgono solo verbi al presente (o "sta per …"); si scartano
   il discorso diretto, ciò che qualcuno racconta, le ipotesi, le negazioni, le domande e i
   tempi passati. Le categorie già coperte da un tag del protocollo ([PROVA], [PF] …) si saltano.
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, Data, Engine } = C;
const { ABILITIES, ABILITY_SYNONYMS, BESTIARY, CONDITION_SYNONYMS, SKILLS } = Data;

/* minuscole senza accenti, senza cambiare la lunghezza: gli indici valgono anche sul testo originale */
const lower = text => text.toLowerCase().replace(/[’‘]/g, "'");
const fold = text =>
  lower(text)
    .replace(/[àá]/g, 'a')
    .replace(/[èé]/g, 'e')
    .replace(/[ìí]/g, 'i')
    .replace(/[òó]/g, 'o')
    .replace(/[ùú]/g, 'u');
const escapeRe = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/* ================= frasi e filtri ================= */
const REPORTED =
  /\b(raccont\w+|narra|narrano|dice|dicono|spiega|spiegano|ricorda|ricordano|parla|parlano|descrive|descrivono|riferisce|riferiscono|avverte|avvertono|teme|temono|pensa|pensano|crede|credono|sostiene|sostengono|sussurra|sussurrano|mormora|mormorano|leggete|leggenda|ballata|canzone|voci|si dice|storia di|offre|offrono|vende|vendono|promette|promettono|minaccia di|c'e scritto)\b/;
const HYPOTHETICAL = /\b(qualora|nel caso|potrebbe|potrebbero|potreste|potresti|forse|magari|rischia|rischiate|rischiano|vorrebbe|vorrebbero|dovreste|dovrebbe|dovrebbero|di solito|ogni volta|ogni notte|domani)\b/;
const OFFER = /\b(potete|puoi|puo|possono)\b/;
const IF = /(^|[^a-zà-ÿ])se($|[^a-zà-ÿ'])/;
const PAST_TIME = /\b(ieri|anni fa|mesi fa|giorni fa|secoli fa|tempo fa|un tempo|una volta|in passato|quella notte|quel giorno|l'anno scorso|la settimana scorsa)\b/;
const PAST_AUX = /\b(ha|hai|ho|hanno|avete|abbiamo|aveva|avevi|avevano|avevate)\s+(?:gia\s+|appena\s+)?\w+(?:ato|ata|uto|uta|ito|ita|so|tto)\b[^,]{0,25}$/;
const NEGATION = /\b(non(?![\s-]+mort)|senza|nessuno|nessuna|mai)\b[^,;:]{0,22}$/; /* "i non morti" non è una negazione */

function sentences(text) {
  const clean = text.replace(/«[^»]*»|“[^”]*”|"[^"]*"/g, ' ');
  return (clean.match(/[^.!?;\n]+[.!?;]*/g) || [])
    .map(part => part.trim())
    .filter(Boolean)
    .map(raw => ({ raw, low: lower(raw), f: fold(raw), question: /\?[.!;]*$/.test(raw) }));
}
/* il punto in cui la frase fa scattare un evento è davvero "adesso"? */
function blocked(s, at, offerOk) {
  const before = s.f.slice(0, at);
  return (
    s.question ||
    REPORTED.test(before) ||
    HYPOTHETICAL.test(before) ||
    (!offerOk && OFFER.test(before)) ||
    IF.test(s.low.slice(0, at)) ||
    PAST_TIME.test(s.f)
  );
}
const negated = (s, at) => NEGATION.test(s.f.slice(0, at));

/* ================= bersagli ================= */
const NAME_FILLERS = new Set(['del', 'dei', 'della', 'delle', 'von', 'van', 'the', 'il', 'lo', 'la', 'di', 'da', 'de']);
const ARTICLE_BEFORE = /(?:\b(?:l|un|nell|dell|all|dall|sull)'|\bin\s)$/;
/* nomi dei personaggi citati: interi, nome o cognome, maiuscole o no; "l'aria" non è il personaggio Aria */
function namedPgs(s) {
  const found = [];
  const firsts = Core.game.pl.map((_, i) => fold(Core.pgName(i)).split(/\s+/)[0]);
  Core.game.pl.forEach((_, i) => {
    const full = fold(Core.pgName(i)),
      parts = [full, ...full.split(/\s+/).filter(part => part.length >= 3 && !NAME_FILLERS.has(part))];
    for (const part of parts) {
      const match = new RegExp(`(^|[^a-z0-9])${escapeRe(part)}(?![a-z0-9])`).exec(s.f);
      if (!match) continue;
      const at = match.index + match[1].length;
      if (ARTICLE_BEFORE.test(s.f.slice(0, at)) && s.raw[at] === s.raw[at].toLowerCase()) continue;
      found.push(i);
      return;
    }
  });
  if (!found.length)
    /* abbreviazioni: "Thor" per Thorin, solo se scritto maiuscolo e senza ambiguità */
    for (const word of s.raw.match(/[A-ZÀ-Ý][a-zà-ÿ]{3,}/g) || []) {
      const hits = firsts.map((first, i) => (first.startsWith(fold(word)) ? i : -1)).filter(i => i >= 0);
      if (hits.length === 1 && !found.includes(hits[0])) found.push(hits[0]);
    }
  return found;
}
const COLLECTIVE = /\b(tutti|tutte|il gruppo|l'intero gruppo|ciascuno|ciascuna|ognuno|ognuna|entrambi|entrambe|la compagnia|voi|vi|il party|fate|dovete|effettuate|tirate|subite|perdete|prendete|trovate|siete|recuperate|cadete|restate|rimanete|venite|superate|potete)\b/;
const SECOND_SINGULAR = /\b(fai|devi|subisci|perdi|prendi|trovi|sei|effettua tu|tira tu|ti|puoi|cadi|diventi|rimani|recuperi)\b/;
const everyone = () => Core.game.pl.map((_, i) => i);
const activePg = () => Math.max(0, Math.min(Core.game.act || 0, Core.game.pl.length - 1));
/* il verbo apre la frase (soggetto sottinteso): "Deve fare una prova…" dopo aver nominato qualcuno */
const impliedSubject = (s, at) => /^(?:(?:e|poi|inoltre|quindi|cosi|ora|adesso|inciampando)\s+|[,:]\s*)*$/.test(s.f.slice(0, at));
function targets(ctx, s, at, fallback) {
  const named = namedPgs(s);
  if (named.length) return named;
  if (COLLECTIVE.test(s.f)) return everyone();
  if (SECOND_SINGULAR.test(s.f)) return [activePg()];
  if (ctx.last.length && impliedSubject(s, at)) return ctx.last;
  return fallback;
}

/* ================= il soggetto del verbo ================= */
const COLLECTIVE_SUBJECT = '(?:tutti(?: voi)?|tutte|voi|il gruppo|l\'intero gruppo|la compagnia|il party|ciascuno(?: di voi)?|ciascuna|ognuno(?: di voi)?|ognuna|entrambi|entrambe|chiunque di voi)';
const LEADING = /^(?:(?:e|poi|ora|adesso|anche|inoltre|quindi|cosi|purtroppo|per fortuna|intanto|invece|infine|subito)\s+)+/;
/* un verbo alla terza persona vale per i personaggi solo se il soggetto sono loro (o è sottinteso):
   "il troll colpito da Borin subisce…" e "Aria colpisce il goblin che perde…" non toccano nessun PG */
function partyIsSubject(s, at) {
  let clause = s.f.slice(0, at).split(/[,;:()—–]|\s(?:mentre|quando|ma|e|ed)\s/).pop();
  const who = [COLLECTIVE_SUBJECT, ...partyNames()].join('|');
  const endsWithParty = text => {
    const match = new RegExp(`(?:^|\\s)(?:${who})\\s*$`).exec(text);
    return match ? text.slice(0, match.index).trim() : null;
  };
  clause = clause.trim().replace(LEADING, '');
  if (/(?:^|\s)che(?:\s+(?:ora|adesso|cosi|quindi|subito))?$/.test(clause))
    return endsWithParty(clause.replace(/\s*che(\s+\w+)?$/, '')) !== null;
  if (/\sche\s/.test(' ' + clause + ' ')) clause = (' ' + clause).split(/\sche\s/).pop().trim();
  if (!clause || /^(?:ora|adesso|poi|subito|invece|anche)$/.test(clause)) return true;
  if (new RegExp(`^(?:${who})(?![a-z])`).test(clause)) return true;
  const before = endsWithParty(clause);
  return before !== null && !/(?:^|\s)(?:da|dal|dalla|di|del|della|a|al|su|con|per|contro|verso|accanto a)$/.test(before);
}
const partyNames = () =>
  Core.game.pl.flatMap((_, i) => {
    const full = fold(Core.pgName(i));
    return [full, ...full.split(/\s+/).filter(part => part.length >= 3 && !NAME_FILLERS.has(part))].map(escapeRe);
  });

/* ================= prove e tiri salvezza ================= */
function skillAt(words) {
  for (const skill of SKILLS) for (const synonym of skill[3]) if (words.startsWith(synonym)) return skill;
  return null;
}
function abilityAt(words) {
  return ABILITIES.find(ability => ABILITY_SYNONYMS[ability].some(synonym => new RegExp(`^${synonym}\\b`).test(words))) || null;
}
const THIRD_CUE = /\b(deve|devono|fa|faccia|facciano|effettua|effettui|effettuino|supera|superano)\b/;
const CHECK_CUE = /\b(deve|devi|dovete|devono|fai|fate|fa|faccia|facciano|effettua|effettuate|effettui|effettuino|tira|tirate|tiri|dammi|datemi|fammi|fatemi|serve|occorre|richiede|richiedo|chiedo|chiede|supera|superare|superate|potete|puoi)\b/;
const CHECK_RE = /\b(tir[oi] salvezza|ts|prov[ae]|tir[oi]|tira(?:te)?|check|controllo)\s+(?:(?:su|sulla|sull'|di|in|d'|della)\s*)?([a-z' ]{2,30})/g;
function difficulty(f) {
  const explicit = /\b(?:cd|c\.d\.|difficolta)\s*:?\s*(\d{1,2})\b/.exec(f);
  if (explicit) return Math.max(1, Math.min(40, +explicit[1]));
  if (/\bardu[oaie]\b/.test(f)) return 18;
  if (/\bdifficil[ei]\b/.test(f)) return 15;
  if (/\bfacil[ei]\b/.test(f)) return 10;
  return 12;
}
function checks(ctx, s, out) {
  const re = new RegExp(CHECK_RE.source, 'g');
  let match;
  while ((match = re.exec(s.f))) {
    const save = /salvezza|^ts$/.test(match[1]),
      words = match[2].trim(),
      skill = save ? null : skillAt(words),
      ability = skill ? skill[2] : abilityAt(words);
    if (!skill && !ability) continue;
    const at = match.index,
      before = s.f.slice(0, at);
    /* serve una richiesta ("deve fare…") oppure la formula secca a inizio frase ("Borin, prova di forza") */
    const bare = /^(?:[^,:]{0,30}[,:]\s*)?$/.test(before);
    if ((!bare && !CHECK_CUE.test(s.f)) || blocked(s, at, true) || negated(s, at) || PAST_AUX.test(before)) continue;
    const cue = THIRD_CUE.exec(before);
    if (cue && !partyIsSubject(s, cue.index)) continue;
    const who = targets(ctx, s, at, [activePg()]);
    out.push({
      type: 'check',
      kind: save ? 'ts' : 'prova',
      who,
      skill: skill ? skill[0] : null,
      ab: ability,
      cd: difficulty(s.f),
      adv: /\bsvantaggio\b/.test(s.f) ? -1 : /\bvantaggio\b/.test(s.f) ? 1 : 0
    });
  }
}

/* ================= scontri ================= */
const NUMBERS = { un: 1, uno: 1, una: 1, due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6 };
const PLURALS = new Set(['i', 'gli', 'le', 'alcuni', 'alcune', 'diversi', 'diverse', 'dei', 'degli', 'delle']);
const DETERMINER = /(?:^|\s)(un'|l'|uno|una|un|il|lo|la|i|gli|le|due|tre|quattro|cinque|sei|alcuni|alcune|diversi|diverse|dei|degli|delle|quel|quella|quei|quelle|questo|questa|\d{1,2})(?=\s|(?<=')[a-z])/g;
const ADVERBS = /\b(improvvisamente|all'improvviso|d'un tratto|di colpo|subito|poi|ecco che|ecco|intanto|ora|adesso|anche|ancora|di nuovo|nuovamente|proprio|invece|allora|dunque|ferocemente|urlando|ringhiando)\b/g;
const CUT = /\s(?:da|dal|dalla|dalle|dai|dall'|con|nel|nella|nell'|sul|sulla|tra|fra|per|che|alle|ai|in|armat[oaie])(?:\s|(?<='))/;
const NOT_FOES = new Set(['vi', 'ti', 'voi', 'tutti', 'gruppo', 'compagnia', 'buio', 'ombra del', 'notte', 'party']);
/* "un tanfo vi assale", "un dubbio vi assale": non sono avversari */
const NOT_CREATURES =
  /\b(odore|odori|tanfo|puzzo|puzza|fetore|profumo|aroma|dubbio|dubbi|senso|sensazione|paura|terrore|angoscia|ansia|panico|nostalgia|tristezza|malinconia|stanchezza|sonno|sonnolenza|fame|sete|freddo|caldo|gelo|calura|vento|rumore|frastuono|silenzio|ricordo|ricordi|pensiero|pensieri|rimorso|noia|nausea|vertigine|vertigini|brivido|brividi|sospetto|curiosita|emozione|inquietudine|sconforto|rabbia|gioia)\b/;
/* "vi assalgono di domande", "vi attacca bottone", "vi carica sul carro" */
const IDIOM = /^\s*(?:di\s+(?!(?:spalle|sorpresa|scatto|colpo|nuovo|lato|fianco|notte)\b)|bottone|discorso|a parole|verbalmente)/;

const titleCase = words =>
  words
    .split(/\s+/)
    .filter(Boolean)
    .map((word, i) => (i && /^(di|del|della|dei|delle|da|de|il|la)$/i.test(word) ? word.toLowerCase() : word[0].toUpperCase() + word.slice(1)))
    .join(' ');
/* creatura del bestiario per nome (singolare o plurale), anche se seguita da un aggettivo: "orco nero" */
function findCreature(name) {
  const f = fold(name);
  for (const creature of [...BESTIARY].sort((a, b) => b.nome.length - a.nome.length))
    for (const form of [creature.nome, ...creature.plurali].map(fold))
      if (f === form || f.startsWith(form + ' ')) return { creature, exact: f === form, rest: f.slice(form.length) };
  return null;
}
function foeFrom(raw, count, plural) {
  const name = raw.replace(/[^A-Za-zÀ-ÿ' ]/g, ' ').trim().split(/\s+/).slice(0, 4).join(' ');
  if (!name || NOT_FOES.has(fold(name)) || namedPgs({ raw: name, f: fold(name) }).length) return null;
  const found = findCreature(name),
    n = count || (plural ? 2 : 1);
  if (!found) return { name: titleCase(name), n, key: '' };
  /* un gruppo prende il nome della creatura; un singolo tiene l'aggettivo ("Orco Nero") */
  const full = found.exact || n > 1 ? found.creature.nome : titleCase(found.creature.nome + name.slice(name.length - found.rest.length));
  return { name: full, n, key: found.creature.nome };
}
/* un sintagma nominale: "due ombre", "la figura misteriosa dal buio", "Vargoth" */
function nounPhrase(raw, strictKnown) {
  const text = raw.replace(/\s+/g, ' ').trim(),
    f = fold(text);
  const re = new RegExp(DETERMINER.source, 'g');
  let match,
    det = null,
    start = -1;
  while ((match = re.exec(f))) {
    det = match[1];
    start = match.index + match[0].length;
  }
  let words;
  if (det) words = text.slice(start).trim();
  else {
    const proper = text.match(/(?:[A-ZÀ-Ý][a-zà-ÿ']+)(?:\s+[A-ZÀ-Ý][a-zà-ÿ']+)*\s*$/);
    words = proper ? proper[0] : '';
    if (!words) return null;
  }
  words = (' ' + words + ' ').split(CUT)[0].trim();
  const count = det ? NUMBERS[det] || (/^\d+$/.test(det) ? Math.min(8, +det) : 0) : 0;
  const foe = foeFrom(words, count, det ? PLURALS.has(det) : false);
  return foe && (!strictKnown || foe.key) ? foe : null;
}
const stripAdverbs = raw => {
  const f = fold(raw);
  let out = raw;
  const re = new RegExp(ADVERBS.source, 'g');
  let match;
  while ((match = re.exec(f))) out = out.slice(0, match.index) + ' '.repeat(match[0].length) + out.slice(match.index + match[0].length);
  return out;
};
/* i nemici nominati prima del verbo; se non ce ne sono, subito dopo ("vi attaccano due scheletri") */
function foesAround(s, start, end) {
  const before = stripAdverbs(s.raw.slice(0, start))
    .split(/[,:;—–]|\s(?:mentre|quando|ma|che)\s/i)
    .pop();
  const parts = before.split(/\s+ed?\s+/i);
  const foes = [];
  parts.forEach((part, i) => {
    const foe = part.trim() && nounPhrase(part, i < parts.length - 1);
    if (foe) foes.push(foe);
  });
  if (foes.length) return foes;
  const subjectIsPg = namedPgs({ raw: before, f: fold(before) }).length > 0;
  if (subjectIsPg) return null;
  const after = stripAdverbs(s.raw.slice(end))
    .split(/[,:;.!—–]/)[0]
    .trim()
    /* "attaccati da due lupi", "dai banditi" */
    .replace(/^da\s+/i, '')
    .replace(/^(?:dai|dagli)\s+/i, 'i ')
    .replace(/^dalle\s+/i, 'le ')
    .replace(/^dal\s+/i, 'il ')
    .replace(/^dalla\s+/i, 'la ')
    .replace(/^dall'/i, "l'");
  const foe = /^(?:un|uno|una|un'|il|lo|la|l'|i|gli|le|due|tre|quattro|cinque|sei|alcuni|alcune|dei|degli|delle|\d)\b/i.test(after) && nounPhrase(after, false);
  return foe ? [foe] : [];
}
const partyObject = () => {
  const names = everyone().flatMap(i => {
    const full = fold(Core.pgName(i));
    return [full, full.split(/\s+/)[0]];
  });
  return `(?:di\\s+)?(?:voi|il gruppo|la compagnia|tutti voi|${names.filter(Boolean).map(escapeRe).join('|') || 'voi'})(?![a-z])`;
};
function attackPatterns() {
  const party = partyObject();
  return [
    /* "vi attacca", "ti assale" */
    new RegExp(`\\b(?:vi|ti)\\s+(?:attacca|attaccano|assale|assalgono|assalta|assaltano|aggredisce|aggrediscono|carica|caricano|tende un agguato|tendono un agguato|tende un'imboscata|tendono un'imboscata)\\b`),
    /* "attacca Borin", "assale il gruppo" */
    new RegExp(`\\b(?:attacca|attaccano|assale|assalgono|assalta|assaltano|aggredisce|aggrediscono|carica|caricano)\\s+${party}`),
    /* "si avventa su di voi", "balzano addosso a Aria" */
    new RegExp(`\\b(?:si avventa|si avventano|si scaglia|si scagliano|si lancia|si lanciano|si getta|si gettano|salta|saltano|balza|balzano|piomba|piombano|carica|caricano)\\s+(?:su|sul|sulla|contro|addosso a|addosso ad)\\s*${party}`),
    /* "vi si avventa contro" */
    new RegExp(`\\bvi\\s+(?:si\\s+(?:avventa|avventano|scaglia|scagliano|lancia|lanciano|getta|gettano)|balza|balzano|piomba|piombano)\\s+(?:addosso|contro)\\b`),
    /* "venite attaccati da due lupi" */
    /\b(?:venite|vieni|siete|sei)\s+(?:attaccat[ioae]|assalit[ioae]|aggredit[ioae])\b/,
    /* "arriva un angelo dal cielo per sfidarvi" (non "…a scacchi") */
    /\b(?:arriva|arrivano|appare|appaiono|compare|compaiono|emerge|emergono|giunge|giungono|scende|scendono|avanza|avanzano|esce|escono|irrompe|irrompono|piomba|piombano|si fa avanti|si avvicina|si avvicinano|si para|si parano)\b(?=[^.!?]*\bper\s+(?:sfidarvi|attaccarvi|affrontarvi|assalirvi|aggredirvi|combattervi|uccidervi)\b(?!\s+(?:a|ad|in)\s+(?!duello|combattere|combattimento|battaglia|morte|singolar)))/,
    /\bvi\s+sfida(?:no)?\s+(?:a duello|a combattere|in combattimento|a singolar tenzone|a morte)\b/,
    /* "sta per attaccarvi" */
    new RegExp(`\\bsta(?:nno)?\\s+per\\s+(?:attaccar|assalir|aggredir|caricar)(?:vi|ti|e\\s+${party}|ire\\s+${party})`)
  ];
}
const OPENING_RE = [
  /^(?:e'?\s+(?:un\s+|un')|è\s+(?:un\s+|un'))?(?:agguato|imboscata)\s*[!.]*$/,
  /\b(?:e un agguato|e un'imboscata|cadete in un agguato|cadete in un'imboscata|finite in un agguato|finite in un'imboscata)\b/,
  /\b(?:tirate|tira)\s+(?:l'|per l'|per )iniziativa\b/,
  /\b(?:inizia|comincia|scoppia|ha inizio)\s+(?:la battaglia|il combattimento|lo scontro|la rissa|la lotta)\b/,
  /\b(?:la battaglia|il combattimento|lo scontro)\s+(?:ha inizio|comincia|inizia)\b/
];
function combats(ctx, s, patterns) {
  for (const pattern of patterns) {
    const match = pattern.exec(s.f);
    if (!match) continue;
    const at = match.index;
    if (blocked(s, at) || negated(s, at)) return;
    const after = s.f.slice(at + match[0].length);
    if (NOT_CREATURES.test(s.f.slice(0, at)) || IDIOM.test(after)) return;
    if (/\bcaric(?:a|ano)$/.test(match[0]) && /^\s*(?:su|sul|sulla|sui|nel|nella|in|il|lo|la|l'|i|gli|le|un|uno|una)\b/.test(after)) return;
    const foes = foesAround(s, at, at + match[0].length);
    if (!foes) return; /* l'attacco è di un personaggio: non è il Narratore ad aprire lo scontro */
    if (foes.length) ctx.foes.push(...foes);
    else ctx.unnamed = true;
    return;
  }
  for (const pattern of OPENING_RE) {
    const match = pattern.exec(s.f);
    if (match && !blocked(s, match.index) && !negated(s, match.index)) ctx.unnamed = true;
  }
}

/* ================= danni, cure e condizioni ================= */
const AMOUNT = "(\\d{1,2}d\\d{1,3}(?:\\s*\\+\\s*\\d{1,3})?|\\d{1,3})";
const DAMAGE_RE = new RegExp(
  `\\b(?:subisce|subisci|subite|subiscono|perde|perdi|perdete|perdono|prende|prendi|prendete|prendono)\\s+(?:(?:ben|altri|ancora|un totale di)\\s+)?${AMOUNT}\\s*(?:punti ferita|punti di danno|pf|danni|danno)\\b`
);
const HEAL_RE = new RegExp(
  `\\b(?:recupera|recuperi|recuperate|recuperano|guadagna|guadagni|guadagnate|riacquista|riacquistate|riottiene|cura|curi|curate|curano)\\s+(?:di\\s+)?${AMOUNT}\\s*(?:punti ferita|pf)\\b`
);
const SECOND_PERSON = /^(?:subisci|subite|perdi|perdete|prendi|prendete|recuperi|recuperate|guadagni|guadagnate|riacquistate|curi|curate)\b/;
/* "…o subite 6 danni": la conseguenza di un tiro non ancora fatto */
const CONSEQUENCE = /\b(o|oppure|altrimenti|in caso di fallimento|chi fallisce)\b/;
function hitPoints(ctx, s, out) {
  for (const [re, sign] of [
    [DAMAGE_RE, -1],
    [HEAL_RE, 1]
  ]) {
    const match = re.exec(s.f);
    if (!match) continue;
    const at = match.index;
    if (blocked(s, at) || negated(s, at) || CONSEQUENCE.test(s.f.slice(0, at))) continue;
    if (!SECOND_PERSON.test(match[0]) && !partyIsSubject(s, at)) continue;
    const who = targets(ctx, s, at, []);
    if (!who.length) continue;
    const formula = match[1].includes('d') ? match[1].replace(/\s+/g, '') : null;
    out.push({ type: 'hp', who, sign, delta: formula ? 0 : sign * +match[1], formula });
  }
}
const CONDITION_STEMS = '(privo di sensi|priva di sensi|privi di sensi|avvelenat|accecat|pron[oaie]\\b|spaventat|stordit|paralizzat|trattenut|immobilizzat|assordat|affascinat|afferrat|pietrificat|incapacitat|invisibil|svenut|incoscient|a terra)';
/* sul testo con gli accenti: "è" è il verbo, "e" no */
const CONDITION_RE = new RegExp(
  `(?:^|[^a-zà-ÿ])((non\\s+(?:è|sei|siete)\\s+più)|è|e'|diventa|diventi|diventate|resta|restate|rimane|rimani|rimanete|cade|cadi|cadete|viene|vieni|venite|siete|sei|finisce|finite|si ritrova|vi ritrovate)\\s+(?:(?:ora|adesso|subito|anche|completamente)\\s+)?${CONDITION_STEMS}`
);
function conditions(ctx, s, out) {
  const match = CONDITION_RE.exec(s.low);
  if (!match) return;
  const at = match.index,
    remove = !!match[2],
    verb = match[1],
    stem = match[3];
  if (blocked(s, at) || (!remove && negated(s, at + 1)) || CONSEQUENCE.test(s.f.slice(0, at))) return;
  if (stem === 'a terra' && !/^(cade|cadi|cadete|finisce|finite)/.test(verb)) return;
  if (!/^(?:diventi|diventate|restate|rimani|rimanete|cadi|cadete|vieni|venite|siete|sei|finite|vi ritrovate|non (?:sei|siete))/.test(verb)) {
    const start = at + match[0].indexOf(match[1]);
    if (!partyIsSubject(s, start)) return;
  }
  const key = /^priv/.test(stem) ? 'privo di sensi' : /^pron/.test(stem) ? 'prono' : stem;
  const condition = CONDITION_SYNONYMS[key],
    who = targets(ctx, s, at, []);
  if (condition && who.length) out.push({ type: 'condition', who, condition, remove });
}

/* ================= bottino e riposi ================= */
const LOOT_VERB = /\b(trovate|trovi|trova|trovano|raccogliete|raccogli|raccoglie|ricevete|ricevi|riceve|ottenete|ottieni|ottiene|recuperate|recupera|guadagnate|guadagna|intascate|intasca)\b/;
const COIN_RE = /\b(\d{1,6})\s*(monete d'oro|monete d'argento|monete di rame|monete di platino|monete di electrum|pezzi d'oro|mo|ma|mr|mp|me)\b/g;
const COIN_NAMES = { "monete d'oro": 'mo', "pezzi d'oro": 'mo', "monete d'argento": 'ma', 'monete di rame': 'mr', 'monete di platino': 'mp', 'monete di electrum': 'me' };
const ITEM_RE =
  /\b(un'|uno|una|un|due|tre|quattro|\d{1,2})\s*((?:pozion[ei]|pergamen[ae]|anell[oi]|amulet[oi]|bacchett[ae]|spad[ae]|pugnal[ei]|archi|arco|scud[oi]|chiav[ei]|mapp[ae]|gemm[ae]|rubin[oi]|diamant[ei]|libr[oi]|tom[oi]|torce|torcia|corda|elmo|armatur[ae]|mantell[oi]|stivali|guanti|medaglion[ei]|collan[ae]|lettera|sigill[oi]|antidot[oi])(?:\s+(?:di|del|della|dei|delle|d'|da|in)\s*(?!e\b)[a-z']+(?:\s+(?!e\b|per\b|che\b|nel\b|nella\b|in\b|con\b|a\b)[a-z']+)?)?)/g;
function loot(ctx, s, out) {
  const verb = LOOT_VERB.exec(s.f);
  if (!verb) return;
  const at = verb.index;
  if (blocked(s, at) || negated(s, at) || /\b(si|vi|ti|ci|mi)\s+$/.test(s.f.slice(0, at))) return;
  if (!/^(?:trovate|trovi|raccogliete|raccogli|ricevete|ricevi|ottenete|ottieni|recuperate|guadagnate|intascate)$/.test(verb[1]) && !partyIsSubject(s, at)) return;
  const rest = s.f.slice(at).split(/\b(?:con|che|davanti|accanto|di fronte|indossa|impugna|mentre)\b/)[0],
    named = namedPgs(s),
    who = [named.length ? named[0] : activePg()]; /* il bottino va in una sola borsa: il Master può cambiarla */
  const delta = {};
  let match;
  const coins = new RegExp(COIN_RE.source, 'g');
  while ((match = coins.exec(rest))) {
    const key = COIN_NAMES[match[2]] || match[2];
    delta[key] = (delta[key] || 0) + +match[1];
  }
  if (Object.keys(delta).length) out.push({ type: 'coins', who, delta });
  const items = new RegExp(ITEM_RE.source, 'g');
  while ((match = items.exec(rest))) {
    const start = at + match.index + match[0].indexOf(match[2]),
      raw = s.raw.slice(start, start + match[2].length),
      known = Engine.findCatalog(raw);
    out.push({
      type: 'item',
      who,
      name: known ? known.nome || known[0] || raw : raw[0].toUpperCase() + raw.slice(1),
      qty: NUMBERS[match[1].replace("un'", 'un')] || +match[1] || 1
    });
  }
}
const REST_RE = /\b(vi fermate|vi accampate|fate|vi concedete|si concede|si ferma|si accampa|riposate|iniziate|si fermano|si accampano|il gruppo fa)\b[^.]{0,40}?\briposo\s+(breve|lungo)\b/;
function rests(s, out) {
  const match = REST_RE.exec(s.f);
  if (match && !blocked(s, match.index) && !negated(s, match.index)) out.push({ type: 'rest', kind: match[2] });
}

/* ================= analisi ================= */
const TAGGED = {
  check: ['PROVA', 'TS', 'TIRO'],
  combat: ['SCONTRO', 'INIZIATIVA', 'PNG_ATTACCO', 'PNG_TIRO', 'ATTACCO', 'MAPPA', 'PEDINA'],
  hp: ['PF', 'PNG_ATTACCO', 'DANNO', 'DADI'],
  condition: ['CONDIZIONE'],
  coins: ['MONETE'],
  item: ['OGGETTO'],
  rest: ['RIPOSO']
};
function tagKinds(text) {
  const kinds = new Set(),
    re = Engine.tagRegex();
  let match;
  while ((match = re.exec(text))) kinds.add(Engine.tagKind(match[1]));
  return kinds;
}
/* almeno una frase parla del presente: serve anche al livello 2 (IA) per non agire su un racconto */
const narrationIsLive = text => sentences(String(text || '')).some(s => !s.question && !REPORTED.test(s.f) && !PAST_TIME.test(s.f) && !IF.test(s.low.slice(0, 12)));

function parseNarration(text) {
  text = String(text || '');
  if (!Core.game.started || !Core.game.pl.length) return [];
  const tags = tagKinds(text),
    plain = text.replace(Engine.tagRegex(), ' ');
  const ctx = { last: [], foes: [], unnamed: false },
    out = [],
    patterns = attackPatterns();
  for (const s of sentences(plain)) {
    checks(ctx, s, out);
    combats(ctx, s, patterns);
    hitPoints(ctx, s, out);
    conditions(ctx, s, out);
    loot(ctx, s, out);
    rests(s, out);
    const named = namedPgs(s);
    if (named.length) ctx.last = named;
  }
  if (ctx.foes.length || ctx.unnamed) {
    const foes = [];
    for (const foe of ctx.foes) if (!foes.some(other => fold(other.name) === fold(foe.name))) foes.push(foe);
    const at = out.findIndex(event => event.type !== 'check');
    out.splice(at < 0 ? out.length : at, 0, { type: 'combat', foes: foes.length ? foes : [{ name: 'Nemico', n: 1, key: '' }] });
  }
  return out.filter(event => !TAGGED[event.type].some(kind => tags.has(kind)));
}

Object.assign(Engine, { parseNarration, narrationIsLive, findCreature });
})(window.Cronache);

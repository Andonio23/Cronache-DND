/* =====================================================================================
   CRONACHE — data/archetypes.js
   Gli 8 Archetipi pronti da giocare dell'«Avventura Rapida» (js/ui/onboarding.js): personaggi di
   D&D 5ª edizione (2014) di livello 1, con punteggi dalla serie standard (15, 14, 13, 12, 10, 8)
   più i bonus razziali, competenze, equipaggiamento iniziale, incantesimi dove la classe li ha già
   al 1° livello, un tratto distintivo, un avatar SVG in linea (tratto dorato su currentColor) e
   un incipit narrativo offline con tre azioni suggerite per la prima scena.
   Ogni scheda passa comunque da Core.cleanCharacter prima di entrare nel party: qui non serve
   nulla che quella funzione non sappia già validare.
   ===================================================================================== */
(function (C) {
'use strict';

/* cornice comune degli avatar: doppio cerchio con quattro tacche, il simbolo va al centro */
const frame = inner =>
  `<svg class="arav" viewBox="0 0 64 64" role="img" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="32" cy="32" r="29" opacity=".55"/><circle cx="32" cy="32" r="25.5" opacity=".9"/><path d="M32 1.5v4M32 58.5v4M1.5 32h4M58.5 32h4" opacity=".7"/>${inner}</g></svg>`;

const AVATARS = {
  /* spada verticale con una runa che le gira attorno */
  mistico: frame(
    '<path d="M32 13v30M27 43h10M32 43v7M29.5 50h5"/><path d="M32 13l-2.4 4.5h4.8z" fill="currentColor" fill-opacity=".25"/><path d="M20 30a12.5 12.5 0 0 1 24 0" stroke-dasharray="2 3"/><path d="M19 24l3 3M45 24l-3 3"/><circle cx="32" cy="27" r="2" fill="currentColor" stroke="none"/>'
  ),
  /* foglia e arco incrociati */
  guardiano: frame(
    '<path d="M22 46C20 34 26 22 40 17c2 13-4 25-18 29z" fill="currentColor" fill-opacity=".14"/><path d="M22 46l14-22"/><path d="M42 14c8 8 8 28 0 36"/><path d="M42 14L42 50" stroke-dasharray="1.5 2.5"/><path d="M27 33l4 1M30 28l4 1"/>'
  ),
  /* cappuccio con occhi e pugnale */
  ombra: frame(
    '<path d="M20 44c0-14 5-24 12-26 7 2 12 12 12 26"/><path d="M24 44c1-8 4-13 8-14 4 1 7 6 8 14" fill="currentColor" fill-opacity=".18"/><path d="M28.5 36.5h2.5M33 36.5h2.5" stroke-width="2"/><path d="M45 20l-8 8M43 26l-4-4"/>'
  ),
  /* corna, occhio e fiamma del patto */
  oscuro: frame(
    '<path d="M21 22c1 5 4 8 8 9M43 22c-1 5-4 8-8 9"/><path d="M22 36c4-4 16-4 20 0-4 4-16 4-20 0z"/><circle cx="32" cy="36" r="2.4" fill="currentColor" stroke="none"/><path d="M32 52c-4-2-5-6-2-9 0 3 2 3 2 1 2 2 4 5 0 8z" fill="currentColor" fill-opacity=".3"/>'
  ),
  /* sole raggiante */
  luce: frame(
    '<circle cx="32" cy="32" r="7.5" fill="currentColor" fill-opacity=".2"/><path d="M32 14v7M32 43v7M14 32h7M43 32h7M19.3 19.3l5 5M39.7 39.7l5 5M44.7 19.3l-5 5M24.3 39.7l-5 5"/>'
  ),
  /* vetta innevata e ascia */
  vette: frame(
    '<path d="M12 46l13-20 7 10 5-7 15 17z"/><path d="M21.5 31.5l3.5-5.5 3.5 5-2-1-1.5 2z" fill="currentColor" fill-opacity=".35"/><path d="M40 13v24"/><path d="M40 15c6 0 9 3 9 7s-3 6-9 6" fill="currentColor" fill-opacity=".15"/>'
  ),
  /* liuto con note */
  bardo: frame(
    '<ellipse cx="28" cy="38" rx="9" ry="10" transform="rotate(-35 28 38)" fill="currentColor" fill-opacity=".14"/><circle cx="28" cy="38" r="2.6"/><path d="M33 32l11-14M42 16l4 4"/><path d="M47 34v8M47 34l4-1.5"/><circle cx="45.6" cy="42.5" r="1.6" fill="currentColor" stroke="none"/>'
  ),
  /* scudo con martello */
  giurato: frame(
    '<path d="M32 13l14 5v11c0 10-6 17-14 21-8-4-14-11-14-21V18z" fill="currentColor" fill-opacity=".12"/><path d="M32 22v22M26 24h12v6H26z"/>'
  )
};

/* attacco con i campi di Core.cleanAttack */
const weapon = (nome, danno, tipoD, car, prop, tipo = 'mischia') => ({ nome, tipo, car, comp: true, magia: 0, danno, tipoD, modD: true, prop });
const spell = (nome, danno, tipoD, prop) => ({ nome, tipo: 'inc', car: 'INC', comp: true, magia: 0, danno, tipoD, modD: false, prop });
const slots = (n, list) => [{ t: n, u: 0, l: list }];

const ARCHETYPES = [
  {
    id: 'mistico',
    titolo: 'Guerriero Mistico',
    origine: 'Guerriero · Alto Elfo',
    tratto: 'Lama e runa: combatte in prima linea e intreccia un trucchetto arcano tra un colpo e l’altro.',
    ruolo: 'Difesa e mischia',
    avatar: AVATARS.mistico,
    pg: {
      nome: 'Elaith Lunargento',
      razza: 'Elfo',
      lignaggio: 'Alto elfo',
      classe: 'Guerriero',
      background: 'Saggio',
      allineamento: 'Neutrale buono',
      eta: '112 anni',
      aspetto: 'Elfo snello dai capelli argentei raccolti in una treccia, occhi grigi come l’acciaio e rune azzurre incise sul bracciale sinistro.',
      car: { FOR: 15, DES: 15, COS: 14, INT: 13, SAG: 10, CAR: 8 },
      ts: { FOR: true, COS: true },
      ab: { atletica: 1, intuizione: 1, percezione: 1, arcano: 1, storia: 1 },
      armatura: 'cotta',
      scudo: true,
      caBonus: 1,
      velocita: '9 m',
      pfmax: 12,
      pf: 12,
      att: [
        weapon('Spada lunga', '1d8', 'taglienti', 'FOR', 'Versatile (1d10)'),
        weapon('Arco lungo', '1d8', 'perforanti', 'DES', 'Munizioni (45/180 m), pesante, a due mani', 'distanza')
      ],
      incCar: 'INT',
      trucchetti: 'Luci danzanti (trucchetto razziale dell’alto elfo, INT)',
      compArm: 'Tutte le armature, scudi',
      compArmi: 'Armi semplici e da guerra, spade lunghe, spade corte, archi lunghi e corti',
      lingue: 'Comune, Elfico, Draconico, Silvano',
      equip: 'Spada lunga, scudo, cotta di maglia, arco lungo, 20 frecce, dotazione da esploratore, libro di rune elfiche, inchiostro e pennino',
      mo: 10,
      privilegi:
        'Stile di combattimento: Difesa (+1 alla CA con l’armatura, già incluso). Recuperare Energie: azione bonus, recupera 1d10 + 1 PF, una volta per riposo breve. Alto elfo: Scurovisione 18 m, Sensi acuti, Retaggio fatato, Trance, un trucchetto da mago.',
      pers: 'Parla poco e osserva molto; prima di ogni scontro traccia una runa sull’elsa.',
      ideali: 'Conoscenza: ogni segreto arcano va compreso, non temuto.',
      legami: 'Cerca il maestro che gli insegnò a unire spada e magia, scomparso da dieci anni.',
      difetti: 'Si fida più dei libri che delle persone.',
      storia:
        'Cresciuto tra gli archivi di una torre elfica, Elaith ha scoperto che le parole possono ferire quanto l’acciaio. Ha lasciato la biblioteca per mettere alla prova sul campo ciò che ha studiato.'
    },
    incipit:
      'La nebbia sale dal fiume e avvolge il villaggio di Rovescolle. Sulla piazza, la statua del fondatore ha gli occhi incisi di rune che brillano di un azzurro identico a quelle sul tuo bracciale, Elaith. Una bambina ti tira per il mantello: «Si accendono ogni notte da quando il mago è sparito», sussurra. Dalla locanda arriva un canto stonato; dal vicolo dietro la statua, un rumore di passi che si ferma appena ti volti.',
    azioni: ['Esamino le rune sulla statua', 'Chiedo alla bambina del mago scomparso', 'Seguo i passi nel vicolo']
  },
  {
    id: 'guardiano',
    titolo: 'Guardiano della Foresta',
    origine: 'Ranger · Elfo dei Boschi',
    tratto: 'Occhio da falco: legge le tracce come un libro e colpisce da lontano senza farsi vedere.',
    ruolo: 'Esplorazione e tiro',
    avatar: AVATARS.guardiano,
    pg: {
      nome: 'Thalia Fogliascura',
      razza: 'Elfo',
      lignaggio: 'Elfo dei boschi',
      classe: 'Ranger',
      background: 'Forestiero',
      allineamento: 'Caotico buono',
      eta: '87 anni',
      aspetto: 'Elfa dalla pelle ramata e dai capelli castani intrecciati con piume, mantello verde muschio e un arco lungo sempre a portata di mano.',
      car: { FOR: 12, DES: 17, COS: 14, INT: 10, SAG: 14, CAR: 8 },
      ts: { FOR: true, DES: true },
      ab: { furtivita: 1, sopravvivenza: 1, natura: 1, percezione: 1, atletica: 1 },
      armatura: 'cuoio',
      scudo: false,
      velocita: '10,5 m',
      pfmax: 12,
      pf: 12,
      att: [
        weapon('Arco lungo', '1d8', 'perforanti', 'DES', 'Munizioni (45/180 m), pesante, a due mani', 'distanza'),
        weapon('Spada corta', '1d6', 'perforanti', 'ACC', 'Accurata, leggera')
      ],
      compArm: 'Armature leggere e medie, scudi',
      compArmi: 'Armi semplici e da guerra',
      lingue: 'Comune, Elfico, Silvano',
      equip: 'Arco lungo, 20 frecce, 2 spade corte, armatura di cuoio, dotazione da esploratore, corno da caccia, trappola da caccia',
      mo: 10,
      privilegi:
        'Nemico prescelto: bestie (vantaggio a seguirne le tracce e a ricordare informazioni su di loro). Esploratore nato: foreste (il gruppo non si perde e viaggia furtivo a passo normale). Elfo dei boschi: Scurovisione 18 m, Sensi acuti, Piede veloce, Maschera della natura.',
      pers: 'Si sente a disagio tra le mura di pietra e annusa l’aria prima di decidere.',
      ideali: 'Equilibrio: la foresta prende e restituisce, e chi la ferisce paga.',
      legami: 'Il suo lupo grigio, Cenere, è scomparso nella stessa notte in cui sono comparsi i boscaioli.',
      difetti: 'Giudica le persone dal modo in cui trattano gli animali.',
      storia:
        'Thalia ha vegliato per decenni sui confini del Bosco Antico. Ora strani segni di ascia segnano alberi millenari e lei ha deciso di scoprire chi li ha marcati.'
    },
    incipit:
      'All’alba, il Bosco Antico tace come non dovrebbe. Davanti a te, Thalia, una quercia millenaria porta un segno d’ascia fresco, a forma di occhio. A terra, impronte di stivali pesanti si mescolano a quelle, più leggere, di un lupo che riconosci: sono di Cenere. Dalla radura vicina sale un filo di fumo e si sentono voci rauche che ridono. Sopra di te, un corvo gracchia due volte e vola verso nord.',
    azioni: ['Seguo le impronte di Cenere', 'Mi avvicino furtiva alla radura col fumo', 'Osservo dove vola il corvo']
  },
  {
    id: 'ombra',
    titolo: 'Ombra Furtiva',
    origine: 'Ladro · Halfling',
    tratto: 'Fortunato e silenzioso: ritira gli 1 naturali e trova sempre una serratura da aprire.',
    ruolo: 'Furtività e inganno',
    avatar: AVATARS.ombra,
    pg: {
      nome: 'Pip Lestamano',
      razza: 'Halfling',
      lignaggio: 'Halfling piedelesto',
      classe: 'Ladro',
      background: 'Criminale',
      allineamento: 'Caotico neutrale',
      eta: '27 anni',
      aspetto: 'Halfling ricciuto dal sorriso disarmante, gilet pieno di tasche cucite all’interno e un pugnale nascosto in ogni stivale.',
      car: { FOR: 8, DES: 17, COS: 14, INT: 12, SAG: 10, CAR: 14 },
      ts: { DES: true, INT: true },
      ab: { acrobazia: 1, percezione: 1, rapidita: 2, indagare: 1, inganno: 1, furtivita: 2 },
      armatura: 'cuoio',
      scudo: false,
      velocita: '7,5 m',
      pfmax: 10,
      pf: 10,
      att: [
        weapon('Stocco', '1d8', 'perforanti', 'ACC', 'Accurata'),
        weapon('Arco corto', '1d6', 'perforanti', 'DES', 'Munizioni (24/96 m), a due mani', 'distanza'),
        weapon('Pugnale', '1d4', 'perforanti', 'ACC', 'Accurata, leggera, lancio (6/18 m)')
      ],
      compArm: 'Armature leggere',
      compArmi: 'Armi semplici, balestre a mano, spade lunghe, stocchi, spade corte',
      compStr: 'Arnesi da scasso, set da gioco (dadi)',
      lingue: 'Comune, Halfling, Gergo ladresco',
      equip: 'Stocco, arco corto, 20 frecce, 2 pugnali, armatura di cuoio, arnesi da scasso, dotazione da scassinatore, piede di porco, abiti scuri con cappuccio',
      mo: 15,
      privilegi:
        'Maestria: Furtività e Rapidità di Mano (competenza raddoppiata). Attacco furtivo: +1d6 danni una volta per turno con vantaggio o con un alleato accanto al bersaglio. Gergo ladresco. Halfling: Fortunato, Coraggioso, Agilità halfling, Furtività innata.',
      pers: 'Scherza sempre, soprattutto quando è nei guai.',
      ideali: 'Libertà: le catene, anche quelle d’oro, sono fatte per essere spezzate.',
      legami: 'Deve un favore pericoloso a Madama Vespa, capo della gilda dei ladri di Portocorvo.',
      difetti: 'Non resiste a un oggetto prezioso lasciato incustodito.',
      storia:
        'Cresciuto nei vicoli di Portocorvo, Pip ha imparato a contare le monete prima delle stelle. L’ultimo colpo è andato storto: la scatola che ha rubato contiene qualcosa che si muove.'
    },
    incipit:
      'Mezzanotte a Portocorvo. Sei appollaiato su un tetto bagnato, Pip, con la scatola rubata che batte piano contro il tuo fianco, come un cuore. Sotto di te, tre guardie con le lanterne perquisiscono il vicolo; una di loro grida il tuo nome. Dall’altra parte della strada, una finestra della Torre del Mercante è socchiusa e illuminata. E dalla scatola, una vocina sussurra: «Non lasciarmi a loro».',
    azioni: ['Salto verso la finestra socchiusa', 'Apro con cautela la scatola', 'Creo un diversivo per le guardie']
  },
  {
    id: 'oscuro',
    titolo: 'Stregone Oscuro',
    origine: 'Warlock · Tiefling',
    tratto: 'Patto infernale: scaglia esplosioni occulte e paga ogni potere con un segreto.',
    ruolo: 'Magia a distanza',
    avatar: AVATARS.oscuro,
    pg: {
      nome: 'Morwen Cenerospina',
      razza: 'Tiefling',
      classe: 'Warlock',
      sottoclasse: 'Patrono: l’Immondo',
      background: 'Ciarlatano',
      allineamento: 'Caotico neutrale',
      eta: '24 anni',
      aspetto: 'Tiefling dalla pelle color brace, corna ricurve ornate di anelli d’argento, occhi dorati senza pupille e una coda che tradisce ogni emozione.',
      car: { FOR: 8, DES: 13, COS: 14, INT: 11, SAG: 12, CAR: 17 },
      ts: { SAG: true, CAR: true },
      ab: { arcano: 1, intimidire: 1, inganno: 1, rapidita: 1 },
      armatura: 'cuoio',
      scudo: false,
      velocita: '9 m',
      pfmax: 10,
      pf: 10,
      att: [
        spell('Esplosione occulta', '1d10', 'forza', 'Trucchetto, attacco a distanza (36 m)'),
        weapon('Pugnale', '1d4', 'perforanti', 'ACC', 'Accurata, leggera, lancio (6/18 m)')
      ],
      trucchetti: 'Esplosione occulta, Illusione minore, Taumaturgia (razziale)',
      slot: slots(1, 'Maleficio, Mani brucianti (incantesimi conosciuti: slot del patto, si recuperano con un riposo breve)'),
      compArm: 'Armature leggere',
      compArmi: 'Armi semplici',
      compStr: 'Trucchi per il camuffamento, strumenti da falsario',
      lingue: 'Comune, Infernale',
      equip: 'Focus arcano (amuleto di ossidiana), 2 pugnali, armatura di cuoio, dotazione da studioso, libro di patti rilegato in pelle, abiti pregiati',
      mo: 15,
      privilegi:
        'Patrono ultraterreno: l’Immondo. Benedizione dell’oscuro: quando riduce a 0 PF una creatura ostile ottiene PF temporanei pari a CAR + livello. Magia del patto (1 slot di 1° livello, riposo breve). Tiefling: Scurovisione 18 m, Resistenza infernale (fuoco), Eredità infernale.',
      pers: 'Sorride quando dovrebbe avere paura, e viceversa.',
      ideali: 'Potere: chi esita viene divorato.',
      legami: 'Il suo patrono le ha promesso il nome della madre in cambio di sette anime… o di sette favori.',
      difetti: 'Non sa resistere a un patto vantaggioso, anche se puzza di zolfo.',
      storia:
        'Venditrice di finti amuleti nelle fiere, Morwen ne ha trovato uno vero. Quella notte una voce le ha offerto un potere autentico. Ha accettato senza leggere le clausole.'
    },
    incipit:
      'La fiera di Cenere d’Autunno è finita da ore, Morwen, ma il tuo amuleto di ossidiana non smette di scottare. Tra i carri vuoti, un tendone viola è rimasto in piedi; sull’insegna c’è scritto il tuo vero nome, quello che nessuno conosce. Dentro, una candela nera brucia senza consumarsi accanto a un contratto non firmato. Alle tue spalle, il guardiano della fiera alza la lanterna: «Ehi, tu! Qui non si può stare».',
    azioni: ['Entro nel tendone viola', 'Leggo il contratto senza toccarlo', 'Rispondo al guardiano con un sorriso']
  },
  {
    id: 'luce',
    titolo: 'Chierico della Luce',
    origine: 'Chierico · Umano',
    tratto: 'Fiamma sacra: guarisce gli alleati e acceca i nemici con la luce del suo dio.',
    ruolo: 'Cura e supporto',
    avatar: AVATARS.luce,
    pg: {
      nome: 'Aldric Solenne',
      razza: 'Umano',
      classe: 'Chierico',
      sottoclasse: 'Dominio della Luce',
      background: 'Accolito',
      allineamento: 'Legale buono',
      eta: '31 anni',
      aspetto: 'Umano dalle spalle larghe e dai capelli rasati, tunica bianca e oro sopra la corazza, un sole d’ottone appeso al collo.',
      car: { FOR: 14, DES: 11, COS: 15, INT: 9, SAG: 16, CAR: 13 },
      ts: { SAG: true, CAR: true },
      ab: { medicina: 1, persuasione: 1, intuizione: 1, religione: 1 },
      armatura: 'scaglie',
      scudo: true,
      velocita: '9 m',
      pfmax: 10,
      pf: 10,
      att: [
        weapon('Mazza', '1d6', 'contundenti', 'FOR', ''),
        weapon('Balestra leggera', '1d8', 'perforanti', 'DES', 'Munizioni (24/96 m), ricarica, a due mani', 'distanza')
      ],
      trucchetti: 'Fiamma sacra, Luce, Taumaturgia, Guida',
      slot: slots(2, 'Cura ferite, Benedizione, Parola guaritrice, Scudo della fede (preparati) · Dominio: Mani brucianti, Luminescenza'),
      compArm: 'Armature leggere e medie, armature pesanti, scudi',
      compArmi: 'Armi semplici',
      lingue: 'Comune, Celestiale, Nanico',
      equip: 'Mazza, balestra leggera, 20 quadrelli, corazza di scaglie, scudo con il sole, simbolo sacro, dotazione da sacerdote, 5 bastoncini d’incenso',
      mo: 15,
      privilegi:
        'Dominio della Luce: trucchetto Luce, Lampo protettivo (reazione: svantaggio all’attacco di un nemico visibile entro 9 m, SAG volte per riposo lungo). Incantesimi del dominio sempre preparati. Lancio di incantesimi divini (SAG).',
      pers: 'Saluta ogni alba con una preghiera e chiunque incontri con un sorriso.',
      ideali: 'Speranza: anche la notte più lunga finisce.',
      legami: 'Il suo tempio è stato profanato; il calice dell’alba è stato rubato.',
      difetti: 'Crede che ognuno meriti una seconda possibilità, anche chi non la merita.',
      storia:
        'Novizio nel Tempio dell’Alba, Aldric ha visto il sole spegnersi sull’altare la notte del furto. Il gran sacerdote lo ha mandato a riportare il calice prima del solstizio.'
    },
    incipit:
      'Il villaggio di Valpiana ti accoglie con le campane a lutto, Aldric. Al pozzo, una donna culla un ragazzo pallido come la cera: «Ha bevuto l’acqua stamattina», singhiozza. Il tuo sole d’ottone si scalda sul petto, come quando il male è vicino. Sul fondo del pozzo, qualcosa luccica come oro. Il capovillaggio, con le mani tremanti, ti chiede se il tuo dio può ancora fare miracoli.',
    azioni: ['Esamino il ragazzo e provo a curarlo', 'Guardo dentro il pozzo', 'Parlo con il capovillaggio']
  },
  {
    id: 'vette',
    titolo: 'Barbaro delle Vette',
    origine: 'Barbaro · Mezzorco',
    tratto: 'Furia della montagna: entra in ira, incassa i colpi e spacca tutto ciò che lo ostacola.',
    ruolo: 'Forza bruta',
    avatar: AVATARS.vette,
    pg: {
      nome: 'Grosh Spaccaroccia',
      razza: 'Mezzorco',
      classe: 'Barbaro',
      background: 'Forestiero',
      allineamento: 'Caotico buono',
      eta: '19 anni',
      aspetto: 'Mezzorco enorme dalla pelle grigio-verde, zanne cerchiate di ferro, pellicce di lupo bianco sulle spalle e cicatrici di ghiaccio sulle braccia.',
      car: { FOR: 17, DES: 13, COS: 15, INT: 8, SAG: 12, CAR: 10 },
      ts: { FOR: true, COS: true },
      ab: { percezione: 1, natura: 1, atletica: 1, sopravvivenza: 1, intimidire: 1 },
      armatura: 'barb',
      scudo: false,
      velocita: '9 m',
      pfmax: 14,
      pf: 14,
      att: [
        weapon('Ascia bipenne', '1d12', 'taglienti', 'FOR', 'Pesante, a due mani'),
        weapon('Giavellotto', '1d6', 'perforanti', 'FOR', 'Lancio (9/36 m)')
      ],
      compArm: 'Armature leggere e medie, scudi',
      compArmi: 'Armi semplici e da guerra',
      compStr: 'Flauto d’osso',
      lingue: 'Comune, Orchesco, Gigante',
      equip: 'Ascia bipenne, 4 giavellotti, dotazione da esploratore, pelliccia di lupo bianco, flauto d’osso, corda di canapa',
      mo: 10,
      privilegi:
        'Ira (2 al giorno): vantaggio alle prove e ai TS di Forza, +2 ai danni in mischia, resistenza ai danni contundenti, perforanti e taglienti. Difesa senza armatura (10 + DES + COS). Mezzorco: Scurovisione 18 m, Minaccioso, Tenacia implacabile, Attacchi selvaggi.',
      pers: 'Ride forte, mangia per tre e non dimentica mai un torto.',
      ideali: 'Onore: si combatte faccia a faccia, mai alle spalle.',
      legami: 'La sua tribù è stata sepolta da una valanga che non era naturale.',
      difetti: 'Quando perde la calma, non distingue amici e nemici.',
      storia:
        'Ultimo dei Denti di Ghiaccio, Grosh è sceso dalle vette per la prima volta. Ha giurato sullo spirito della montagna di trovare lo sciamano che ha scatenato la valanga.'
    },
    incipit:
      'La bufera ti spinge giù dal passo, Grosh, fino alle porte di legno di un rifugio di montagna. Dentro, una dozzina di viandanti tace di colpo quando entri, scrollandoti la neve dalle pellicce. Al bancone, un uomo incappucciato porta al collo un amuleto con il simbolo della tua tribù, spezzato a metà. Fuori, sopra l’ululato del vento, risuona un corno da guerra. E il pavimento trema.',
    azioni: ['Chiedo all’incappucciato dell’amuleto', 'Esco a vedere chi suona il corno', 'Mi preparo a combattere']
  },
  {
    id: 'bardo',
    titolo: 'Bardo Errante',
    origine: 'Bardo · Mezzelfo',
    tratto: 'Voce che incanta: ispira gli alleati, apre ogni porta con una canzone e sa un po’ di tutto.',
    ruolo: 'Fascino e ispirazione',
    avatar: AVATARS.bardo,
    pg: {
      nome: 'Lirio Cantavento',
      razza: 'Mezzelfo',
      classe: 'Bardo',
      background: 'Intrattenitore',
      allineamento: 'Neutrale buono',
      eta: '29 anni',
      aspetto: 'Mezzelfo elegante dal sorriso storto, cappello piumato verde smeraldo, mantello rattoppato con fili d’oro e un liuto inciso a forma di gabbiano.',
      car: { FOR: 8, DES: 15, COS: 14, INT: 10, SAG: 12, CAR: 17 },
      ts: { DES: true, CAR: true },
      ab: { intrattenere: 1, persuasione: 1, inganno: 1, intuizione: 1, percezione: 1, acrobazia: 1 },
      armatura: 'cuoio',
      scudo: false,
      velocita: '9 m',
      pfmax: 10,
      pf: 10,
      att: [
        weapon('Stocco', '1d8', 'perforanti', 'ACC', 'Accurata'),
        weapon('Pugnale', '1d4', 'perforanti', 'ACC', 'Accurata, leggera, lancio (6/18 m)')
      ],
      trucchetti: 'Beffa crudele, Luci danzanti',
      slot: slots(2, 'Parola guaritrice, Sussurri dissonanti, Charme su persone, Sonno (incantesimi conosciuti)'),
      compArm: 'Armature leggere',
      compArmi: 'Armi semplici, balestre a mano, spade lunghe, stocchi, spade corte',
      compStr: 'Liuto, flauto, tamburo',
      lingue: 'Comune, Elfico, Halfling',
      equip: 'Stocco, pugnale, armatura di cuoio, liuto, dotazione da intrattenitore, costume di scena, lettera d’amore mai consegnata',
      mo: 15,
      privilegi:
        'Ispirazione bardica (d6, CAR volte per riposo lungo): un alleato aggiunge il dado a una prova, un attacco o un TS. Lancio di incantesimi (CAR), focus: il liuto. Mezzelfo: Scurovisione 18 m, Retaggio fatato, Versatilità nelle abilità.',
      pers: 'Trasforma ogni disavventura in una ballata, possibilmente con sé stesso come eroe.',
      ideali: 'Bellezza: una storia ben raccontata vale più di un tesoro.',
      legami: 'Cerca la cantante a cui è indirizzata la lettera che porta sempre con sé.',
      difetti: 'Non sa tenere un segreto se rende la storia migliore.',
      storia:
        'Lirio ha suonato in ogni locanda tra il mare e le montagne. Una sera ha cantato una vecchia ninna nanna e un fantasma si è messo a piangere: da allora la canzone lo perseguita.'
    },
    incipit:
      'La Locanda del Gabbiano Ubriaco è piena come una botte, Lirio, e tutti aspettano te. Hai appena accordato il liuto quando la porta si spalanca: una donna in armatura nera getta sul bancone una borsa di monete e chiede chi conosce «la ninna nanna dell’annegata». Cala il silenzio. Nell’angolo, un vecchio marinaio fa segno di no con la testa, terrorizzato. E il tuo liuto, da solo, suona una nota.',
    azioni: ['Dico alla donna che conosco quella canzone', 'Parlo di nascosto con il vecchio marinaio', 'Comincio a suonare un’altra melodia per distrarre tutti']
  },
  {
    id: 'giurato',
    titolo: 'Paladino Giurato',
    origine: 'Paladino · Nano delle Colline',
    tratto: 'Giuramento di ferro: un muro d’acciaio che protegge i deboli e sente il male a distanza.',
    ruolo: 'Protezione e difesa',
    avatar: AVATARS.giurato,
    pg: {
      nome: 'Borin Elmofermo',
      razza: 'Nano',
      lignaggio: 'Nano delle colline',
      classe: 'Paladino',
      background: 'Soldato',
      allineamento: 'Legale buono',
      eta: '68 anni',
      aspetto: 'Nano tarchiato dalla barba rossa intrecciata in tre code, armatura lucidata ogni sera e un martello da guerra con il simbolo di un’incudine.',
      car: { FOR: 15, DES: 10, COS: 16, INT: 8, SAG: 13, CAR: 13 },
      ts: { SAG: true, CAR: true },
      ab: { intuizione: 1, persuasione: 1, atletica: 1, intimidire: 1 },
      armatura: 'cotta',
      scudo: true,
      velocita: '7,5 m',
      pfmax: 14,
      pf: 14,
      att: [
        weapon('Martello da guerra', '1d8', 'contundenti', 'FOR', 'Versatile (1d10)'),
        weapon('Giavellotto', '1d6', 'perforanti', 'FOR', 'Lancio (9/36 m)')
      ],
      compArm: 'Tutte le armature, scudi',
      compArmi: 'Armi semplici e da guerra, asce da battaglia, asce, martelli leggeri, martelli da guerra',
      compStr: 'Attrezzi da fabbro, set da gioco (dadi)',
      lingue: 'Comune, Nanico',
      equip: 'Martello da guerra, scudo con l’incudine, cotta di maglia, 5 giavellotti, simbolo sacro, dotazione da esploratore, insegne della Guardia del Forte',
      mo: 10,
      privilegi:
        'Percezione del divino (1 + CAR volte per riposo lungo): percepisce celestiali, immondi e non morti entro 18 m. Imposizione delle mani: riserva di 5 PF da donare al tocco. Nano delle colline: Scurovisione 18 m, Resilienza nanica, Robustezza nanica (+1 PF per livello), Esperto di pietre.',
      pers: 'Mantiene ogni promessa, anche quelle fatte da ubriaco.',
      ideali: 'Protezione: finché resta in piedi, nessun innocente cade.',
      legami: 'Ha giurato di riportare a casa i minatori scomparsi nelle Miniere di Fondoscuro.',
      difetti: 'Testardo come la roccia: non arretra nemmeno quando dovrebbe.',
      storia:
        'Veterano della Guardia del Forte, Borin ha pronunciato il giuramento davanti all’incudine sacra del suo clan. Le miniere sono state chiuse dopo il crollo, ma lui sente ancora qualcuno chiamare dal profondo.'
    },
    incipit:
      'L’ingresso delle Miniere di Fondoscuro è sbarrato da assi inchiodate in fretta, Borin. Sul legno qualcuno ha inciso un avvertimento in nanico: «Non scavate più a fondo». Il tuo simbolo sacro vibra: c’è qualcosa di non morto, laggiù. Accanto all’ingresso, una ragazzina con il casco da minatore del padre stringe una lanterna e ti fissa: «Lui è ancora vivo. L’ho sentito battere sulla roccia, stanotte».',
    azioni: ['Uso la Percezione del divino', 'Chiedo alla ragazzina cosa ha sentito', 'Rimuovo le assi ed entro nella miniera']
  }
];

Object.assign(C.Data, { ARCHETYPES });
})(window.Cronache);

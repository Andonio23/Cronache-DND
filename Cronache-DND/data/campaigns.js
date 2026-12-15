/* =====================================================================================
   CRONACHE — data/campaigns.js
   Libreria delle Storie Pronte (Fase 9, evoluzione delle Campagne Pronte della Fase 8): otto avventure complete
   multi-scena in italiano, due per tipologia (CAMPAIGN_CATEGORIES: oneshot, breve, lunga, episodica), da giocare
   scena dopo scena con il Narratore Fedele al Copione (js/ai/script.js) o in modalità «0 IA — Solo Libro».
   I testi sono adattamenti ORIGINALI scritti per Cronache: delle opere gratuite citate in inspiredBy riprendono
   solo lo spunto (premessa e struttura), non il testo. Regole e statistiche dei mostri vengono dal System
   Reference Document 5.1 (CC-BY-4.0, vedi data/bestiary.js).
   Ogni modulo: id, title, subtitle, author, inspiredBy, license, levelRange, tone (etichetta), toneId
   (Data.NARRATIVE_TONES), category (id di CAMPAIGN_CATEGORIES), synopsis (pubblica: la vede chi sceglie la
   storia nella Taverna) e scenes, dove ogni scena ha:
     id, title, readAloud (testo da leggere all'ingresso, pubblico quando viene narrato),
     dmNotes (segreti, indizi, prove e CD: SOLO per il Master), npcs [{ name, voice, attitude, knows }],
     advanceCondition + nextSceneId ('' = ultima scena), encounter (null oppure { map, mapName, foes:
     [{ name, key, n }] } con key = nome del bestiario SRD di data/bestiary.js), quickActions (3 azioni).
   Il copione resta sul dispositivo del Master: la partita salva una copia in game.scriptCampaign, che
   js/net/sync.js non spedisce mai (dei dati statici i dispositivi vedono solo la sinossi della Taverna).
   SCRIPT_RULES sono le regole della Modalità Copione Fedele (Regia Adattiva), IRON_RULES la «Regola Ferrea:
   0 Inventiva» (FIDELITY_MODES), SCRIPT_LIMITS i limiti usati da Core.cleanScriptCampaign, dall'importazione di
   un copione personale e dal caricamento di un PDF / libro (js/engine/pdf-importer.js).
   Nessun import/export: pubblica in window.Cronache.Data.
   ===================================================================================== */
(function (C) {
'use strict';

const SCRIPT_LIMITS = {
  SCENES_MAX: 12,
  TITLE_MAX: 120,
  SYNOPSIS_MAX: 1500,
  READ_MAX: 3000,
  NOTES_MAX: 3000,
  NPCS_MAX: 8,
  FOES_MAX: 6,
  ACTIONS_MAX: 3,
  CUSTOM_TEXT_MAX: 30000,
  CUSTOM_TEXT_MIN: 40,
  /* libro / PDF caricato dal Master (Fase 9) */
  CHAPTERS_MAX: 150 /* capitoli (= scene) di un libro */,
  CHAPTER_TEXT_MAX: 24000 /* oltre, il capitolo si divide in parti */,
  CHUNK_CHARS: 3500 /* blocchi del ripiego quando il libro non ha titoli riconoscibili */,
  BOOK_TEXT_MAX: 1500000 /* testo complessivo conservato */,
  PAGES_MAX: 2000,
  FILE_MB_MAX: 80,
  AI_CHAPTER_MAX: 12000 /* testo del capitolo attivo inviato all'IA (mai l'intero libro) */,
  INTRO_MAX: 1200 /* introduzione di un capitolo pubblicata in cronaca */,
  EXCERPT_MAX: 4000 /* brano selezionato pubblicato in cronaca */
};

/* tipologie delle Storie Pronte: id, etichetta, durata indicativa */
const CAMPAIGN_CATEGORIES = [
  ['oneshot', 'One-Shot', 'una serata di gioco'],
  ['breve', 'Campagna Breve', 'da due a quattro sessioni'],
  ['lunga', 'Campagna Lunga', 'più atti, molte sessioni'],
  ['episodica', 'Episodica', 'episodi autoconclusivi da un luogo base']
];

/* regia della campagna (game.cfg.fedelta): id, etichetta, spiegazione */
const FIDELITY_MODES = [
  ['libro', '0 IA — Solo Libro', 'Nessuna chiamata alle API, anche con una chiave salvata: guidi tu la partita con i capitoli, i pulsanti delle scene e il Regista Narrativo locale.'],
  ['ferrea', 'Regola Ferrea (0 Inventiva)', 'L’IA narra a temperatura bassa e riceve solo il testo del capitolo o della scena attiva, con il divieto assoluto di inventare.'],
  ['adattiva', 'Regia Adattiva', 'Modalità creativa standard: l’IA segue la storia e improvvisa i dettagli.']
];
const IRON_TEMPERATURE = 0.15;

const SCRIPT_RULES = `MODALITÀ COPIONE FEDELE (regole ferree, valgono più di ogni altra indicazione sulla trama)
Stai narrando un'avventura già scritta: il copione qui sotto è legge. Sei il Narratore fedele della storia, non il suo autore.
- Non inventare luoghi, PNG con un nome, oggetti magici, fazioni o svolte di trama fuori dal copione. Puoi aggiungere solo dettagli sensoriali, comparse senza nome e reazioni coerenti con la scena.
- Interpreta i PNG della scena corrente seguendo le loro schede (voce, atteggiamento, ciò che sanno): rivelano solo ciò che sanno, e solo quando i personaggi se lo guadagnano con domande, prove o scelte.
- Guida i giocatori attraverso gli indizi e le prove della scena corrente (CD indicate nelle note) senza risolvere nulla al posto loro. Se escono dal copione, riportali dentro la scena con conseguenze plausibili (Fail Forward), mai con un muro invisibile.
- Le NOTE SEGRETE DEL MASTER non vanno mai lette o citate: falle emergere solo attraverso ciò che i personaggi osservano, chiedono o tirano.
- Non conosci le scene future e non devi anticiparle: non descrivere luoghi o fatti che non sono nella scena corrente.
- Se scoppia lo SCONTRO PREVISTO, usa quei nemici con quei nomi (con i soliti tag di iniziativa e di attacco); non aggiungerne altri.
- Quando la CONDIZIONE PER AVANZARE è soddisfatta, scrivi dentro il blocco <regia> una riga con il solo tag [AVANZA_SCENA] e chiudi la narrazione con un breve passaggio verso ciò che viene dopo, senza descriverlo: il programma pubblica l'introduzione della scena successiva. Non scrivere mai [AVANZA_SCENA] fuori dalla regia e non usarlo prima che la condizione sia davvero soddisfatta.`;

/* Regola Ferrea (Fase 9): in fondo al system prompt, insieme al solo testo del capitolo / della scena attiva */
const IRON_RULES = `REGOLA FERREA: 0 INVENTIVA (prevale su ogni altra istruzione, anche sullo stile e sulla regia)
Il TESTO ATTIVO qui sotto (capitolo del libro o scena della storia) è l'unica fonte della verità. Hai il divieto assoluto di inventare PNG, luoghi, indizi, mostri, oggetti, nomi, numeri o trame che non siano scritti nel testo fornito.
- Narra soltanto ciò che il testo stabilisce, con parole tue ma senza aggiungere fatti. I dettagli sensoriali sono ammessi solo se non cambiano nulla di ciò che i personaggi possono scoprire.
- Se i giocatori chiedono o cercano qualcosa che il testo non prevede, rispondi che non trovano nulla di rilevante o che la risposta non è nota, e riporta l'attenzione su ciò che la scena offre davvero.
- I PNG dicono solo ciò che il testo attribuisce loro; un PNG senza nome nel testo resta senza nome. I mostri sono solo quelli scritti nel testo, con i nomi del testo.
- Le parti per il Master (segreti, CD, note) non si leggono né si citano: emergono solo con domande, prove e scelte dei personaggi.
- Non conosci gli altri capitoli o le altre scene e non li anticipi. Quando ciò che il testo attivo propone è concluso, scrivi [AVANZA_SCENA] dentro il blocco <regia> e chiudi senza descrivere ciò che viene dopo.
- Nel dubbio, non aggiungere: meglio una risposta breve e fedele che una risposta ricca e inventata.`;

/* ---------------------------------------------------------------- moduli */
const LICENSE = 'Testo originale di Cronache; regole e mostri dal SRD 5.1 (CC-BY-4.0)';
const AUTHOR = 'Cronache (adattamento originale in italiano)';
const CAMPAIGNS = [
  /* ======================================================= ONE-SHOT ======================================================= */
  {
    id: 'deliano',
    title: "La Tomba dell'Ordine Deliano",
    subtitle: 'Una serata per eroi alle prime armi',
    author: AUTHOR,
    inspiredBy: '«The Delian Tomb» di Matt Colville (avventura gratuita)',
    license: LICENSE,
    levelRange: '1',
    tone: 'Epico classico',
    toneId: 'epico',
    category: 'oneshot',
    synopsis:
      "A Pietralunga si festeggia il raccolto quando dalle siepi sbucano coboldi armati di lance e torce. Da dove vengono? Nel frutteto della vedova Ortensia la terra ha ceduto, scoprendo una scala di marmo che scende verso la tomba dimenticata dei cavalieri dell'Ordine Deliano. Qualcosa di freddo e affamato ha fatto il nido tra le loro ossa, e i coboldi gli portano tributi.",
    scenes: [
      {
        id: 'd1',
        title: 'Scena 1: La Festa del Raccolto',
        readAloud:
          "Le lanterne di carta oscillano tra i meli e la piazza di Pietralunga profuma di sidro caldo e pane alle noci. Un violinista sbaglia le note e nessuno ci fa caso: è la sera del raccolto, e anche i più tirchi offrono da bere. Poi un urlo spezza la musica. Dalle siepi del frutteto sbucano piccole figure squamose con lance e torce accese, e la prima bancarella prende fuoco. Un bambino resta immobile in mezzo alla piazza, con una mela in mano, mentre le creature corrono verso di lui.",
        dmNotes:
          "Quattro coboldi attaccano per rubare il carro delle provviste (sacchi di farina e un barile di sidro) e portarlo alla tomba come tributo. Il bambino è Lino, nipote della vedova Ortensia: salvarlo (Atletica CD 10 o un'azione per raggiungerlo) rende gli abitanti grati e la vedova pronta a parlare. Un coboldo catturato o ferito, interrogato (Intimidire CD 10, oppure Persuasione CD 12 in draconico), rivela solo «il grande bianco ha fame»: indica il frutteto. Indagare CD 10 sulle lance: punte di ferro antico con il simbolo di un sole a sette raggi, lo stemma dei Deliani (Storia CD 12 per riconoscerlo). Con un solo eroe riduci i coboldi a tre.",
        npcs: [
          { name: 'Ortensia Melagrana', voice: 'voce ferma da maestra di scuola, chiama tutti «ragazzo»', attitude: 'amico', knows: "Tre notti fa il suo frutteto è sprofondato: nella buca si vede una scala di marmo. Non l'ha detto a nessuno per paura che le confiscassero la terra." },
          { name: 'Mastro Gualtiero', voice: 'il sindaco, tondo e affannato, parla per proverbi', attitude: 'neutrale', knows: 'Offre 25 monete d’oro a chi scopre da dove vengono i coboldi e li ferma.' }
        ],
        advanceCondition: "I coboldi sono sconfitti o messi in fuga e i personaggi scoprono che vengono dal frutteto della vedova Ortensia, decidendo di andarci.",
        nextSceneId: 'd2',
        encounter: { map: 'strada', mapName: 'Piazza di Pietralunga', foes: [{ name: 'Coboldo', key: 'Coboldo', n: 4 }] },
        quickActions: ['Corro a proteggere il bambino', 'Affronto i coboldi con le torce', 'Cerco di spegnere la bancarella in fiamme']
      },
      {
        id: 'd2',
        title: 'Scena 2: La Voragine nel Frutteto',
        readAloud:
          "Nel frutteto della vedova gli alberi pendono verso un cratere largo come un carro. Le radici spezzate sporgono dalla terra come dita, e in fondo, dove la luce della luna non arriva, i gradini di una scala di marmo bianco scendono nel buio. L'aria che sale è fredda, troppo fredda per una notte di fine estate, e porta un odore di pietra bagnata e di pelo. Sul bordo della voragine qualcuno ha disegnato col gesso una freccia rivolta verso il basso.",
        dmNotes:
          "La freccia l'hanno tracciata i coboldi per orientarsi. La scala è viscida: scendere senza corda richiede una prova di Atletica o Acrobazia CD 10 (fallimento: 1d6 contundenti e rumore). In fondo, un cunicolo scavato di recente collega la scala alla tomba: è la tana di tre ratti giganti che i coboldi usano come cani da guardia; attaccano appena sentono rumore. Percezione CD 12: brina sulle pareti del cunicolo, sempre più spessa verso la tomba (indizio sul drago bianco). Sopravvivenza CD 11: impronte di coboldi e i segni di qualcosa di grosso trascinato, con lunghi graffi paralleli. Una lanterna lasciata dai coboldi illumina una porta di bronzo con il sole a sette raggi.",
        npcs: [],
        advanceCondition: "I personaggi superano il cunicolo dei ratti e raggiungono la porta di bronzo con il sole a sette raggi, all'ingresso della tomba.",
        nextSceneId: 'd3',
        encounter: { map: 'grotta', mapName: 'Cunicolo dei Ratti', foes: [{ name: 'Ratto gigante', key: 'Ratto gigante', n: 3 }] },
        quickActions: ['Lego una corda a un melo e scendo', 'Esamino la brina sulle pareti', 'Seguo le tracce trascinate']
      },
      {
        id: 'd3',
        title: 'Scena 3: Le Sale dei Cavalieri',
        readAloud:
          "Oltre la porta di bronzo si apre una sala lunga e silenziosa. Sei nicchie per lato custodiscono armature di cavalieri sedute su troni di pietra, le mani guantate strette attorno all'elsa di spade arrugginite. Sul pavimento un mosaico mostra un sole a sette raggi, e sotto ogni raggio è incisa una parola consumata dal tempo. In fondo alla sala una seconda porta, senza maniglia né serratura, porta tre incavi a forma di mano. Il vostro fiato si condensa in nuvolette.",
        dmNotes:
          "Le parole sotto i raggi sono le sette virtù deliane: Coraggio, Misericordia, Verità, Pazienza, Umiltà, Fede, Sacrificio. La porta si apre posando contemporaneamente le mani sui tre incavi mentre si pronunciano tre virtù che il personaggio ha davvero mostrato stasera (premia ciò che è successo in gioco: aver salvato Lino è Coraggio o Misericordia). Religione o Storia CD 12 per capire il meccanismo dalle iscrizioni. Se si prova a forzare la porta o si toccano le spade, tre delle armature si rivelano scheletri di cavalieri che si alzano per difendere la tomba; si fermano se qualcuno pronuncia ad alta voce il giuramento inciso sopra l'arco («La luce resta finché resta uno di noi»: Indagare CD 13 per leggerlo sotto la polvere). In una nicchia: una pozione di guarigione e il diario di Ser Alberico, ultimo cavaliere, che parla di un uovo bianco portato dal nord come trofeo.",
        npcs: [],
        advanceCondition: "La porta dalle tre mani è aperta (con le virtù o dopo aver sconfitto i guardiani) e i personaggi scendono verso la cripta.",
        nextSceneId: 'd4',
        encounter: { map: 'dungeon', mapName: 'Sala dei Cavalieri', foes: [{ name: 'Scheletro', key: 'Scheletro', n: 3 }] },
        quickActions: ['Leggo le parole sotto i raggi del mosaico', 'Appoggio la mano su un incavo della porta', 'Esamino le armature senza toccare le spade']
      },
      {
        id: 'd4',
        title: 'Scena 4: La Cripta del Drago Bianco',
        readAloud:
          "La scala a chiocciola sbuca in una cripta rotonda trasformata in una caverna di ghiaccio. Stalattiti bianche pendono dalla volta, e il sarcofago al centro è sepolto sotto un cumulo di monete, candelabri e sacchi di farina rubati. Due coboldi si inchinano davanti al cumulo, cantilenando. Poi il cumulo si muove. Una creatura grande come un cavallo solleva la testa cornuta, gli occhi azzurri come lame d'inverno, e il suo respiro copre la stanza di brina. Vi guarda, e sorride.",
        dmNotes:
          "È un drago bianco cucciolo, nato dall'uovo portato dal nord come trofeo da Ser Alberico e schiuso quando la terra ha ceduto e l'aria è entrata nella tomba. È vanitoso e affamato: parla un draconico stentato e un po' di comune, e si può convincere (Persuasione o Inganno CD 15) ad accettare un tributo più ricco altrove, guadagnando tempo. Combatte con morso e soffio gelido (una volta, linea di 4,5 m, TS Costituzione CD 12, 5d8 freddo dimezzati: con un solo eroe usa 3d8). I due coboldi fuggono se il drago scende sotto metà PF. Sotto il cumulo: 120 monete d'argento, 30 d'oro, lo scudo di Ser Alberico (scudo +1 con il sole a sette raggi) e il sarcofago intatto. Epilogo: Pietralunga è salva e Ortensia offre il frutteto come base agli eroi.",
        npcs: [
          { name: 'Brinascaglia', voice: 'sibilante e infantile, ripete «mio» e storpia le parole comuni', attitude: 'ostile', knows: 'Crede che la tomba e tutto ciò che contiene siano suoi; teme il fuoco e il sole a sette raggi dello scudo.' }
        ],
        advanceCondition: "Il drago è sconfitto, messo in fuga o convinto ad andarsene e i personaggi tornano in superficie: l'avventura è conclusa.",
        nextSceneId: '',
        encounter: { map: 'dungeon', mapName: 'Cripta di Ghiaccio', foes: [{ name: 'Brinascaglia', key: 'Drago bianco cucciolo', n: 1 }, { name: 'Coboldo', key: 'Coboldo', n: 2 }] },
        quickActions: ['Parlo al drago offrendogli un tributo', 'Mi preparo a colpire la creatura', 'Cerco lo scudo con il sole tra il tesoro']
      }
    ]
  },
  {
    id: 'miscela',
    title: 'Una Miscela Molto Potente',
    subtitle: 'Ratti, birra e alchimia in cantina',
    author: AUTHOR,
    inspiredBy: '«A Most Potent Brew» di Winghorn Press (OGL)',
    license: LICENSE,
    levelRange: '1',
    tone: 'Ironico da taverna',
    toneId: 'ironico',
    category: 'oneshot',
    synopsis:
      "Il birrificio della Botte Felice, a Borgo Luppolo, ha un problema: i ratti in cantina sono diventati grossi come cani e bevono la birra migliore. La mastra birraia Brunilde offre birra gratis a vita a chi li caccia. Ma da dove arriva la strana schiuma verde che cola tra le botti? Sotto le cantine qualcuno sta preparando una miscela davvero molto potente.",
    scenes: [
      {
        id: 'm1',
        title: 'Scena 1: Il Birrificio della Botte Felice',
        readAloud:
          "Il cortile della Botte Felice profuma di malto tostato e di luppolo fresco. Pile di barili, un mulo che dorme in piedi, garzoni che rotolano botti cantando a squarciagola. Dentro la sala di mescita, sotto un'insegna con una botte sorridente, la mastra birraia Brunilde sbatte sul bancone una coda di ratto lunga come un braccio. «Questa», dice, «l'ho trovata stamattina. E il ratto a cui apparteneva se n'è andato con le sue gambe, portandosi via mezza botte di Rossa di Luppolo.»",
        dmNotes:
          "Brunilde paga 10 monete d'oro a testa e offre «birra gratis a vita» (che intende sul serio). Racconta che da due settimane i ratti in cantina crescono a vista d'occhio e che tra le botti cola una schiuma verdastra che brilla al buio. Il garzone Tizio (Intuizione CD 12: nasconde qualcosa) ha venduto le chiavi della cantina a un vecchio dalla barba bruciacchiata, in cambio di tre monete d'oro: lo confessa con Persuasione CD 11 o se minacciato. Indagare CD 10 sulla coda: è macchiata di verde e odora di menta e zolfo (Arcano CD 12: residuo di una pozione di crescita fatta male). Brunilde presta lanterne, un bastone da birraio e una bottiglia di grappa «per le ferite».",
        npcs: [
          { name: 'Brunilde', voice: 'tonante, ride forte e batte il pugno sul bancone', attitude: 'amico', knows: 'I ratti sono cresciuti da due settimane; la schiuma verde cola dal muro in fondo alla cantina, vicino alla botte più vecchia.' },
          { name: 'Tizio', voice: 'garzone lentigginoso, risponde con altre domande', attitude: 'diffidente', knows: 'Ha venduto le chiavi della cantina a un vecchio dalla barba bruciacchiata che puzzava di zolfo.' }
        ],
        advanceCondition: "I personaggi accettano l'incarico di Brunilde e scendono nella cantina delle botti.",
        nextSceneId: 'm2',
        encounter: null,
        quickActions: ['Accetto l’incarico e chiedo dei dettagli', 'Esamino la coda del ratto', 'Tengo d’occhio il garzone nervoso']
      },
      {
        id: 'm2',
        title: 'Scena 2: La Cantina delle Botti',
        readAloud:
          "La scala di legno scricchiola sotto i vostri passi. La cantina è un labirinto di volte basse e botti impilate fino al soffitto, e la luce delle lanterne fa brillare chiazze di schiuma verde sul pavimento. Da qualche parte un rubinetto gocciola. Poi le gocce si fermano, sostituite da un rumore di unghie sulla pietra, e da dietro una fila di barili sbucano occhi rossi, troppi e troppo in alto per essere quelli di un ratto normale.",
        dmNotes:
          "Quattro ratti giganti, ubriachi di birra e di pozione: hanno svantaggio al primo attacco ma un PF in più ciascuno. Una botte colpita (CA 10, 5 PF) si sfonda e allaga il corridoio: il terreno diventa difficile. Dopo lo scontro, Percezione CD 12: la schiuma verde cola da una crepa del muro in fondo, dietro la Botte della Nonna, la più vecchia della cantina. Spostare la botte (Atletica CD 12, o tre persone insieme) rivela una porticina di ferro aperta di recente; Indagare CD 10: impronte di stivali da uomo e piccole bruciature sul pavimento. Brunilde, se chiamata, giura che quella porta non l'aveva mai vista.",
        npcs: [],
        advanceCondition: "I ratti della cantina sono sconfitti e i personaggi trovano la porticina dietro la Botte della Nonna, decidendo di attraversarla.",
        nextSceneId: 'm3',
        encounter: { map: 'dungeon', mapName: 'Cantina della Botte Felice', foes: [{ name: 'Ratto gigante', key: 'Ratto gigante', n: 4 }] },
        quickActions: ['Affronto i ratti con la lanterna alta', 'Faccio rotolare una botte contro di loro', 'Seguo la scia di schiuma verde']
      },
      {
        id: 'm3',
        title: 'Scena 3: Il Cunicolo Dimenticato',
        readAloud:
          "Oltre la porticina un vecchio cunicolo di contrabbandieri scende nel buio, con le pareti di mattoni coperte di muschio. La schiuma verde scorre al centro come un ruscello, gorgogliando piano, e in alcuni punti ha corroso la pietra. L'aria sa di menta e uova marce. Più avanti il cunicolo si allarga in una saletta dove un tempo i contrabbandieri nascondevano i barili: ora sul pavimento c'è una pozza grigia e lucida che sembra quasi respirare.",
        dmNotes:
          "La pozza è una melma grigia nutrita dagli scarti alchemici: aspetta immobile (Percezione CD 13 per accorgersi che è viva prima di calpestarla) e corrode il metallo che la colpisce. Due ratti giganti fanno la guardia ai suoi margini e attaccano chi arriva. Dopo lo scontro, su una mensola: un taccuino di Mastro Quercio con ricette sbagliate («Crescita rapida, prova 14: i topi apprezzano») e un biglietto: «Domani la versione finale. Il Gran Concorso di Borgo Luppolo è mio». Indagare CD 11: Quercio vuole versare la pozione nelle botti dei rivali al concorso della birra di domani. Il cunicolo prosegue verso una porta da cui escono luce verde e il rumore di un mantice.",
        npcs: [],
        advanceCondition: "I personaggi superano la saletta della melma e capiscono che il responsabile è l'alchimista Mastro Quercio, raggiungendo la porta del suo laboratorio.",
        nextSceneId: 'm4',
        encounter: { map: 'grotta', mapName: 'Cunicolo dei Contrabbandieri', foes: [{ name: 'Melma grigia', key: 'Melma grigia', n: 1 }, { name: 'Ratto gigante', key: 'Ratto gigante', n: 2 }] },
        quickActions: ['Tasto la pozza grigia con un bastone', 'Leggo il taccuino sulla mensola', 'Avanzo verso la luce verde']
      },
      {
        id: 'm4',
        title: 'Scena 4: Il Laboratorio di Mastro Quercio',
        readAloud:
          "Il laboratorio è una vecchia cisterna piena di alambicchi, storte e tubi di rame che fischiano. Un pentolone grande come una vasca ribolle di liquido verde, e accanto un vecchio dalla barba bruciacchiata pesta qualcosa in un mortaio, canticchiando. Dietro di lui, appesa al soffitto in una ragnatela spessa come una vela, una creatura con otto zampe e un addome grosso come una botte ondeggia piano, guardandovi con otto occhi lucidi. Il vecchio si volta: «Clienti? No. Intrusi! Pallina, tesoro, abbiamo ospiti.»",
        dmNotes:
          "Mastro Quercio non è malvagio, solo invidioso: il suo birrificio è fallito e vuole vincere il Gran Concorso sabotando i rivali con la pozione di crescita (i clienti diventerebbero giganti per un'ora, con danni enormi alle taverne). Pallina è un ragno gigante che lui ha fatto crescere da un ragnetto da compagnia: attacca se Quercio lo ordina o se viene minacciata. Quercio si arrende sotto metà PF o se convinto (Persuasione CD 13; CD 10 se qualcuno assaggia la sua birra e la loda sinceramente). Rovesciare il pentolone (Atletica CD 12) distrugge la pozione ma crea una nube: TS Costituzione CD 11 o si cresce di taglia per un minuto (vantaggio alla Forza, svantaggio alla Destrezza). Ricompensa: tre pozioni di ingrandimento ben riuscite e, da Brunilde, birra gratis a vita. Se Quercio si redime, Brunilde lo assume.",
        npcs: [
          { name: 'Mastro Quercio', voice: 'acuta e distratta, parla con le pozioni come fossero gatti', attitude: 'diffidente', knows: 'Vuole versare la pozione di crescita nelle botti dei rivali al Gran Concorso di domani; la ricetta giusta è nel quaderno rosso sotto il pentolone.' }
        ],
        advanceCondition: "Mastro Quercio è fermato (sconfitto, arreso o convinto) e la pozione è distrutta o sequestrata: l'avventura è conclusa.",
        nextSceneId: '',
        encounter: { map: 'dungeon', mapName: 'Laboratorio nella Cisterna', foes: [{ name: 'Pallina', key: 'Ragno gigante', n: 1 }] },
        quickActions: ['Provo a convincere Quercio a fermarsi', 'Tengo a bada il ragno gigante', 'Cerco di rovesciare il pentolone']
      }
    ]
  },
  /* ======================================================= CAMPAGNE BREVI ======================================================= */
  {
    id: 'pecora',
    title: 'La Caccia alla Pecora Selvaggia',
    subtitle: 'Un mago trasformato, un apprendista ambizioso e la luna piena',
    author: AUTHOR,
    inspiredBy: '«A Wild Sheep Chase» e «The Wolves of Welton» di Winghorn Press (OGL)',
    license: LICENSE,
    levelRange: '2–4',
    tone: 'Ironico da taverna',
    toneId: 'ironico',
    category: 'breve',
    synopsis:
      "Una pecora entra nella locanda, sale sul tavolo e vi parla. È il mago Ermelindo Splendifiori, trasformato dal suo apprendista Gavino Torvo che vuole la sua torre e i suoi libri. Per riportarlo umano bisogna attraversare la valle di Vallebruna, dove i lupi sono troppi e una notte di luna piena nasconde un segreto, e poi espugnare la torre del mago prima che Gavino ne apra il grimorio proibito.",
    scenes: [
      {
        id: 'w1',
        title: 'Scena 1: Una Pecora alla Locanda',
        readAloud:
          "La Locanda del Corno Storto è piena di mercanti e di fumo di pipa quando la porta si spalanca di colpo. Entra una pecora. Una pecora bianca, spettinata, con un nastro azzurro al collo, che attraversa la sala, salta su una sedia e da lì sul vostro tavolo, rovesciando i boccali. Vi fissa con due occhi incredibilmente intelligenti. Poi dalla sua bocca esce una vocina sottile: «Vi prego. Non ho molto tempo. Mi stanno inseguendo.» Fuori, nel cortile, qualcuno fischia e dei cani abbaiano, sempre più vicini.",
        dmNotes:
          "La pecora è Ermelindo Splendifiori, mago anziano trasformato con una bacchetta di metamorfosi dal suo apprendista Gavino Torvo; parla grazie a un anello che porta incastrato nel nastro e che le concede poche frasi per volta. Dietro di lei arrivano due cani intermittenti al servizio di Gavino (scompaiono e ricompaiono a pochi metri) e un bandito che li guida con un fischietto d'argento: vogliono riportare la pecora alla torre. Se i cani vengono sconfitti, il bandito fugge; catturato, rivela (Intimidire CD 12) che Gavino paga bene e che la torre è oltre Vallebruna. Ermelindo promette 200 monete d'oro e un oggetto magico della sua collezione. Il fischietto d'argento, usato, fa esitare i cani intermittenti per un round.",
        npcs: [
          { name: 'Ermelindo Splendifiori', voice: 'vocina sottile e pomposa, sospira «che indignità» e bela quando si agita', attitude: 'amico', knows: "Gavino gli ha rubato la bacchetta di metamorfosi; solo la stessa bacchetta o un incantesimo potente possono annullare la trasformazione. La torre è oltre Vallebruna, a due giorni di cammino." },
          { name: 'Rocco il locandiere', voice: 'pratico e brontolone, conta sempre i danni a voce alta', attitude: 'neutrale', knows: 'A Vallebruna i lupi sono aumentati da un mese e la gente non esce più di notte.' }
        ],
        advanceCondition: "Gli inseguitori di Gavino sono sconfitti o messi in fuga e i personaggi accettano di accompagnare Ermelindo verso la sua torre passando per Vallebruna.",
        nextSceneId: 'w2',
        encounter: { map: 'taverna', mapName: 'Locanda del Corno Storto', foes: [{ name: 'Cane intermittente', key: 'Cane intermittente', n: 2 }, { name: 'Bandito', key: 'Bandito', n: 1 }] },
        quickActions: ['Chiedo alla pecora chi è davvero', 'Sbarro la porta della locanda', 'Mi preparo ad affrontare i cani']
      },
      {
        id: 'w2',
        title: 'Scena 2: La Strada per Vallebruna',
        readAloud:
          "La strada sale tra boschi di castagni e prati in pendenza. Ermelindo trotterella davanti a tutti, fermandosi ogni tanto a brucare per poi scusarsi, imbarazzato. Al tramonto del secondo giorno la valle si apre sotto di voi: un villaggio di case di legno attorno a un mulino, recinti vuoti, campi abbandonati a metà raccolto. Dal bosco, alle vostre spalle, sale un ululato. Poi un altro, più vicino. Poi un terzo, davanti a voi, tra voi e il villaggio.",
        dmNotes:
          "Tre lupi affamati circondano il gruppo: sono attratti dalla pecora, che è il loro bersaglio preferito (Ermelindo urla e si nasconde dietro il personaggio più robusto). Sopravvivenza CD 12 dopo lo scontro: sono lupi normali, ma qualcuno li ha spinti verso la valle; fra le loro tracce c'è un'impronta enorme, a metà tra un piede umano e una zampa. Sulla strada, una sentinella del villaggio, Nina, osserva il combattimento da un albero: scende solo se il gruppo ha difeso la pecora («chi difende una pecora non può essere cattivo»). Racconta che da un mese un lupo grande come un orso uccide il bestiame nelle notti di luna, e che domani sarà luna piena.",
        npcs: [
          { name: 'Nina', voice: 'ragazza svelta e sospettosa, parla a scatti e tiene sempre l’arco teso', attitude: 'diffidente', knows: "Da un mese una bestia enorme uccide il bestiame nelle notti di luna; il villaggio sospetta di uno straniero arrivato in primavera, il pastore Corrado." }
        ],
        advanceCondition: "I lupi sono sconfitti o allontanati e i personaggi arrivano a Vallebruna sapendo della bestia che caccia nelle notti di luna.",
        nextSceneId: 'w3',
        encounter: { map: 'strada', mapName: 'Strada di Vallebruna', foes: [{ name: 'Lupo', key: 'Lupo', n: 3 }] },
        quickActions: ['Proteggo Ermelindo dai lupi', 'Studio le tracce dopo lo scontro', 'Chiamo la sentinella sull’albero']
      },
      {
        id: 'w3',
        title: 'Scena 3: Luna Piena su Vallebruna',
        readAloud:
          "Vallebruna vi accoglie con porte sbarrate e sguardi dalle finestre. Nella piazza del mulino un gruppo di contadini armati di forconi discute ad alta voce attorno a un uomo legato a un palo: un pastore alto e magro, con il viso tumefatto. «È lui la bestia!», grida qualcuno. «Stanotte c'è la luna piena, e domani non ci sarà più nessun lupo!» Il sole sta tramontando dietro le montagne, e la luna sorge già, enorme e arancione, sopra il bosco.",
        dmNotes:
          "Il pastore Corrado è innocente: è solo straniero e solitario. Il vero lupo mannaro è il mugnaio Bernardo, rispettato capo del villaggio, morso un mese fa da una bestia nei boschi e terrorizzato dal proprio segreto: è lui che aizza i contadini contro Corrado. Indizi: Bernardo ha una benda fresca sulla mano (Percezione CD 12), evita gli oggetti d'argento (Intuizione CD 13 se gli si porge una moneta d'argento) e nel mulino ci sono catene spezzate dall'interno (Indagare CD 11). A mezzanotte Bernardo si trasforma e attacca la piazza. Il lupo mannaro è resistente alle armi non d'argento: il fischietto d'argento dei cani, Nina (due frecce con punta d'argento) o le posate della locanda possono servire. Con un solo eroe Bernardo ha 40 PF. Se Bernardo viene sconfitto senza ucciderlo e tenuto incatenato fino all'alba, si può cercare una cura (Ermelindo, tornato umano, saprà dove).",
        npcs: [
          { name: 'Bernardo il mugnaio', voice: 'profonda e rassicurante, ma si gratta di continuo la mano bendata', attitude: 'diffidente', knows: 'Un mese fa una bestia lo ha morso nei boschi; da allora si risveglia nel mulino con il sangue sulle mani e non ricorda nulla.' },
          { name: 'Corrado il pastore', voice: 'mite e stanco, accento del nord', attitude: 'neutrale', knows: 'Ha visto il lupo enorme entrare nel mulino all’alba, la settimana scorsa, ma nessuno gli ha creduto.' }
        ],
        advanceCondition: "La bestia di Vallebruna è smascherata e fermata (sconfitta o incatenata fino all'alba) e il gruppo riparte verso la torre di Ermelindo.",
        nextSceneId: 'w4',
        encounter: { map: 'strada', mapName: 'Piazza del Mulino', foes: [{ name: 'Bernardo il mugnaio', key: 'Lupo mannaro', n: 1 }] },
        quickActions: ['Difendo il pastore legato al palo', 'Osservo il mugnaio con attenzione', 'Cerco oggetti d’argento nel villaggio']
      },
      {
        id: 'w4',
        title: 'Scena 4: La Torre di Splendifiori',
        readAloud:
          "La torre di Ermelindo sorge su uno sperone di roccia sopra un lago scuro: sottile, storta, con il tetto a punta coperto di tegole blu che brillano anche senza sole. Il portone è aperto. Nell'atrio, tappeti arrotolati, quadri staccati dalle pareti e casse piene di libri pronte per essere portate via. Al centro della sala, ritta accanto alla scala a chiocciola, un'armatura completa decorata con stelle d'argento gira lentamente l'elmo verso di voi. «La mia armatura da cerimonia», bela Ermelindo. «L'ha incantata. Che maleducato.»",
        dmNotes:
          "Gavino ha incantato l'armatura da cerimonia come guardiana e ha lasciato nell'atrio un cane intermittente. L'armatura animata si ferma se qualcuno pronuncia la parola d'ordine originale di Ermelindo, che la pecora ha dimenticato per lo spavento: si recupera con una prova di Intelligenza CD 12 aiutando Ermelindo a ricordare («qualcosa di dolce… meringa!»). Nelle casse: i libri di Ermelindo, che Gavino vuole vendere a un mercante di Torrelama (una lettera sul tavolo lo prova). Indagare CD 12: dal piano di sopra arrivano canti in una lingua antica; Arcano CD 13: Gavino sta cercando di aprire il Grimorio di Velluto, un libro proibito che Ermelindo teneva sigillato. Il tempo stringe.",
        npcs: [],
        advanceCondition: "I guardiani dell'atrio sono fermati e i personaggi salgono la scala verso il laboratorio in cima alla torre.",
        nextSceneId: 'w5',
        encounter: { map: 'dungeon', mapName: 'Atrio della Torre', foes: [{ name: 'Armatura animata', key: 'Armatura animata', n: 1 }, { name: 'Cane intermittente', key: 'Cane intermittente', n: 1 }] },
        quickActions: ['Aiuto Ermelindo a ricordare la parola d’ordine', 'Affronto l’armatura animata', 'Leggo la lettera sul tavolo']
      },
      {
        id: 'w5',
        title: 'Scena 5: Il Grimorio di Velluto',
        readAloud:
          "In cima alla scala il laboratorio è un vortice di luce viola. Libri e ampolle girano nell'aria come foglie in un temporale, e al centro, chino su un leggio, un giovane con una tunica troppo grande per lui legge ad alta voce da un libro rilegato in velluto nero. La bacchetta di metamorfosi gli spunta dalla cintura. Alza gli occhi, vede la pecora e ride. «Maestro! Siete venuto ad assistere? Tra poco questo libro mi renderà più grande di quanto voi siate mai stato.» Le pagine del grimorio cominciano a girare da sole.",
        dmNotes:
          "Gavino Torvo (statistiche da spia) combatte con la bacchetta di metamorfosi (una carica: TS Saggezza CD 13 o un bersaglio diventa una pecora per un minuto, senza poter attaccare) e un pugnale. Ogni round in cui nessuno lo interrompe legge un'altra pagina: al terzo round il grimorio evoca due ombre dal vortice (aggiungile allo scontro). Interrompere la lettura richiede di colpirlo o di strappargli il libro (Atletica o Rapidità di mano contrapposta). Gavino è insicuro: Intuizione CD 12 rivela che vuole solo essere riconosciuto; Persuasione CD 15 (CD 12 se Ermelindo ammette di averlo trascurato) lo convince ad arrendersi. Con la bacchetta, Ermelindo torna umano e mantiene le promesse (200 monete d'oro e un anello di protezione). Il Grimorio di Velluto va risigillato: Ermelindo chiede ai personaggi di portarlo al suo ordine, aggancio per una nuova avventura.",
        npcs: [
          { name: 'Gavino Torvo', voice: 'giovane, nervoso, alterna arroganza e suppliche', attitude: 'ostile', knows: 'Il grimorio gli promette potere a ogni pagina; non sa che le ombre evocate obbediscono al libro, non a lui.' }
        ],
        advanceCondition: "Gavino è fermato, la bacchetta è recuperata ed Ermelindo torna umano: l'avventura è conclusa.",
        nextSceneId: '',
        encounter: { map: 'dungeon', mapName: 'Laboratorio di Splendifiori', foes: [{ name: 'Gavino Torvo', key: 'Spia', n: 1 }] },
        quickActions: ['Provo a strappargli il grimorio', 'Parlo a Gavino del suo maestro', 'Afferro la bacchetta alla sua cintura']
      }
    ]
  },
  {
    id: 'caveau',
    title: 'Il Caveau del Maestro',
    subtitle: 'Un tesoro sigillato da cinquant’anni e chi lo vuole prima di voi',
    author: AUTHOR,
    inspiredBy: '«The Master’s Vault» di Roll20 (OGL, avventura gratuita)',
    license: LICENSE,
    levelRange: '1–3',
    tone: 'Epico classico',
    toneId: 'epico',
    category: 'breve',
    synopsis:
      "Cinquant'anni fa il maestro artefice Aldebrando Ferraluce sigillò il suo caveau tra le Colline delle Cornacchie e scomparve. Ora la Gilda degli Artefici ha trovato la chiave e cerca avventurieri per aprirlo prima che lo facciano i Mantelli Grigi, una banda di cacciatori di reliquie. Dentro aspettano porte che fanno domande, automi che non dimenticano gli ordini e un ultimo segreto del maestro.",
    scenes: [
      {
        id: 'v1',
        title: "Scena 1: L'Incarico della Gilda",
        readAloud:
          "La sala della Gilda degli Artefici di Portacalce sembra il ventre di un orologio: ingranaggi alle pareti, pendoli che battono ore diverse, un soffitto di vetro da cui piove luce color rame. Dietro una scrivania coperta di progetti, la gildamastra Ilaria Brunovento vi porge una chiave lunga come un avambraccio, fatta di sette anelli che girano l'uno dentro l'altro. «È la chiave del caveau di Aldebrando Ferraluce», dice. «L'abbiamo trovata tre giorni fa. Ieri notte qualcuno ha cercato di rubarla. Partite stanotte.»",
        dmNotes:
          "Ilaria offre 50 monete d'oro a testa e la scelta di un oggetto dal caveau, purché i progetti di Aldebrando tornino alla Gilda. La chiave ha sette anelli con sette simboli (martello, ingranaggio, fiamma, occhio, ponte, campana, stella): servono nella Scena 3. Il ladro di ieri notte ha lasciato un mantello grigio con il ricamo di una civetta (Storia o Indagare CD 12: i Mantelli Grigi, cacciatori di reliquie guidati da Selvaggia Corvi). L'archivista della Gilda, il vecchio Fausto, conosceva Aldebrando da ragazzo: ricorda che «il maestro diceva sempre che un buon artefice si riconosce da ciò che ripara, non da ciò che costruisce» (frase utile per la porta della Scena 3). Il caveau è a un giorno di cammino, nella Gola delle Cornacchie.",
        npcs: [
          { name: 'Ilaria Brunovento', voice: 'precisa e rapida, tamburella le dita come un metronomo', attitude: 'amico', knows: 'La chiave apre il caveau nella Gola delle Cornacchie; i Mantelli Grigi hanno già provato a rubarla.' },
          { name: 'Fausto l’archivista', voice: 'lento, si perde nei ricordi, chiama Aldebrando «il ragazzo»', attitude: 'amico', knows: 'Aldebrando diceva: «Un buon artefice si riconosce da ciò che ripara, non da ciò che costruisce».' }
        ],
        advanceCondition: "I personaggi accettano l'incarico, ricevono la chiave dai sette anelli e partono verso la Gola delle Cornacchie.",
        nextSceneId: 'v2',
        encounter: null,
        quickActions: ['Esamino i sette anelli della chiave', 'Chiedo a Fausto del maestro Aldebrando', 'Studio il mantello grigio del ladro']
      },
      {
        id: 'v2',
        title: 'Scena 2: La Gola delle Cornacchie',
        readAloud:
          "La strada si infila tra due pareti di roccia rossa, e centinaia di cornacchie gracchiano dai cespugli spinosi come se commentassero il vostro passaggio. A metà della gola un carro rovesciato blocca il sentiero, con una ruota che gira ancora piano. Accanto al carro un uomo giace a terra, immobile, con un mantello grigio sulle spalle. All'improvviso le cornacchie tacciono tutte insieme, e nel silenzio sentite chiaramente il cigolio di una balestra che viene caricata sopra le vostre teste.",
        dmNotes:
          "È un'imboscata dei Mantelli Grigi: l'uomo a terra finge (Intuizione CD 12), altri due banditi sono appostati sulle rocce (Percezione CD 13 per vederli prima: chi fallisce è sorpreso). Vogliono la chiave, non uccidere: se il gruppo consegna la chiave lasciano andare tutti (ma senza chiave il caveau resta chiuso, e la Gilda non pagherà). Un bandito catturato rivela (Intimidire o Persuasione CD 12) che Selvaggia Corvi è già al caveau con il resto della banda e che ha un modo per aprire la porta senza chiave: «la ragazza ha un orecchio per le serrature». Sul carro: corde, picconi e una mappa del caveau incompleta con tre sale segnate (porta, sala degli automi, cuore).",
        npcs: [],
        advanceCondition: "L'imboscata è sventata senza perdere la chiave e i personaggi raggiungono l'ingresso del caveau.",
        nextSceneId: 'v3',
        encounter: { map: 'strada', mapName: 'Gola delle Cornacchie', foes: [{ name: 'Mantello Grigio', key: 'Bandito', n: 3 }] },
        quickActions: ['Mi avvicino all’uomo a terra con cautela', 'Scruto le rocce sopra la gola', 'Nascondo la chiave sotto il mantello']
      },
      {
        id: 'v3',
        title: 'Scena 3: La Porta dei Sette Sigilli',
        readAloud:
          "Il caveau è scavato nella parete della gola: una facciata di bronzo verde coperta di rampicanti, con una porta rotonda alta il doppio di un uomo. Sette sigilli circondano la serratura, e al centro un volto di metallo apre gli occhi di vetro quando vi avvicinate. Parla con una voce di campane: «Chi bussa alla casa del maestro? Rispondete, e scegliete bene: ciò che costruisce, o ciò che ripara?» Dal buio di una caverna laterale arriva un battito d'ali, poi un altro, sempre più numerosi.",
        dmNotes:
          "Il volto di bronzo pone una domanda: la risposta giusta è «ciò che ripara» (la frase di Fausto; Intuizione CD 13 per arrivarci da soli guardando i sigilli, che mostrano oggetti rotti e poi aggiustati). Poi chiede di girare gli anelli della chiave nell'ordine della vita di un oggetto: fiamma, martello, ingranaggio, campana, ponte, occhio, stella (Indagare CD 12 sui bassorilievi della porta per ricostruirlo; ogni errore fa scattare una scarica: 1d6 fulmine a chi tiene la chiave). Il battito d'ali sono due pipistrelli giganti disturbati dai Mantelli Grigi passati poco prima: attaccano la luce. Percezione CD 11: segni di scalpello attorno alla serratura e un grimaldello spezzato (Selvaggia ha provato e fallito, poi è entrata da una crepa nella roccia, più in alto).",
        npcs: [
          { name: 'Il Volto di Bronzo', voice: 'voce di campane, solenne, ripete le domande senza spazientirsi', attitude: 'neutrale', knows: 'La porta si apre con la risposta «ciò che ripara» e con gli anelli nell’ordine fiamma, martello, ingranaggio, campana, ponte, occhio, stella.' }
        ],
        advanceCondition: "La porta dei sette sigilli è aperta e i personaggi entrano nel caveau.",
        nextSceneId: 'v4',
        encounter: { map: 'grotta', mapName: 'Ingresso del Caveau', foes: [{ name: 'Pipistrello gigante', key: 'Pipistrello gigante', n: 2 }] },
        quickActions: ['Rispondo alla domanda del Volto di Bronzo', 'Studio i bassorilievi dei sigilli', 'Copro le lanterne per non attirare i pipistrelli']
      },
      {
        id: 'v4',
        title: 'Scena 4: La Sala degli Automi',
        readAloud:
          "Oltre la porta, una galleria illuminata da lampade che si accendono da sole al vostro passaggio porta in una sala circolare piena di banchi da lavoro. Ovunque ci sono creature di metallo incompiute: uccelli senza ali, cani senza zampe, un drago di rame grande come un gatto. Al centro, due armature giganti con un ingranaggio al posto del cuore si raddrizzano scricchiolando. Sul pavimento, accanto a loro, un uomo con il mantello grigio non si muove più. Una voce registrata, stanca, riempie la sala: «Solo chi ha le mani di un artefice prosegue.»",
        dmNotes:
          "Le due armature animate attaccano chiunque non abbia «le mani di un artefice»: si fermano per un round se qualcuno ripara davanti a loro uno degli automi incompiuti (prova con attrezzi da artigiano o Destrezza CD 13; anche un'azione di Aiuto conta). Riparare il piccolo drago di rame (Intelligenza CD 14) lo risveglia: diventa un alleato fedele (attacco +3, 1d4) e conosce la strada per il cuore del caveau. Il Mantello Grigio morto aveva una lettera di Selvaggia: «Gli automi non ci fermeranno. Il cuore è mio.» Selvaggia è passata con gli altri due compagni da un condotto di ventilazione: Percezione CD 12 per notare le impronte sulle pareti.",
        npcs: [],
        advanceCondition: "Le armature del maestro sono fermate o aggirate e i personaggi raggiungono il cuore del caveau.",
        nextSceneId: 'v5',
        encounter: { map: 'dungeon', mapName: 'Sala degli Automi', foes: [{ name: 'Armatura animata', key: 'Armatura animata', n: 2 }] },
        quickActions: ['Riparo un automa davanti ai guardiani', 'Esamino il drago di rame incompiuto', 'Cerco il passaggio usato dai Mantelli Grigi']
      },
      {
        id: 'v5',
        title: 'Scena 5: Il Cuore del Caveau',
        readAloud:
          "L'ultima sala è una sfera di vetro e ottone sospesa sopra un pozzo di luce. Al centro, su un piedistallo, un cuore di metallo grande come un pugno pulsa piano, collegato da cento fili d'oro alle pareti del caveau. Davanti al piedistallo una donna dai capelli neri e un mantello grigio ricamato con una civetta sta tagliando i fili uno a uno con una tenaglia. Ogni filo che cade spegne una lampada, da qualche parte, nel caveau. Si volta verso di voi senza fretta: «Arrivate tardi. Ma potete ancora scegliere da che parte stare.»",
        dmNotes:
          "Selvaggia Corvi (statistiche da spia) e due banditi vogliono il Cuore di Aldebrando, un nucleo che dà vita alle macchine: lo vogliono vendere a un signore della guerra per costruire automi da battaglia. Ogni round in cui Selvaggia taglia fili (azione), il caveau trema: al terzo round il pavimento di vetro si incrina (TS Destrezza CD 12 o si cade di 3 metri nel pozzo di luce, 1d6). Selvaggia tratta volentieri: offre metà del ricavato (Intuizione CD 14: mente, venderà anche loro). Nel piedistallo c'è l'ultimo messaggio di Aldebrando: il cuore va riportato alla Gilda solo se «chi lo prende ripara invece di distruggere». Se il gruppo ha riparato un automa nella Scena 4, il cuore si stacca da solo nelle loro mani. Ricompensa della Gilda come promesso; Selvaggia, se fugge, giura vendetta.",
        npcs: [
          { name: 'Selvaggia Corvi', voice: 'calma, ironica, dà del tu a tutti e non alza mai la voce', attitude: 'ostile', knows: 'Ha un compratore per il Cuore di Aldebrando: un signore della guerra che vuole automi da battaglia.' }
        ],
        advanceCondition: "Il Cuore di Aldebrando è al sicuro nelle mani dei personaggi e i Mantelli Grigi sono sconfitti o in fuga: l'avventura è conclusa.",
        nextSceneId: '',
        encounter: { map: 'dungeon', mapName: 'Cuore del Caveau', foes: [{ name: 'Selvaggia Corvi', key: 'Spia', n: 1 }, { name: 'Mantello Grigio', key: 'Bandito', n: 2 }] },
        quickActions: ['Fermo la tenaglia di Selvaggia', 'Ascolto la sua proposta', 'Leggo il messaggio sul piedistallo']
      }
    ]
  },
  /* ======================================================= CAMPAGNE LUNGHE ======================================================= */
  {
    id: 'dannati',
    title: "L'Esercito dei Dannati",
    subtitle: 'Quattro atti contro una marea di morti',
    author: AUTHOR,
    inspiredBy: '«Army of the Damned» (avventura gratuita in quattro atti)',
    license: LICENSE,
    levelRange: '3–6',
    tone: 'Cupo / Gothic',
    toneId: 'cupo',
    category: 'lunga',
    synopsis:
      "Nella Marca di Fossombra i morti si alzano dalle fosse e marciano verso nord, ogni notte più numerosi. Dietro l'esercito dei dannati c'è la negromante Morgana Velacenere, che cerca la reliquia capace di risvegliare il re sepolto sotto la Marca. Quattro atti: la fuga da un villaggio perduto, la ricerca della reliquia in un'abbazia assediata, l'infiltrazione nel campo dei morti e l'ultima alba sulla Torre di Velacenere.",
    scenes: [
      {
        id: 'a1',
        title: 'Atto I — Scena 1: La Fuga da Fossombra',
        readAloud:
          "Le campane di Fossombra suonano a martello nel cuore della notte. Dalla finestra della locanda vedete torce correre nelle strade, carri caricati in fretta, una madre che trascina due bambini scalzi. Oltre il muro del cimitero si muovono figure lente, a decine, con le braccia tese in avanti. Una di loro supera il cancello e la luce di una torcia le illumina il viso: è il fornaio del villaggio, sepolto tre giorni fa. Il capitano della milizia vi urla dalla strada: «Al ponte! Portate via quanta più gente potete!»",
        dmNotes:
          "Atto I. Il villaggio è perduto: l'obiettivo è salvare quanti più abitanti possibile portandoli al ponte del traghettatore (Scena 2). Tre zombi sbarrano la strada principale: con un solo eroe due. Durante la fuga proponi due scelte rapide (un vecchio intrappolato in una casa in fiamme, Atletica CD 12; un carro con la ruota rotta, Destrezza con attrezzi CD 11): ogni persona salvata conta per l'epilogo. Il capitano Ugo Fermacarri muore coprendo la ritirata se nessuno lo aiuta. Indagare CD 13 su uno zombi abbattuto: al collo ha un amuleto di osso con una piuma nera, il simbolo di Velacenere (Religione o Storia CD 14). Un sopravvissuto, il becchino Lazzaro, ha visto una donna in nero sul colle del cimitero, la notte prima.",
        npcs: [
          { name: 'Ugo Fermacarri', voice: 'grida brevi da soldato, tossisce per il fumo', attitude: 'amico', knows: 'I morti sono usciti dal cimitero vecchio e marciano tutti verso nord, verso l’abbazia di San Clemenzio.' },
          { name: 'Lazzaro il becchino', voice: 'sussurra, si fa il segno della lanterna a ogni frase', attitude: 'neutrale', knows: 'La notte prima ha visto una donna vestita di nero sul colle del cimitero, con un bastone sormontato da una piuma.' }
        ],
        advanceCondition: "I personaggi lasciano Fossombra in fiamme con i sopravvissuti e raggiungono il ponte del traghettatore.",
        nextSceneId: 'a2',
        encounter: { map: 'strada', mapName: 'Strada di Fossombra', foes: [{ name: 'Zombi', key: 'Zombi', n: 3 }] },
        quickActions: ['Aiuto il capitano a coprire la ritirata', 'Guido i civili verso il ponte', 'Esamino l’amuleto del morto']
      },
      {
        id: 'a2',
        title: 'Atto I — Scena 2: Il Ponte del Traghettatore',
        readAloud:
          "Il fiume Torbo scorre nero e gonfio sotto un vecchio ponte di legno, l'unico per miglia. I profughi si accalcano sulla riva, piangendo e pregando, mentre il traghettatore, un gigante dalla barba bianca, cerca di farli passare a gruppi per non far crollare le assi. Alle vostre spalle la strada è buia e silenziosa. Troppo silenziosa. Poi da sotto il ponte, tra le canne della riva, emergono due figure magre e grigie, con le dita lunghe e la bocca piena di denti, che strisciano verso i bambini.",
        dmNotes:
          "Due ghoul seguono l'esercito come avvoltoi: il loro tocco paralizza (TS Costituzione CD 10, chi è un elfo è immune). Proteggere il ponte durante il passaggio dei civili è la priorità: ogni round in cui un ghoul raggiunge la folla, un profugo muore. Dopo lo scontro il traghettatore, Bertoldo, propone di bruciare il ponte per rallentare l'esercito (scelta morale: dall'altra parte potrebbero esserci altri sopravvissuti; Percezione CD 12 rivela torce lontane sulla strada). Bertoldo racconta che i morti cercano l'abbazia di San Clemenzio, dove i monaci custodiscono la Lanterna di Clemenzio, «la luce che ha seppellito il re». Fine dell'Atto I: i profughi vengono accolti dalla guarnigione di Torre Salice; i personaggi ricevono l'incarico di raggiungere l'abbazia.",
        npcs: [
          { name: 'Bertoldo il traghettatore', voice: 'voce bassa e lenta come il fiume, ride raramente', attitude: 'amico', knows: 'All’abbazia di San Clemenzio i monaci custodiscono la Lanterna di Clemenzio, la reliquia che secoli fa seppellì il Re sotto la Marca.' }
        ],
        advanceCondition: "I profughi attraversano il fiume, il ponte è difeso (o bruciato) e i personaggi partono verso l'abbazia di San Clemenzio.",
        nextSceneId: 'a3',
        encounter: { map: 'strada', mapName: 'Ponte sul Torbo', foes: [{ name: 'Ghoul', key: 'Ghoul', n: 2 }] },
        quickActions: ['Mi piazzo sul ponte a difesa dei civili', 'Colpisco i ghoul tra le canne', 'Chiedo al traghettatore cosa cercano i morti']
      },
      {
        id: 'a3',
        title: "Atto II — Scena 3: L'Abbazia di San Clemenzio",
        readAloud:
          "L'abbazia sorge su un colle circondato da un muro di pietra bianca, e il muro è assediato. Centinaia di morti si accalcano contro il portone, graffiando il legno con le unghie, in un silenzio terribile rotto solo dal rintocco di una campana. Sui camminamenti pochi monaci in tonaca grigia lanciano olio bollente e pregano. Uno di loro vi vede tra gli alberi e vi fa segno di fare il giro: sul lato nord c'è una porticina nascosta tra i rovi, che si apre su un cimitero di monaci. E le lapidi, lì, si stanno muovendo.",
        dmNotes:
          "Atto II. Per entrare si passa dal cimitero dei monaci dove quattro scheletri si sono già sollevati (con un solo eroe due). L'abate Teodoro custodisce la Lanterna di Clemenzio nella cripta: una lampada d'argento che brucia senza olio; accesa davanti a un non morto lo respinge (come Scacciare non morti, una volta al giorno, CD 13). L'abate però tace un segreto: la Lanterna non può distruggere il Re sepolto, solo rimetterlo a dormire, e per farlo qualcuno deve restare con lui sotto la Marca (Intuizione CD 14 per capire che mente per omissione; Persuasione CD 13 per farglielo ammettere). Un novizio, frate Pio, è la spia di Velacenere: Percezione CD 13 lo sorprende a fare segnali con uno specchio dal campanile. Catturato, rivela che il campo dei morti è nella Piana delle Ossa, e che Velacenere attende la Lanterna per completare il rito.",
        npcs: [
          { name: 'Abate Teodoro', voice: 'gentile e stanco, cita le scritture, evita gli sguardi', attitude: 'amico', knows: 'La Lanterna può solo rimettere a dormire il Re sepolto, e solo se qualcuno resta con lui sotto la Marca; non vuole dirlo.' },
          { name: 'Frate Pio', voice: 'giovane e servizievole, troppo curioso', attitude: 'ostile', knows: 'Il campo dei morti è nella Piana delle Ossa; Velacenere vuole la Lanterna per svegliare il Re, non per distruggerla.' }
        ],
        advanceCondition: "I personaggi ottengono la Lanterna di Clemenzio, smascherano la spia e scoprono che il campo dei morti è nella Piana delle Ossa.",
        nextSceneId: 'a4',
        encounter: { map: 'tempio', mapName: 'Cimitero dei Monaci', foes: [{ name: 'Scheletro', key: 'Scheletro', n: 4 }] },
        quickActions: ['Entro dal cimitero nascosto tra i rovi', 'Chiedo all’abate della Lanterna', 'Osservo il campanile durante la notte']
      },
      {
        id: 'a4',
        title: 'Atto III — Scena 4: La Piana delle Ossa',
        readAloud:
          "La Piana delle Ossa è una distesa di erba secca sotto un cielo senza stelle. L'esercito dei dannati riposa in file ordinate, immobile, come un raccolto macabro in attesa della falce: migliaia di morti in piedi, con gli occhi chiusi. Tra le file camminano poche figure vive in tuniche nere, con lanterne schermate. In fondo alla piana, una torre nera e sottile si alza contro l'orizzonte, e in cima brilla una luce verde. Ogni tanto, tra i morti in piedi, qualcosa di più scuro dell'oscurità scivola senza fare rumore.",
        dmNotes:
          "Atto III. Attraversare il campo richiede tre prove di gruppo di Furtività (CD 12; la Lanterna schermata aiuta, accesa sveglia tutto il campo). Ogni fallimento fa avvicinare una pattuglia: alla prima, due ombre (risucchiano la Forza, si nascondono nell'oscurità) attaccano; alla seconda arriva anche un cultista. Travestirsi da cultisti (tuniche prese a frate Pio o a una pattuglia) dà vantaggio alle prove. A metà campo c'è un recinto con prigionieri vivi destinati al rito, tra cui la figlia del capitano Fermacarri, Elsa: liberarli è facoltativo ma rende più difficile restare nascosti (CD 14). Elsa sa che Velacenere riposa in cima alla torre solo all'alba e che la porta della torre si apre a chi porta l'amuleto di osso con la piuma nera.",
        npcs: [
          { name: 'Elsa Fermacarri', voice: 'ragazza dura e asciutta, non piange mai davanti agli altri', attitude: 'amico', knows: 'La porta della torre si apre a chi porta l’amuleto di osso con la piuma nera; Velacenere riposa in cima solo all’alba.' }
        ],
        advanceCondition: "I personaggi attraversano la Piana delle Ossa e raggiungono la porta della torre nera.",
        nextSceneId: 'a5',
        encounter: { map: 'strada', mapName: 'Piana delle Ossa', foes: [{ name: 'Ombra', key: 'Ombra', n: 2 }] },
        quickActions: ['Indosso una tunica dei cultisti', 'Avanzo tra le file dei morti in silenzio', 'Libero i prigionieri nel recinto']
      },
      {
        id: 'a5',
        title: 'Atto III — Scena 5: La Torre di Velacenere',
        readAloud:
          "Dentro, la torre è più grande di quanto dovrebbe essere. Una scala di ossa levigate sale a spirale lungo le pareti, e al centro, nel vuoto, pende un enorme pendolo di ferro che oscilla senza far rumore. Su ogni pianerottolo arde un braciere di fuoco verde. Al terzo piano trovate una sala circolare con un tavolo da rituale coperto di mappe della Marca: tre cultisti stanno preparando lunghe file di candele nere, e due scheletri in armatura li sorvegliano. Uno dei cultisti alza la testa e lascia cadere la candela.",
        dmNotes:
          "Tre cultisti e due scheletri. Sulle mappe del tavolo (Indagare CD 12) è segnato il punto esatto sotto la Marca dove dorme il Re sepolto, e una nota di Velacenere: «All'alba, la luce della Lanterna rovesciata aprirà la tomba». Capire il rito (Arcano CD 14): accesa al contrario, con il fuoco verde, la Lanterna sveglia il Re invece di addormentarlo. Il pendolo scandisce il tempo fino all'alba: ogni scontro o riposo lungo fa avanzare la notte. Un cultista pentito, Remo, si arrende subito e offre di aprire la porta della sala in cima in cambio della vita (dice la verità). Al piano superiore si sente una voce di donna che canta una ninna nanna.",
        npcs: [
          { name: 'Remo', voice: 'cultista giovane e terrorizzato, parla in fretta e suda', attitude: 'diffidente', knows: 'Velacenere vuole svegliare il Re per ridare la vita a suo figlio morto; la porta in cima si apre con la parola «ninna».' }
        ],
        advanceCondition: "I cultisti della torre sono sconfitti e i personaggi conoscono il rito, salendo verso la cima all'alba.",
        nextSceneId: 'a6',
        encounter: { map: 'dungeon', mapName: 'Sala del Rituale', foes: [{ name: 'Cultista', key: 'Cultista', n: 3 }, { name: 'Scheletro', key: 'Scheletro', n: 2 }] },
        quickActions: ['Studio le mappe sul tavolo del rituale', 'Faccio parlare il cultista che si arrende', 'Salgo verso la voce che canta']
      },
      {
        id: 'a6',
        title: "Atto IV — Scena 6: L'Ultima Alba",
        readAloud:
          "In cima alla torre il vento porta l'odore della pioggia. La piattaforma è aperta sul cielo, e all'orizzonte la prima striscia di luce grigia annuncia l'alba. Al centro, in ginocchio davanti a un sarcofago piccolo, da bambino, una donna con i capelli bianchi e un bastone sormontato da una piuma nera canta piano una ninna nanna. Ai suoi lati due morti in armatura stanno immobili come statue. Sotto di voi, nella piana, l'esercito dei dannati apre gli occhi tutto insieme. La donna si volta: ha il viso bagnato di lacrime. «Non potete capire», dice. «Ma potete guardare.»",
        dmNotes:
          "Atto IV. Morgana Velacenere (statistiche da mago) vuole svegliare il Re sepolto perché le ha promesso di restituire la vita a suo figlio Teo, morto di febbre dieci anni fa. Ha due zombi corazzati come guardie. Se ha la Lanterna (o se i personaggi la accendono con il fuoco verde) il rito parte: ogni round la terra trema e la piana si risveglia; dopo tre round il Re si desta e l'esercito marcia (finale amaro). La Lanterna accesa con fuoco puro e rivolta verso di lei interrompe il rito. Velacenere può essere convinta (Persuasione CD 16; CD 12 se le si dice la verità dell'abate e le si mostra che il Re non restituisce nessuno): allora spezza il bastone e l'esercito crolla. Epilogo: per riaddormentare il Re qualcuno deve restare sotto la Marca con la Lanterna; può essere l'abate, Velacenere pentita o un personaggio. Ogni profugo salvato nell'Atto I torna a Fossombra a ricostruire.",
        npcs: [
          { name: 'Morgana Velacenere', voice: 'dolce e spezzata, parla al sarcofago come a un bambino', attitude: 'ostile', knows: 'Il Re sepolto le ha promesso di restituirle il figlio Teo; non sa (o non vuole sapere) che il Re mente.' }
        ],
        advanceCondition: "Il rito è interrotto o compiuto, Velacenere è sconfitta o convinta e l'esercito dei dannati crolla (o marcia): la campagna è conclusa.",
        nextSceneId: '',
        encounter: { map: 'dungeon', mapName: 'Cima della Torre', foes: [{ name: 'Morgana Velacenere', key: 'Mago', n: 1 }, { name: 'Zombi', key: 'Zombi', n: 2 }] },
        quickActions: ['Alzo la Lanterna con il fuoco puro', 'Parlo a Morgana di suo figlio', 'Mi getto tra lei e il sarcofago']
      }
    ]
  },
  {
    id: 'pinargento',
    title: 'La Guardia di Pinargento',
    subtitle: 'L’ultimo forte della frontiera e un traditore tra le mura',
    author: AUTHOR,
    inspiredBy: '«The Fall of Silverpine Watch» (avventura gratuita)',
    license: LICENSE,
    levelRange: '2–5',
    tone: 'Epico classico',
    toneId: 'epico',
    category: 'lunga',
    synopsis:
      "Il forte di Pinargento sorveglia il guado del Fiume d'Argento, ultima difesa della frontiera contro le tribù hobgoblin dei Monti Ferrigni. La guarnigione è stanca, i rifornimenti non arrivano e qualcuno, dentro le mura, apre la strada al nemico. In sei scene: il viaggio nei boschi, la vita del forte, la ricognizione oltre il guado, la caccia al traditore, l'assedio e lo scontro con il capo della banda.",
    scenes: [
      {
        id: 'g1',
        title: "Scena 1: La Strada dei Pini d'Argento",
        readAloud:
          "La strada militare sale tra pini altissimi dalla corteccia chiara, che alla luce del mattino sembrano davvero d'argento. Scortate un carro di rifornimenti diretto al forte di Pinargento: frecce, farina, medicine e una cassa di lettere per i soldati. Il carrettiere, un vecchio veterano con una gamba di legno, fischietta marce militari. Poi smette. Sul tronco di un pino, all'altezza degli occhi, è inchiodata una testa di lupo con un collare di ferro, e sotto, dipinto col sangue, un simbolo: un pugno chiuso con tre artigli.",
        dmNotes:
          "Il simbolo è dei Pugni di Ferro, la banda hobgoblin di Graffiofosco (Storia CD 12). È un avvertimento e un'esca: due lupi addestrati e due goblin esploratori attaccano il carro per rubare le medicine. Percezione CD 12 prima dello scontro per non essere sorpresi. Il carrettiere, Saverio Gambasecca, combatte con la balestra. Dopo lo scontro, nella cassa delle lettere (Indagare CD 11) c'è un plico sigillato per il capitano del forte con il sigillo del comando di frontiera: ordina alla guarnigione di resistere «fino all'arrivo dei rinforzi, previsto entro dieci giorni». Un goblin catturato ride: «Il forte cade prima. Qualcuno dentro ci ama.» (Intimidire CD 13 per sapere solo che il traditore «porta le chiavi»).",
        npcs: [
          { name: 'Saverio Gambasecca', voice: 'veterano allegro e sboccato, batte la gamba di legno quando ride', attitude: 'amico', knows: 'La guarnigione è ridotta a trenta uomini; il quartiermastro Ottone controlla tutte le chiavi del forte.' }
        ],
        advanceCondition: "L'attacco al carro è respinto e i personaggi arrivano al forte di Pinargento con i rifornimenti.",
        nextSceneId: 'g2',
        encounter: { map: 'bosco', mapName: "Strada dei Pini d'Argento", foes: [{ name: 'Lupo', key: 'Lupo', n: 2 }, { name: 'Goblin', key: 'Goblin', n: 2 }] },
        quickActions: ['Difendo il carro dei rifornimenti', 'Esamino il simbolo dipinto col sangue', 'Interrogo il goblin catturato']
      },
      {
        id: 'g2',
        title: 'Scena 2: La Guarnigione Stanca',
        readAloud:
          "Il forte di Pinargento è un quadrato di tronchi e pietra sopra il guado, con quattro torri di legno e una bandiera azzurra scolorita dal sole. Dentro, i soldati hanno gli occhi cerchiati e le divise rattoppate. Vi accoglie la capitana Rosalba Ferrante, una donna alta con una cicatrice che le taglia il sopracciglio, che legge il plico in silenzio e poi lo accartoccia. «Dieci giorni», dice. «Ne abbiamo cinque, se va bene. Benvenuti a Pinargento. Spero sappiate scavare, oltre che combattere.»",
        dmNotes:
          "Scena di esplorazione e ruolo, nessuno scontro. La capitana chiede tre cose: rinforzare le mura (Atletica CD 12, riduce i nemici sulle mura nella Scena 5), scoprire perché i rifornimenti spariscono dal magazzino e fare una ricognizione oltre il guado (Scena 3). Indizi del traditore: il registro del magazzino ha pagine riscritte (Indagare CD 13: la grafia è del quartiermastro Ottone); di notte una lanterna lampeggia dalla torre est (Percezione CD 12 durante il turno di guardia); il sergente Bruno è stato ferito alla schiena durante l'ultima sortita, «da una freccia che veniva dalle nostre file». Ottone è gentile, generoso con il vino, e ha un debito di gioco con un mercante di Valsecca (Intuizione CD 14 per notare che teme qualcosa). Il cappellano, padre Anselmo, cura i feriti e diffida di tutti.",
        npcs: [
          { name: 'Rosalba Ferrante', voice: 'secca e ironica, comanda senza alzare la voce', attitude: 'amico', knows: 'I rifornimenti spariscono dal magazzino da un mese; sospetta di qualcuno ma non ha prove.' },
          { name: 'Ottone il quartiermastro', voice: 'cordiale, offre da bere, ride un attimo troppo a lungo', attitude: 'neutrale', knows: 'È lui il traditore: i Pugni di Ferro gli hanno promesso di saldare i suoi debiti e di risparmiarlo.' },
          { name: 'Sergente Bruno', voice: 'burbero, sdraiato in infermeria, impreca contro tutti', attitude: 'diffidente', knows: 'La freccia che l’ha ferito alla schiena veniva dalle mura del forte, non dal bosco.' }
        ],
        advanceCondition: "I personaggi si guadagnano la fiducia della capitana, raccolgono i primi sospetti sul traditore e partono in ricognizione oltre il guado.",
        nextSceneId: 'g3',
        encounter: null,
        quickActions: ['Aiuto a rinforzare le mura', 'Controllo il registro del magazzino', 'Monto di guardia sulla torre est']
      },
      {
        id: 'g3',
        title: 'Scena 3: La Ricognizione al Guado',
        readAloud:
          "Il Fiume d'Argento scorre basso e veloce sopra un letto di ciottoli bianchi. Oltre il guado il bosco cambia: i pini sono più scuri, i sentieri più stretti, e ogni tanto trovate alberi abbattuti di fresco, con i rami tagliati. Dopo un'ora di cammino sentite colpi d'ascia e voci gutturali. Da dietro una cresta vedete una radura piena di hobgoblin al lavoro: costruiscono scale lunghe e un ariete con la punta di ferro. Due sentinelle, a pochi passi da voi, stanno dividendo una borraccia.",
        dmNotes:
          "Due hobgoblin e due goblin di guardia: con un'azione furtiva (Furtività di gruppo CD 13) si possono eliminare in silenzio; se scatta l'allarme, il gruppo deve ritirarsi verso il guado inseguito. Osservando la radura (Percezione o Sopravvivenza CD 12): circa quaranta guerrieri, sei scale, un ariete, e un worg enorme che dorme accanto alla tenda di Graffiofosco. Nella tenda (Furtività CD 15 per avvicinarsi) c'è una lettera in comune: «Il guado nord è indifeso la terza notte. Le chiavi della postierla saranno sotto la pietra con la croce. O.» Senza la lettera, la Scena 4 è più difficile (gli indizi indicano comunque Ottone).",
        npcs: [],
        advanceCondition: "I personaggi tornano al forte con informazioni sull'esercito nemico e, se possibile, la prova del tradimento.",
        nextSceneId: 'g4',
        encounter: { map: 'bosco', mapName: 'Radura dei Pugni di Ferro', foes: [{ name: 'Hobgoblin', key: 'Hobgoblin', n: 2 }, { name: 'Goblin', key: 'Goblin', n: 2 }] },
        quickActions: ['Elimino le sentinelle in silenzio', 'Conto le scale e i guerrieri nemici', 'Mi infilo verso la tenda del capo']
      },
      {
        id: 'g4',
        title: 'Scena 4: Il Traditore tra le Mura',
        readAloud:
          "È la terza notte. Il forte dorme a turni, con le armi accanto alle brande, e la pioggia batte sui tetti di legno. Dal cortile vedete una figura incappucciata attraversare in fretta la piazza d'armi, una lanterna schermata in mano, diretta verso il magazzino vicino alla postierla nord. Dietro di lei, nel buio, due ombre la seguono a distanza. Il cane del forte, legato alla sua cuccia, guaisce piano e poi tace.",
        dmNotes:
          "La figura incappucciata è Ottone, diretto alla postierla con le chiavi; le due ombre sono due mercenari che ha assoldato con i soldi degli hobgoblin (banditi) e che ha nascosto nel magazzino. Ha avvelenato il cane con del sonnifero. Se i personaggi lo affrontano prima che apra la postierla, combatte (statistiche da spia) con i due banditi, e si arrende sotto metà PF implorando pietà: confessa tutto, rivela che l'attacco comincerà all'alba e che Graffiofosco attaccherà dal guado nord e dal portone insieme. Se la postierla viene aperta, due goblin entrano subito (aggiungili allo scontro). Rosalba decide la sorte di Ottone; padre Anselmo chiede che sia giudicato dopo la battaglia. Con la lettera della Scena 3, la capitana crede subito ai personaggi.",
        npcs: [
          { name: 'Ottone il quartiermastro', voice: 'cordiale anche nel panico, piagnucola e promette oro', attitude: 'ostile', knows: 'L’attacco comincerà all’alba dal guado nord e dal portone insieme; Graffiofosco ha un worg da guerra.' },
          { name: 'Padre Anselmo', voice: 'calmo e severo, parla di giustizia e non di vendetta', attitude: 'neutrale', knows: 'Ha visto Ottone pregare di notte nella cappella, chiedendo perdono per «ciò che deve fare».' }
        ],
        advanceCondition: "Il traditore è smascherato e fermato e il forte si prepara all'assalto dell'alba.",
        nextSceneId: 'g5',
        encounter: { map: 'dungeon', mapName: 'Magazzino della Postierla', foes: [{ name: 'Ottone', key: 'Spia', n: 1 }, { name: 'Mercenario', key: 'Bandito', n: 2 }] },
        quickActions: ['Seguo la figura incappucciata', 'Do l’allarme alla capitana', 'Mi apposto vicino alla postierla nord']
      },
      {
        id: 'g5',
        title: "Scena 5: L'Assedio",
        readAloud:
          "L'alba arriva grigia e bagnata, e con lei i tamburi. Dal bosco oltre il guado escono file di guerrieri con gli scudi dipinti di rosso, e il suono dei loro passi fa tremare le assi delle mura. Le scale si alzano contro i tronchi, le prime frecce sibilano sopra le vostre teste, e l'ariete avanza lento verso il portone spinto da dieci braccia. La capitana Ferrante sguaina la spada e grida il vostro nome: il tratto di mura a nord è vostro. Il primo hobgoblin è già in cima alla scala.",
        dmNotes:
          "Tre hobgoblin e tre goblin salgono sul tratto di mura nord difeso dai personaggi (uno in meno di ciascuno se le mura sono state rinforzate nella Scena 2; con un solo eroe due e due). Spingere via una scala carica richiede Atletica CD 14 (fa cadere chi c'è sopra, 2d6). Ogni tre round l'ariete colpisce il portone: dopo tre colpi cede, a meno che qualcuno non lo fermi (olio bollente dal camminamento, Destrezza CD 12, oppure una sortita). Se Ottone ha aperto la postierla nella Scena 4, metà dei nemici entra dal cortile. Quando il primo assalto è respinto, gli hobgoblin si ritirano e dal bosco si sente un ululato terribile: Graffiofosco sfida i difensori a un duello davanti al guado, «da capo a capo».",
        npcs: [
          { name: 'Rosalba Ferrante', voice: 'grida brevi e chiare tra il fragore, mai un ordine ripetuto', attitude: 'amico', knows: 'Il forte non reggerà un secondo assalto: bisogna eliminare il capo della banda.' }
        ],
        advanceCondition: "Il primo assalto è respinto e Graffiofosco lancia la sfida al guado.",
        nextSceneId: 'g6',
        encounter: { map: 'dungeon', mapName: 'Mura di Pinargento', foes: [{ name: 'Hobgoblin', key: 'Hobgoblin', n: 3 }, { name: 'Goblin', key: 'Goblin', n: 3 }] },
        quickActions: ['Respingo la scala più vicina', 'Fermo l’ariete con l’olio bollente', 'Copro la capitana con lo scudo']
      },
      {
        id: 'g6',
        title: 'Scena 6: Il Capo della Banda',
        readAloud:
          "Sul guado l'acqua scorre rossa. Gli hobgoblin si sono schierati sulla riva opposta, in silenzio, battendo le lance sugli scudi a ritmo lento. Al centro del fiume, con l'acqua alle ginocchia, vi aspetta Graffiofosco: un bugbear enorme con un'armatura fatta di scudi rubati e un mazzafrusto chiodato. Accanto a lui un worg grande come un cavallo ringhia, il pelo irto. «Venite», dice in comune, con una voce come pietre che rotolano. «Se vincete, ce ne andiamo. Se perdo, sarà perché i miei capi sono deboli. E i deboli muoiono.»",
        dmNotes:
          "Graffiofosco (bugbear), il suo worg e due hobgoblin della guardia personale. Il duello è un patto d'onore: se i personaggi rispettano le regole (nessuno interviene dal forte) anche gli hobgoblin lo rispettano; se qualcuno tradisce, l'intera banda attacca e il forte cade. Graffiofosco è pieno di sé: Intimidire o Persuasione CD 15 può convincerlo a combattere da solo contro un solo campione (il worg e le guardie restano indietro). Il letto del fiume è terreno difficile; spingere un nemico nella corrente (Atletica contrapposta) lo trascina via di 3 metri. Se Graffiofosco cade, la banda si ritira oltre i Monti Ferrigni. I rinforzi arrivano due giorni dopo: la capitana nomina i personaggi Guardie d'Onore di Pinargento e offre 100 monete d'oro a testa.",
        npcs: [
          { name: 'Graffiofosco', voice: 'profonda e lenta, rispetta solo il coraggio', attitude: 'ostile', knows: 'Ha conquistato tre forti prima di Pinargento; non ha mai perso un duello e teme il disonore più della morte.' }
        ],
        advanceCondition: "Graffiofosco è sconfitto o messo in fuga e la banda dei Pugni di Ferro si ritira: la campagna è conclusa.",
        nextSceneId: '',
        encounter: { map: 'bosco', mapName: "Guado del Fiume d'Argento", foes: [{ name: 'Graffiofosco', key: 'Bugbear', n: 1 }, { name: 'Worg', key: 'Worg', n: 1 }, { name: 'Hobgoblin', key: 'Hobgoblin', n: 2 }] },
        quickActions: ['Accetto la sfida di Graffiofosco', 'Propongo un duello senza il worg', 'Mi preparo a combattere nel fiume']
      }
    ]
  },
  /* ======================================================= EPISODICHE ======================================================= */
  {
    id: 'phlan',
    title: 'Spedizioni a Phlan',
    subtitle: 'Cinque incarichi dalla sala da tè della Teiera di Rame',
    author: AUTHOR,
    inspiredBy: 'avventure episodiche gratuite ambientate nella città portuale di Phlan',
    license: LICENSE,
    levelRange: '1–4',
    tone: 'Investigativo',
    toneId: 'investigativo',
    category: 'episodica',
    synopsis:
      "Phlan è una città portuale che rinasce dalle sue rovine: moli nuovi accanto a quartieri abbandonati, mercanti onesti accanto a contrabbandieri. Alla Teiera di Rame, una sala da tè nascosta in un vicolo, la signora Gelsomina raccoglie lavori per chi ha coraggio: ogni episodio comincia e finisce qui, davanti a una tazza fumante, e si può giocare da solo o in sequenza.",
    scenes: [
      {
        id: 'e1',
        title: 'Episodio 1: I Topi del Molo Vecchio',
        readAloud:
          "La Teiera di Rame profuma di gelsomino e di legno lucidato. Tra tavolini bassi e cuscini ricamati, la signora Gelsomina versa il tè da una teiera a forma di drago e posa sul vostro tavolo un foglio scritto con una grafia elegante. «Il vostro primo incarico, cari», dice con un sorriso. «Al Molo Vecchio un magazzino di spezie viene svuotato ogni notte. Le guardie dicono che sono topi. Il proprietario dice che i topi non aprono le casse con il grimaldello. Andate a vedere, e tornate per il tè.»",
        dmNotes:
          "Episodio autoconclusivo. Il magazzino di spezie del mercante Baldo Pepenero, al Molo Vecchio, è infestato da quattro ratti giganti che entrano da un tombino; ma le casse sono davvero forzate: i ratti sono addestrati da un ragazzino di strada, Mirtillo, che li usa per rubare e rivendere le spezie al mercato nero (Indagare CD 12: briciole di formaggio sulle casse e piccole impronte di scarpe; Percezione CD 13 di notte: un fischio acuto prima che i ratti escano). Mirtillo ruba per sfamare la sorellina malata: Intuizione CD 11 lo capisce. Il gruppo può consegnarlo alle guardie o convincere Baldo ad assumerlo (Persuasione CD 13). Gelsomina paga 15 monete d'oro e, se Mirtillo è salvo, lo prende come garzone: diventerà un informatore utile negli episodi successivi.",
        npcs: [
          { name: 'Gelsomina', voice: 'dolce e svelta, chiama tutti «cari», non dimentica mai un nome', attitude: 'amico', knows: 'Conosce tutti a Phlan; paga 15 monete d’oro per l’incarico e tiene sempre un secondo lavoro nel cassetto.' },
          { name: 'Mirtillo', voice: 'ragazzino sfrontato, parla in gergo del porto', attitude: 'diffidente', knows: 'Addestra i ratti con un fischietto e rivende le spezie per pagare le medicine della sorella.' }
        ],
        advanceCondition: "Il mistero del magazzino è risolto (ratti e ladro scoperti) e i personaggi tornano alla Teiera di Rame per il tè e un nuovo incarico.",
        nextSceneId: 'e2',
        encounter: { map: 'strada', mapName: 'Magazzino del Molo Vecchio', foes: [{ name: 'Ratto gigante', key: 'Ratto gigante', n: 4 }] },
        quickActions: ['Faccio la posta di notte nel magazzino', 'Esamino le casse forzate', 'Chiedo in giro al Molo Vecchio']
      },
      {
        id: 'e2',
        title: 'Episodio 2: Il Carico Scomparso',
        readAloud:
          "Gelsomina vi accoglie con un tè nero e amaro, «perché la faccenda è seria». Una nave, la Sirena di Sale, è attraccata ieri sera con un carico di grano per i quartieri poveri. Stamattina il grano non c'è più, l'equipaggio giura di non aver visto nulla e il capitano è chiuso in cabina e non vuole parlare. «Il grano vale poco», dice Gelsomina abbassando la voce, «ma qualcuno ha pagato molto per farlo sparire. Scoprite chi, e perché.»",
        dmNotes:
          "Episodio autoconclusivo. Il capitano della Sirena di Sale, Arrigo Scotti, è stato ricattato dalla banda del Granchio Nero: hanno rapito suo figlio e in cambio vogliono il grano, che rivenderanno a prezzo triplo durante la carestia. Indizi: farina sul molo che porta a un magazzino abbandonato del Quartiere delle Reti (Sopravvivenza o Indagare CD 12); il capitano cede con Intuizione CD 12 e Persuasione CD 12 se gli si promette di salvare il ragazzo. Nel magazzino tre banditi fanno la guardia ai sacchi e al figlio del capitano, Nicola, legato in una stiva. Il capo, una donna chiamata la Granchia, non c'è: ha lasciato un ordine scritto con il simbolo di un granchio e l'indirizzo di un compratore nel quartiere alto (aggancio per altri episodi). Ricompensa di Gelsomina: 25 monete d'oro; il quartiere povero riceve il grano.",
        npcs: [
          { name: 'Arrigo Scotti', voice: 'marinaio rude con la voce rotta, beve per non piangere', attitude: 'diffidente', knows: 'La banda del Granchio Nero ha rapito suo figlio Nicola e lo tiene in un magazzino del Quartiere delle Reti.' }
        ],
        advanceCondition: "Il grano è recuperato, Nicola è liberato e i personaggi tornano alla Teiera di Rame.",
        nextSceneId: 'e3',
        encounter: { map: 'taverna', mapName: 'Magazzino del Quartiere delle Reti', foes: [{ name: 'Granchio Nero', key: 'Bandito', n: 3 }] },
        quickActions: ['Interrogo l’equipaggio della Sirena di Sale', 'Seguo la scia di farina sul molo', 'Parlo con il capitano chiuso in cabina']
      },
      {
        id: 'e3',
        title: 'Episodio 3: Il Cimitero delle Lapidi Storte',
        readAloud:
          "Stavolta Gelsomina non sorride. Vi versa un tè ai fiori di tiglio, «per i nervi», e vi racconta del Cimitero delle Lapidi Storte, sulla collina a est di Phlan, dove i becchini non vogliono più salire. Di notte si sentono colpi dalle tombe, e ieri un custode è tornato giù di corsa con i capelli diventati bianchi. «Il sacerdote del tempio dice che è una sciocchezza», conclude Gelsomina, «ma ha chiesto a me, non alle guardie, di mandare qualcuno. Strano, no?»",
        dmNotes:
          "Episodio autoconclusivo. Il sacerdote Fulgenzio del tempio della Luce sa più di quanto dica: un suo accolito, Ivo, ha rubato un libro di preghiere proibite e ha tentato di parlare con la madre morta. Il rito ha svegliato tre scheletri e uno zombi nel vecchio ossario. Indizi: candele nere e gesso sulle lapidi (Religione CD 12: rito di evocazione maldestro); impronte di sandali da accolito (Indagare CD 11). Ivo si nasconde nella cappella del cimitero, terrorizzato, e non sa fermare ciò che ha iniziato: il rito si spezza bruciando il libro sull'altare dell'ossario (azione, mentre i non morti attaccano). Fulgenzio, se messo davanti ai fatti (Intimidire o Persuasione CD 13), chiede discrezione e paga 30 monete d'oro oltre alle 20 di Gelsomina. Ivo può essere perdonato o consegnato.",
        npcs: [
          { name: 'Fulgenzio', voice: 'untuoso e calmo, sorride con la bocca ma non con gli occhi', attitude: 'neutrale', knows: 'Il suo accolito Ivo ha rubato un libro di preghiere proibite; teme lo scandalo più dei morti.' },
          { name: 'Ivo', voice: 'accolito giovane, singhiozza e si scusa di continuo', attitude: 'amico', knows: 'Ha provato a parlare con la madre morta: il rito si spezza solo bruciando il libro sull’altare dell’ossario.' }
        ],
        advanceCondition: "I non morti del cimitero sono fermati, il rito è spezzato e i personaggi tornano alla Teiera di Rame.",
        nextSceneId: 'e4',
        encounter: { map: 'tempio', mapName: 'Ossario delle Lapidi Storte', foes: [{ name: 'Scheletro', key: 'Scheletro', n: 3 }, { name: 'Zombi', key: 'Zombi', n: 1 }] },
        quickActions: ['Salgo al cimitero al calar della notte', 'Esamino le candele nere sulle lapidi', 'Cerco chi si nasconde nella cappella']
      },
      {
        id: 'e4',
        title: 'Episodio 4: La Biblioteca Allagata',
        readAloud:
          "«Un cliente speciale», sussurra Gelsomina, indicando un tavolino d'angolo dove un nano anziano, con occhiali spessi come fondi di bottiglia, sorseggia tè alla menta. È il maestro Gerberto Inchiostro, archivista della città. Sotto il vecchio municipio, distrutto durante l'ultima guerra, c'è una biblioteca sotterranea finita sott'acqua quando il porto si è alzato. Gerberto ha bisogno di un solo libro: il registro delle proprietà della città vecchia. «Senza di quello», dice, «mezza Phlan apparterrà a chi falsifica meglio i documenti.»",
        dmNotes:
          "Episodio autoconclusivo. La biblioteca è allagata fino alle ginocchia; i libri galleggiano e si sfaldano. Due melme grigie si nascondono nell'acqua torbida (Percezione CD 14, svantaggio al buio; corrodono il metallo). Il registro è in una sala chiusa al piano inferiore, completamente sommersa: serve nuotare in apnea per due round (Atletica CD 12) o svuotare la sala aprendo una paratia arrugginita (Atletica CD 15, o Intelligenza CD 13 per trovare la leva). Qualcuno è arrivato prima: una corda nuova legata a una colonna e impronte fresche (Indagare CD 12). È un falsario al soldo della Granchia (episodio 2), che ha strappato tre pagine del registro: trovarlo nella sala di lettura (Furtività contrapposta) permette di recuperarle. Gerberto paga 40 monete d'oro e regala un libro raro a scelta.",
        npcs: [
          { name: 'Gerberto Inchiostro', voice: 'pignolo, cita date e numeri, si toglie gli occhiali per pulirli quando è nervoso', attitude: 'amico', knows: 'Il registro delle proprietà è nella sala sommersa del piano inferiore; qualcuno vuole falsificare i diritti sulle terre della città vecchia.' }
        ],
        advanceCondition: "Il registro delle proprietà (con le pagine strappate, se possibile) è recuperato e consegnato a Gerberto alla Teiera di Rame.",
        nextSceneId: 'e5',
        encounter: { map: 'dungeon', mapName: 'Biblioteca Allagata', foes: [{ name: 'Melma grigia', key: 'Melma grigia', n: 2 }] },
        quickActions: ['Scendo nella biblioteca con una lanterna', 'Tasto l’acqua torbida con un bastone', 'Seguo la corda legata alla colonna']
      },
      {
        id: 'e5',
        title: 'Episodio 5: La Notte delle Lanterne',
        readAloud:
          "Phlan festeggia la Notte delle Lanterne: migliaia di lumi di carta galleggiano nel porto e salgono nel cielo, e le strade sono piene di musica, frittelle e maschere. Gelsomina vi aspetta sulla porta della Teiera di Rame con un vestito di seta verde e un'espressione preoccupata. «Mirtillo ha sentito qualcosa», dice. «Stanotte, durante il lancio delle lanterne in piazza, qualcuno vuole fare del male al nuovo governatore. E le guardie sono tutte ubriache, o pagate.»",
        dmNotes:
          "Episodio finale, che riunisce i fili dei precedenti. La Granchia (capo del Granchio Nero) e il compratore del quartiere alto, il mercante Ademaro Volpini, vogliono uccidere il governatore Lorenzo Altavilla durante il lancio delle lanterne: quattro cultisti di un culto del mare pagati da Volpini, mascherati da suonatori, hanno lanterne piene d'olio esplosivo. Indizi raccolti negli episodi precedenti aiutano: Mirtillo indica i finti suonatori (Percezione CD 13 altrimenti); il registro di Gerberto prova che Volpini vuole le terre della città vecchia, che il governatore difende; le pagine strappate portano il suo sigillo. Durante lo scontro una lanterna caduta incendia un palco (Destrezza CD 12 per spegnerla). Smascherare Volpini davanti alla folla (Persuasione CD 14 con le prove, CD 18 senza) lo fa arrestare. Il governatore premia il gruppo con 100 monete d'oro e un posto d'onore; Gelsomina offre loro una chiave della Teiera di Rame: «per i prossimi incarichi, cari».",
        npcs: [
          { name: 'Ademaro Volpini', voice: 'mercante elegante e mellifluo, sempre un complimento sulle labbra', attitude: 'ostile', knows: 'Ha pagato il culto e la banda del Granchio Nero per eliminare il governatore e prendersi le terre della città vecchia.' },
          { name: 'Lorenzo Altavilla', voice: 'giovane governatore idealista, parla alla folla come a degli amici', attitude: 'amico', knows: 'Ha rifiutato di vendere a Volpini le terre della città vecchia, destinate alle case per i poveri.' }
        ],
        advanceCondition: "L'attentato è sventato, il governatore è salvo e Volpini è smascherato: la serie di episodi è conclusa.",
        nextSceneId: '',
        encounter: { map: 'strada', mapName: 'Piazza delle Lanterne', foes: [{ name: 'Cultista', key: 'Cultista', n: 4 }] },
        quickActions: ['Cerco i finti suonatori tra la folla', 'Mi avvicino al palco del governatore', 'Mostro le prove contro Volpini']
      }
    ]
  },
  {
    id: 'radiceprofonda',
    title: 'Le Rovine di Radiceprofonda',
    subtitle: 'Cinque spedizioni sotto le radici della foresta',
    author: AUTHOR,
    inspiredBy: '«Ruins of the Grendleroot» (OGL)',
    license: LICENSE,
    levelRange: '1–3',
    tone: 'Epico classico',
    toneId: 'epico',
    category: 'episodica',
    synopsis:
      "Ai margini della Palude Verdescura un campo di cercatori di reliquie vive all'ombra di un albero colossale: Radiceprofonda, sotto le cui radici dorme una città di druidi abbandonata da secoli. Ogni spedizione parte dal campo e torna al campo con qualcosa da raccontare: un portale vivo, una biblioteca di foglie, un nido sotto la quercia e infine il cuore malato della foresta.",
    scenes: [
      {
        id: 'p1',
        title: 'Spedizione 1: Il Campo dei Cercatori',
        readAloud:
          "Il campo dei cercatori è un groviglio di tende, palafitte e passerelle di legno sospese sopra il fango della palude. Lanterne appese ai rami, odore di fumo e di zuppa di funghi, una bacheca coperta di avvisi: «Cercasi guide», «Venduta mappa falsa, cercasi il venditore». Sopra tutto si alza Radiceprofonda, un albero così grande che la sua chioma è un cielo verde, e le sue radici affondano nella palude come colonne di una cattedrale. La guida Ombretta vi aspetta al pontile, con una pertica e un sorriso storto. «Prima lezione: nella palude non siete i più grossi.»",
        dmNotes:
          "Episodio autoconclusivo. Ombretta, guida mezzelfa, accompagna i nuovi arrivati alla prima radice esplorabile per 5 monete d'oro: il viaggio sulle passerelle è facile, ma due uomini lucertola hanno occupato la radice e cacciano chiunque si avvicini. Non sono malvagi: difendono un nido di uova di loro specie rubato dai cercatori (Natura CD 12 per capirlo dal loro comportamento; Intuizione CD 11 che non vogliono uccidere). Restituire le uova (sono nella tenda del cercatore Rufo, che le voleva vendere) li rende alleati: indicano l'ingresso del Portale delle Radici. Se si combatte, il primo che scende sotto metà PF fugge. All'ingresso della radice: una porta di corteccia con il simbolo di una foglia a cinque punte.",
        npcs: [
          { name: 'Ombretta', voice: 'ironica e pratica, mastica sempre una foglia di menta', attitude: 'amico', knows: 'Gli uomini lucertola sono diventati aggressivi da quando il cercatore Rufo è tornato con una sacca misteriosa.' },
          { name: 'Rufo', voice: 'cercatore avido e lamentoso, giura sempre sulla sua povera madre', attitude: 'diffidente', knows: 'Ha rubato un nido di uova degli uomini lucertola per venderle a un collezionista di Portacalce.' }
        ],
        advanceCondition: "La prima radice è libera (con le uova restituite o con la forza) e i personaggi trovano la porta di corteccia del Portale delle Radici.",
        nextSceneId: 'p2',
        encounter: { map: 'bosco', mapName: 'Radice della Palude', foes: [{ name: 'Uomo lucertola', key: 'Uomo lucertola', n: 2 }] },
        quickActions: ['Seguo Ombretta lungo le passerelle', 'Osservo il comportamento degli uomini lucertola', 'Controllo la tenda di Rufo']
      },
      {
        id: 'p2',
        title: 'Spedizione 2: Il Portale delle Radici',
        readAloud:
          "La porta di corteccia si apre su un tunnel di radici intrecciate, così fitte da sembrare muri tessuti a mano. Una luce verde e morbida filtra da muschi luminosi, e l'aria è calda e umida come un respiro. Dopo cento passi il tunnel sbuca in una sala rotonda dove un arco di pietra, coperto di rune a forma di foglia, incornicia un velo di luce che ondeggia come acqua. Intorno all'arco piccoli cespugli si muovono. Non c'è vento.",
        dmNotes:
          "Episodio autoconclusivo. I cespugli sono quattro arbusti risvegliati, guardiani del portale: attaccano chi tocca l'arco senza «salutare la foresta» (Natura o Religione CD 12 per capire dalle rune che bisogna posare a terra qualcosa di vivo, un seme, un fiore o anche una goccia del proprio sangue). Il velo di luce è un portale di breve raggio che porta all'interno delle rovine, nella Biblioteca delle Foglie (Arcano CD 11 per capirlo). Funziona solo dall'alba al tramonto (Indagare CD 13 sulle rune). Ombretta si rifiuta di attraversarlo: «La mia paga finisce qui». Tornati al campo, la notizia del portale attira l'attenzione di Bertilla Marcescenza, una studiosa che offre 50 monete d'oro per ogni libro intatto della biblioteca.",
        npcs: [
          { name: 'Bertilla Marcescenza', voice: 'studiosa elegante e gentile, troppo interessata ai dettagli', attitude: 'neutrale', knows: 'Cerca un libro preciso nella Biblioteca delle Foglie, il Codice della Linfa, e non dice perché.' }
        ],
        advanceCondition: "I guardiani del portale sono placati o sconfitti e i personaggi imparano a usare il portale verso la Biblioteca delle Foglie.",
        nextSceneId: 'p3',
        encounter: { map: 'bosco', mapName: 'Sala del Portale', foes: [{ name: 'Arbusto risvegliato', key: 'Arbusto risvegliato', n: 4 }] },
        quickActions: ['Studio le rune a forma di foglia', 'Poso un seme ai piedi dell’arco', 'Osservo i cespugli che si muovono']
      },
      {
        id: 'p3',
        title: 'Spedizione 3: La Biblioteca delle Foglie',
        readAloud:
          "Attraversato il velo di luce vi trovate in una sala altissima scavata nel legno vivo, con scaffali che salgono a spirale lungo le pareti come i cerchi di un tronco. I libri non sono di carta: sono fasci di foglie pressate, verdi, rosse e dorate, legati con fili d'erba. Molti si sono seccati e sbriciolati, ma altri sembrano appena raccolti. In alto, tra le travi di radice, pendono decine di sacche nere e coriacee. Una di loro si apre, e due ali grandi come mantelli si spiegano nel buio.",
        dmNotes:
          "Episodio autoconclusivo. Due pipistrelli giganti dormono tra le travi; si svegliano con la luce intensa o con i rumori forti. La biblioteca contiene il Codice della Linfa (Indagare CD 13 per trovarlo tra gli scaffali alti; Atletica CD 12 per arrampicarsi): racconta che i druidi abbandonarono Radiceprofonda quando il cuore dell'albero fu avvelenato da uno di loro, il druido Corvino, che voleva l'immortalità; la corruzione dorme ancora nel Cuore (Spedizione 5). Altri tre libri intatti valgono 50 monete d'oro ciascuno per Bertilla. Intuizione CD 14 quando si consegna il Codice: Bertilla è una discendente di Corvino e vuole completare il suo lavoro. Se i personaggi tengono il Codice, Bertilla tenta di comprarlo a 200 monete d'oro, poi di rubarlo.",
        npcs: [],
        advanceCondition: "I personaggi trovano il Codice della Linfa (e decidono a chi affidarlo) e tornano al campo.",
        nextSceneId: 'p4',
        encounter: { map: 'grotta', mapName: 'Biblioteca delle Foglie', foes: [{ name: 'Pipistrello gigante', key: 'Pipistrello gigante', n: 2 }] },
        quickActions: ['Cerco il Codice della Linfa sugli scaffali', 'Abbasso la lanterna per non svegliare le sacche nere', 'Mi arrampico sugli scaffali a spirale']
      },
      {
        id: 'p4',
        title: 'Spedizione 4: Il Nido sotto la Quercia',
        readAloud:
          "Due cercatori non sono tornati dalla radice nord, e Ombretta, stavolta, viene con voi senza chiedere la paga. La radice nord scende in profondità, fino a una caverna dove una quercia sotterranea, bianca come un osso, cresce al buio. I suoi rami sono avvolti da ragnatele spesse come lenzuola, e tra le ragnatele pendono bozzoli grandi quanto un uomo. Uno dei bozzoli si muove, e una voce soffocata chiede aiuto. Sopra di voi, qualcosa di grosso cammina sul soffitto senza fare rumore.",
        dmNotes:
          "Episodio autoconclusivo. Due ragni giganti hanno fatto il nido sulla quercia bianca, attirati dalla corruzione che sale dal Cuore. Nei bozzoli: i due cercatori dispersi (vivi ma avvelenati, 1 PF) e il corpo di un terzo, con addosso una lettera di Bertilla che gli ordinava di prendere «un ramo della quercia bianca per il rito». Tagliare un bozzolo richiede un'azione; le ragnatele sono terreno difficile e chi le tocca deve superare un TS Destrezza CD 12 o restare trattenuto. Bruciarle funziona, ma il fumo fa svegliare i ragni subito. Natura CD 13: la quercia bianca è malata, le sue radici portano verso il Cuore di Radiceprofonda, dove la corruzione è più forte. Ombretta, salvati i cercatori, decide di accompagnare il gruppo nell'ultima spedizione.",
        npcs: [
          { name: 'Ombretta', voice: 'seria per la prima volta, senza la foglia di menta', attitude: 'amico', knows: 'Uno dei cercatori dispersi è suo fratello Ciro; ha visto Bertilla parlare di notte con qualcosa nella palude.' }
        ],
        advanceCondition: "I ragni sono sconfitti, i cercatori dispersi sono salvati e i personaggi scoprono il piano di Bertilla.",
        nextSceneId: 'p5',
        encounter: { map: 'grotta', mapName: 'Nido sotto la Quercia Bianca', foes: [{ name: 'Ragno gigante', key: 'Ragno gigante', n: 2 }] },
        quickActions: ['Taglio il bozzolo che chiede aiuto', 'Guardo verso il soffitto della caverna', 'Brucio le ragnatele con la torcia']
      },
      {
        id: 'p5',
        title: 'Spedizione 5: Il Cuore di Radiceprofonda',
        readAloud:
          "Il cuore dell'albero è una caverna sferica nel legno vivo, grande come una piazza, attraversata da vene di linfa che pulsano di luce ambrata. Al centro dovrebbe esserci il nucleo dell'albero: un globo di legno lucido come il miele. Ma il globo è nero, venato di grigio, e la linfa che ne esce cola a terra come catrame. Davanti al globo, Bertilla Marcescenza tiene aperto il Codice della Linfa e recita a voce alta. Intorno a lei il legno si torce, e un albero intero si stacca dalla parete, apre due occhi di resina e avanza verso di voi.",
        dmNotes:
          "Episodio finale. Bertilla (statistiche da cultista) vuole completare il rito del suo antenato Corvino: trasferire la vita di Radiceprofonda in sé stessa. Un albero risvegliato e due arbusti risvegliati, corrotti, la difendono (con un solo eroe niente arbusti e l'albero ha 40 PF). Ogni round di rito il globo si annerisce ancora: dopo cinque round l'albero colossale comincia a morire e il campo dei cercatori sarà in pericolo. Interrompere la lettura (colpirla, strapparle il Codice con Atletica contrapposta) rallenta il rito. Purificare il cuore: posare sul globo il ramo della quercia bianca o qualcosa di vivo e recitare il controrito scritto nell'ultima pagina del Codice (Religione o Natura CD 13, tre successi prima di tre fallimenti). Purificato il cuore, l'albero risvegliato torna parete e la palude si rischiara. Ricompensa: la gratitudine del campo, 150 monete d'oro di reliquie e un seme di Radiceprofonda che germoglia dove serve.",
        npcs: [
          { name: 'Bertilla Marcescenza', voice: 'non più gentile: parla con due voci, la sua e quella secca di un vecchio', attitude: 'ostile', knows: 'Il rito di Corvino le darà la vita dell’albero; se viene interrotta troppe volte, la corruzione si ritorce contro di lei.' }
        ],
        advanceCondition: "Il cuore di Radiceprofonda è purificato e Bertilla è fermata: la serie di spedizioni è conclusa.",
        nextSceneId: '',
        encounter: { map: 'bosco', mapName: 'Cuore di Radiceprofonda', foes: [{ name: 'Albero risvegliato', key: 'Albero risvegliato', n: 1 }, { name: 'Arbusto risvegliato', key: 'Arbusto risvegliato', n: 2 }] },
        quickActions: ['Strappo il Codice dalle mani di Bertilla', 'Poso il ramo della quercia bianca sul globo', 'Affronto l’albero risvegliato']
      }
    ]
  }
];

/* esempio mostrato nella scheda «Incolla il tuo Copione» */
const SCRIPT_SAMPLE = `Scena 1: Il villaggio in fiamme
Il fumo si vede da lontano: il villaggio di Pratofondo brucia, e sulla strada fuggono famiglie con i carri carichi.
Segreto: i predoni cercano il sigillo nascosto nel pozzo del mulino. Percezione CD 12 per vedere il capo.
PNG: Anna la mugnaia | voce: affannata | atteggiamento: amico | sa: dove è nascosto il sigillo
Scontro: 3 Bandito @ strada
Avanza: i predoni sono messi in fuga e il sigillo è recuperato.
Azioni: Aiuto le famiglie in fuga; Corro verso il mulino; Affronto i predoni

Scena 2: La torre del capo predone
…`;

Object.assign(C.Data, { CAMPAIGNS, CAMPAIGN_CATEGORIES, FIDELITY_MODES, IRON_TEMPERATURE, SCRIPT_RULES, IRON_RULES, SCRIPT_LIMITS, SCRIPT_SAMPLE });
})(window.Cronache);

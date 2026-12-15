/* =====================================================================================
   CRONACHE — data/campaigns.js
   Campagne Pronte Multi-Scena (Fase 8): quattro moduli d'avventura originali, compatibili con le regole
   SRD 5.1, da giocare scena dopo scena con il Narratore Fedele al Copione (js/ai/script.js).
   Ogni modulo: id, title, subtitle, levelRange, tone (etichetta), toneId (Data.NARRATIVE_TONES), category
   (Data.CATEGORIES), synopsis (pubblica: la vede chi sceglie la campagna nella Taverna) e scenes, dove ogni
   scena ha:
     id, title, readAloud (testo da leggere all'ingresso, pubblico quando viene narrato),
     dmNotes (segreti, indizi, prove e CD: SOLO per il Master), npcs [{ name, voice, attitude, knows }],
     advanceCondition + nextSceneId ('' = ultima scena), encounter (null oppure { map, mapName, foes:
     [{ name, key, n }] } con key = nome del bestiario SRD di data/bestiary.js), quickActions (3 azioni).
   Il copione resta sul dispositivo del Master: la partita salva una copia in game.scriptCampaign, che
   js/net/sync.js non spedisce mai (dei dati statici i dispositivi vedono solo la sinossi della Taverna).
   SCRIPT_RULES sono le regole ferree della Modalità Copione Fedele (system prompt statico); SCRIPT_LIMITS
   i limiti usati da Core.cleanScriptCampaign e dall'importazione di un copione personale.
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
  CUSTOM_TEXT_MIN: 40
};

const SCRIPT_RULES = `MODALITÀ COPIONE FEDELE (regole ferree, valgono più di ogni altra indicazione sulla trama)
Stai narrando un'avventura già scritta: il copione qui sotto è legge. Sei il Narratore fedele della storia, non il suo autore.
- Non inventare luoghi, PNG con un nome, oggetti magici, fazioni o svolte di trama fuori dal copione. Puoi aggiungere solo dettagli sensoriali, comparse senza nome e reazioni coerenti con la scena.
- Interpreta i PNG della scena corrente seguendo le loro schede (voce, atteggiamento, ciò che sanno): rivelano solo ciò che sanno, e solo quando i personaggi se lo guadagnano con domande, prove o scelte.
- Guida i giocatori attraverso gli indizi e le prove della scena corrente (CD indicate nelle note) senza risolvere nulla al posto loro. Se escono dal copione, riportali dentro la scena con conseguenze plausibili (Fail Forward), mai con un muro invisibile.
- Le NOTE SEGRETE DEL MASTER non vanno mai lette o citate: falle emergere solo attraverso ciò che i personaggi osservano, chiedono o tirano.
- Non conosci le scene future e non devi anticiparle: non descrivere luoghi o fatti che non sono nella scena corrente.
- Se scoppia lo SCONTRO PREVISTO, usa quei nemici con quei nomi (con i soliti tag di iniziativa e di attacco); non aggiungerne altri.
- Quando la CONDIZIONE PER AVANZARE è soddisfatta, scrivi dentro il blocco <regia> una riga con il solo tag [AVANZA_SCENA] e chiudi la narrazione con un breve passaggio verso ciò che viene dopo, senza descriverlo: il programma pubblica l'introduzione della scena successiva. Non scrivere mai [AVANZA_SCENA] fuori dalla regia e non usarlo prima che la condizione sia davvero soddisfatta.`;

/* ---------------------------------------------------------------- moduli */
const CAMPAIGNS = [
  {
    id: 'roccaferro',
    title: 'Le Miniere Dimenticate di Roccaferro',
    subtitle: 'Avventura classica di frontiera',
    levelRange: '1–3',
    tone: 'Epico classico',
    toneId: 'epico',
    category: 'Fantasy classico',
    synopsis:
      "Un carro di provviste deve arrivare a Roccaferro, villaggio minerario ai margini delle Colline Grigie. Il mercante Tobia Salmastro cerca una scorta: lungo la Strada del Sale i goblin tendono agguati, in paese qualcuno semina paura e sotto la montagna dorme una forgia che i nani hanno dimenticato da tre secoli. Chi la riaccenderà, e per farne che cosa?",
    scenes: [
      {
        id: 'r1',
        title: "Scena 1: L'Imboscata sulla Strada del Sale",
        readAloud:
          "Da due giorni il carro di Tobia Salmastro cigola lungo la Strada del Sale, tra colline coperte di erica e sassi bianchi come ossa. Il mercante canticchia, il mulo sbuffa, l'aria sa di polvere e di pioggia lontana. Poi, dietro una curva, la strada è sbarrata: due cavalli morti giacciono di traverso, ancora sellati, con frecce dalle penne nere piantate nei fianchi. Tobia smette di cantare. Dai cespugli di ginepro, a destra e a sinistra, arriva un fruscio che non è il vento.",
        dmNotes:
          "I cavalli appartenevano a Edda Fiordiferro, socia nana di Tobia, partita un giorno prima con la mappa della vecchia miniera: i goblin l'hanno catturata. Tre goblin (due nei cespugli a destra, uno a sinistra) attaccano appena qualcuno si avvicina ai cavalli; Percezione CD 12 per notarli prima e non essere sorpresi. Se uno dei goblin resta l'ultimo vivo fugge verso nord: catturato, rivela (Intimidire o Persuasione CD 10) che «la nana barbuta» è al covo del capo Zannarotta. Sulle selle: le iniziali E.F. e una borsa vuota (la mappa non c'è). Sopravvivenza CD 10: tracce di piedi piccoli e di un corpo trascinato verso il Sentiero dei Rovi. Con un solo eroe riduci i goblin a due.",
        npcs: [
          { name: 'Tobia Salmastro', voice: 'chiacchierone, ride per nervosismo, intercala «per tutte le saline!»', attitude: 'amico', knows: 'Edda è la sua socia: doveva aspettarlo a Roccaferro con la mappa della miniera di famiglia; paga 10 monete d\'oro a testa per la scorta.' }
        ],
        advanceCondition: "I goblin sono sconfitti o messi in fuga e i personaggi scoprono che Edda è stata rapita, decidendo di seguirne le tracce verso il covo.",
        nextSceneId: 'r2',
        encounter: { map: 'strada', mapName: 'Strada del Sale', foes: [{ name: 'Goblin', key: 'Goblin', n: 3 }] },
        quickActions: ['Mi avvicino ai cavalli morti con cautela', 'Scruto i cespugli di ginepro', 'Proteggo Tobia e il carro']
      },
      {
        id: 'r2',
        title: 'Scena 2: Il Sentiero dei Rovi',
        readAloud:
          "Le tracce lasciano la strada e si infilano in un sentiero stretto, soffocato dai rovi e dai noccioli. Qui il sole arriva a chiazze verdi e il silenzio ha un peso strano: niente uccelli, niente insetti. Sui rami bassi pendono stracci annodati e ossicini legati con lo spago, come campanelle senza suono. Più avanti il sentiero scende verso un torrente, e sulla riva fangosa le impronte si moltiplicano.",
        dmNotes:
          "Gli stracci annodati sono segnali dei goblin: uno spago teso attraverso il sentiero (Percezione CD 12) fa cadere una rete di rovi (TS Destrezza CD 11 o trattenuto, 1d4 perforanti) e suona le ossa, attirando due lupi addestrati dai goblin. Indagare o Sopravvivenza CD 12 sulla riva: le impronte risalgono il torrente fino a una cascata, dietro cui si apre il covo (l'ingresso secco è sul fianco sinistro, l'altro passa nell'acqua gelida). Un goblin sentinella dorme su un masso: chi lo coglie di sorpresa entra nel covo senza allarme.",
        npcs: [],
        advanceCondition: "I personaggi raggiungono la cascata e trovano l'ingresso del covo dei goblin, scegliendo come entrare.",
        nextSceneId: 'r3',
        encounter: { map: 'bosco', mapName: 'Sentiero dei Rovi', foes: [{ name: 'Lupo', key: 'Lupo', n: 2 }] },
        quickActions: ['Cerco trappole lungo il sentiero', 'Seguo le impronte sulla riva del torrente', 'Avanzo in silenzio tra i rovi']
      },
      {
        id: 'r3',
        title: 'Scena 3: Il Covo di Zannarotta',
        readAloud:
          "Dietro il velo della cascata la roccia si apre in una grotta umida che puzza di fumo, grasso rancido e cane bagnato. Torce storte gettano ombre tremanti su mucchi di ossa e sacchi rubati. Da una sala più in fondo arriva una voce cavernosa che ride, e una seconda voce, roca e furiosa, che risponde con un'imprecazione in nanico. Qualcuno, laggiù, sta battendo un elmo contro le sbarre di una gabbia.",
        dmNotes:
          "Zannarotta è un bugbear che comanda tre goblin; tiene Edda in una gabbia di legno nella sala del fuoco e la mappa della forgia infilata nella cintura. Furtività CD 12 per arrivare alla sala senza allarme; Inganno o Intimidire CD 13 per convincere i goblin che Zannarotta li ha traditi (due di loro cambiano lato). Zannarotta è vigliacco: sotto metà PF tratta, offrendo la mappa in cambio della vita. Edda, liberata, rivela che a Roccaferro la banda della Fiamma Rossa cerca la stessa mappa e che il loro capo «parla come un fabbro». Con un solo eroe Zannarotta ha due goblin.",
        npcs: [
          { name: 'Zannarotta', voice: 'cavernosa, lenta, ride delle proprie battute', attitude: 'ostile', knows: 'Un uomo con il grembiule di cuoio gli ha promesso armi in cambio della nana e della sua mappa.' },
          { name: 'Edda Fiordiferro', voice: 'secca, orgogliosa, impreca in nanico', attitude: 'amico', knows: 'La mappa porta alla Forgia Perduta dei suoi antenati, sotto la miniera abbandonata di Roccaferro; la Fiamma Rossa la cerca.' }
        ],
        advanceCondition: "Edda è liberata e la mappa della Forgia Perduta è nelle mani dei personaggi (o di Edda); il gruppo riparte verso Roccaferro.",
        nextSceneId: 'r4',
        encounter: { map: 'grotta', mapName: 'Covo di Zannarotta', foes: [{ name: 'Zannarotta', key: 'Bugbear', n: 1 }, { name: 'Goblin', key: 'Goblin', n: 3 }] },
        quickActions: ['Mi avvicino furtivo alla sala del fuoco', 'Cerco di liberare la prigioniera', 'Sfido Zannarotta a parlamentare']
      },
      {
        id: 'r4',
        title: 'Scena 4: Roccaferro, il Villaggio Spaventato',
        readAloud:
          "Roccaferro si arrampica sul fianco della collina: case di pietra scura, tetti di ardesia, il pozzo della vecchia miniera sbarrato da assi inchiodate. Le porte si chiudono al vostro passaggio. Davanti alla taverna Il Piccone Allegro sventola un drappo rosso legato a un palo, e dentro, oltre i vetri appannati, quattro figure armate ridono troppo forte. Una donna dai capelli grigi, con la fascia da sindaca sul petto, vi fa cenno di sbrigarvi a entrare nel municipio.",
        dmNotes:
          "La sindaca Orsola Vetrice racconta che la banda della Fiamma Rossa (quattro banditi) taglieggia il villaggio da un mese e cerca «la porta di sotto». Il capo è Malvo Brace, fabbro cacciato dalla gilda di Roccaferro: vuole riaccendere la Forgia Perduta per forgiare armi da vendere ai signori della guerra. Alla taverna i banditi provocano una rissa se vedono Edda (Intuizione CD 12: uno di loro, Pino, è terrorizzato e parlerebbe in cambio di protezione). Pino o un bandito catturato (Persuasione CD 12) rivela che Malvo è già sceso nella miniera dal pozzo sud con una chiave runica rubata. La mappa di Edda mostra la sala della forgia e un passaggio sicuro (Storia o Indagare CD 11 per leggerla).",
        npcs: [
          { name: 'Orsola Vetrice', voice: 'pacata, stanca, sceglie le parole come monete', attitude: 'amico', knows: 'La Fiamma Rossa cerca la porta sotto la miniera; il loro capo è Malvo Brace, l\'ex fabbro del villaggio.' },
          { name: 'Pino', voice: 'balbetta, abbassa sempre lo sguardo', attitude: 'diffidente', knows: 'Malvo è sceso nella miniera dal pozzo sud con una chiave di pietra coperta di rune.' }
        ],
        advanceCondition: "La banda della Fiamma Rossa a Roccaferro è sconfitta o neutralizzata e i personaggi sanno che Malvo è sceso nella miniera, decidendo di inseguirlo.",
        nextSceneId: 'r5',
        encounter: { map: 'taverna', mapName: 'Il Piccone Allegro', foes: [{ name: 'Bandito', key: 'Bandito', n: 4 }] },
        quickActions: ['Ascolto il racconto della sindaca', 'Entro nella taverna a viso aperto', 'Cerco il bandito più spaventato']
      },
      {
        id: 'r5',
        title: 'Scena 5: La Forgia Perduta',
        readAloud:
          "Il pozzo sud scende per cento gradini scavati nella roccia viva, fino a una galleria dove il freddo diventa, piano piano, calore. Le pareti si coprono di rune nane che si accendono di rosso al vostro passaggio. In fondo si apre una sala immensa: un'incudine grande come un carro, mantici di cuoio pietrificato e, al centro, una fornace che pulsa come un cuore che si risveglia. Davanti alla fiamma un uomo con il grembiule di cuoio alza una chiave di pietra, e accanto a lui un'armatura vuota volta l'elmo verso di voi.",
        dmNotes:
          "Malvo Brace ha usato la chiave runica per risvegliare il Guardiano della Forgia (armatura animata) e due scheletri di antichi fabbri, che ora obbediscono a chi tiene la chiave. Strappargliela (Atletica contro Atletica, o un attacco che lo disarmi) fa obbedire il Guardiano a chi la impugna. Edda può leggere le rune (o Arcano CD 13): pronunciando il nome del suo antenato, Durgan, la forgia si spegne e i guardiani tornano polvere. Malvo si arrende sotto metà PF e chiede pietà: è un uomo amareggiato, non un assassino. Finale: la forgia sigillata o affidata a Edda e al villaggio; Tobia paga la scorta e Orsola offre ai personaggi un posto d'onore a Roccaferro.",
        npcs: [
          { name: 'Malvo Brace', voice: 'rauca, rabbiosa, sbatte le parole come martellate', attitude: 'ostile', knows: 'La chiave runica comanda i guardiani; la forgia, riaccesa, forgia acciaio che non si spezza.' },
          { name: 'Edda Fiordiferro', voice: 'secca, orgogliosa, la voce le trema davanti alla forgia', attitude: 'amico', knows: 'Il nome dell\'antenato Durgan, inciso sull\'incudine, è la parola che spegne la forgia.' }
        ],
        advanceCondition: "Malvo è sconfitto, arreso o convinto, e la Forgia Perduta è spenta, sigillata o affidata a Edda: l'avventura si conclude.",
        nextSceneId: '',
        encounter: { map: 'grotta', mapName: 'La Forgia Perduta', foes: [{ name: 'Guardiano della Forgia', key: 'Armatura animata', n: 1 }, { name: 'Scheletro', key: 'Scheletro', n: 2 }, { name: 'Malvo Brace', key: 'Bandito', n: 1 }] },
        quickActions: ['Provo a strappare la chiave a Malvo', 'Chiedo a Edda di leggere le rune', 'Parlo a Malvo per fermarlo']
      }
    ]
  },
  {
    id: 'castelnebbia',
    title: 'La Maledizione di Castel Nebbia',
    subtitle: 'Horror gotico in una valle senza sole',
    levelRange: '2–4',
    tone: 'Cupo / Gothic',
    toneId: 'cupo',
    category: 'Horror gotico',
    synopsis:
      "Nella valle di Valbruma la nebbia non si alza da trent'anni. Le campane della cappella tacciono, i bambini non escono dopo il tramonto e il castello dei conti di Nebbia, lassù sulla rupe, ha di nuovo una finestra illuminata. Ora è scomparsa una ragazza, e qualcuno ha scritto ai forestieri una lettera senza firma: «Venite prima della luna nuova».",
    scenes: [
      {
        id: 'n1',
        title: 'Scena 1: La Strada nella Nebbia',
        readAloud:
          "La carrozza vi lascia al bivio di pietra e riparte di corsa, senza chiedere il resto. Davanti a voi la strada scende nella valle e sparisce dentro una nebbia così densa da sembrare lana. Gli alberi sono neri, spogli, piegati tutti nella stessa direzione. Da qualche parte, lontano, suona una campana: un solo rintocco, lento, sbagliato. Poi, tra i tronchi, due occhi gialli si accendono. Altri due. Altri ancora.",
        dmNotes:
          "Tre lupi affamati, spinti dalla nebbia innaturale, attaccano chi si attarda (Percezione CD 13 per vederli in tempo). La campana suona da sola: è la cappella di Valbruma, le cui campane sono state legate dal prete trent'anni fa; una corda si è spezzata ieri notte, quando è sparita Lisetta. Lungo la strada (Indagare CD 12) c'è un nastro azzurro impigliato in un rovo: è di Lisetta, la ragazza scomparsa. La lettera senza firma l'ha scritta Padre Anselmo, che non osa parlare apertamente.",
        npcs: [],
        advanceCondition: "I lupi sono respinti o evitati e i personaggi raggiungono il villaggio di Valbruma e la sua locanda.",
        nextSceneId: 'n2',
        encounter: { map: 'bosco', mapName: 'Strada nella Nebbia', foes: [{ name: 'Lupo', key: 'Lupo', n: 3 }] },
        quickActions: ['Mi metto spalla a spalla con i compagni', 'Accendo una torcia contro la nebbia', 'Raccolgo il nastro azzurro impigliato nel rovo']
      },
      {
        id: 'n2',
        title: 'Scena 2: La Locanda del Corvo Bianco',
        readAloud:
          "La locanda del Corvo Bianco è l'unica casa con le finestre accese. Dentro, il fuoco scoppietta ma nessuno ride: una decina di valligiani vi guardano entrare e smettono di parlare tutti insieme. Sopra ogni porta pendono trecce d'aglio e rametti di biancospino. Dietro il bancone, una donna magra con le maniche rimboccate asciuga un boccale che è già asciutto. «Le stanze costano il doppio» dice senza alzare gli occhi. «E dopo il tramonto la porta resta chiusa. Per tutti.»",
        dmNotes:
          "Ilaria Morteo, la locandiera, è la madre di Lisetta: finge freddezza perché il conte ha minacciato di prendersi anche l'altro figlio se lei parla. Intuizione CD 13: ha pianto da poco e stringe un rosario. Persuasione CD 14 (CD 10 se le mostrano il nastro azzurro) per farla parlare: Lisetta è stata «chiamata» dalla nebbia, è uscita a piedi nudi verso la cappella. Il vecchio Bertoldo, ubriaco, racconta a chi gli offre da bere che trent'anni fa il conte Ottavio di Nebbia «morì e non si decise a restare morto». A mezzanotte due pipistrelli giganti sbattono contro le imposte: se qualcuno apre, entrano.",
        npcs: [
          { name: 'Ilaria Morteo', voice: 'tagliente, frasi brevi, si incrina quando parla dei figli', attitude: 'diffidente', knows: 'Lisetta è uscita in trance verso la cappella; il conte minaccia la sua famiglia; Padre Anselmo sa qualcosa.' },
          { name: 'Bertoldo', voice: 'impastata, ride e piange insieme, ripete le parole', attitude: 'neutrale', knows: 'Il conte Ottavio è morto trent\'anni fa ed è tornato; la sua famiglia è sepolta nella cripta sotto la cappella.' }
        ],
        advanceCondition: "I personaggi scoprono che Lisetta è andata verso la cappella e che i conti di Nebbia sono sepolti nella cripta sotto di essa, e decidono di andarci.",
        nextSceneId: 'n3',
        encounter: { map: 'taverna', mapName: 'Locanda del Corvo Bianco', foes: [{ name: 'Pipistrello gigante', key: 'Pipistrello gigante', n: 2 }] },
        quickActions: ['Mostro il nastro azzurro alla locandiera', 'Offro da bere al vecchio ubriaco', 'Osservo chi evita il mio sguardo']
      },
      {
        id: 'n3',
        title: 'Scena 3: La Cappella delle Campane Mute',
        readAloud:
          "La cappella di Valbruma sta in cima al cimitero, tra lapidi inclinate come denti storti. Le campane, lassù, sono legate con catene arrugginite; una pende libera e oscilla piano, senza vento. La porta è socchiusa. Dentro, le candele sono tutte spente tranne una, davanti all'altare, dove un prete anziano prega in ginocchio con la fronte sul marmo. Alle sue spalle, sul pavimento, la lastra di una tomba è stata spostata di un palmo, e dal buio sale un odore di terra smossa.",
        dmNotes:
          "Padre Anselmo ha scritto la lettera: sa che il conte Ottavio è una progenie vampirica, e che sotto la cappella c'è la cripta dei di Nebbia con un passaggio che sale al castello. Ha paura ma aiuta chi gli dimostra coraggio. Dalla lastra smossa salgono due zombi (servi del conte) appena i personaggi si avvicinano all'altare. Nel leggio (Indagare CD 12) c'è il diario del conte Valerio, padre di Ottavio: «il rosario di Santa Ilde l'ha tenuto lontano una volta; è sepolto con mia moglie». Religione CD 12: l'acqua della fonte, benedetta, ferisce i non morti (1d6 radiosi, tre fiale). Anselmo consegna la chiave di ferro della cripta.",
        npcs: [
          { name: 'Padre Anselmo', voice: 'sussurrata, tremante, cita i salmi a metà', attitude: 'amico', knows: 'Ottavio di Nebbia è un non morto; la cripta sotto la cappella sale al castello; il rosario di Santa Ilde è sepolto con la contessa.' }
        ],
        advanceCondition: "I personaggi ottengono la chiave della cripta (o aprono la lastra) e sanno del rosario di Santa Ilde, scendendo nella cripta.",
        nextSceneId: 'n4',
        encounter: { map: 'tempio', mapName: 'Cappella delle Campane Mute', foes: [{ name: 'Zombi', key: 'Zombi', n: 2 }] },
        quickActions: ['Mi avvicino al prete in preghiera', 'Esamino la lastra spostata', 'Sfoglio il libro sul leggio']
      },
      {
        id: 'n4',
        title: 'Scena 4: La Cripta dei di Nebbia',
        readAloud:
          "La scala di pietra scende nella cripta, e il freddo vi morde le caviglie come acqua di fiume. Nicchie scavate nelle pareti custodiscono generazioni di conti, avvolti in sudari grigi; qualcuno è stato strappato dal suo posto e gettato a terra. In fondo, oltre un arco decorato con pipistrelli di pietra, una ragazza in camicia da notte siede immobile su un sarcofago, con lo sguardo vuoto. Canta a bocca chiusa una ninna nanna. Nell'ombra, qualcosa si nutre rumorosamente.",
        dmNotes:
          "La ragazza è Lisetta, in trance: risponde solo se qualcuno le canta la stessa ninna nanna o la chiama come la chiama sua madre, «passerotto» (Persuasione CD 13, vantaggio con il nastro). Due ghoul, antichi servitori della famiglia, si nutrono nelle nicchie e attaccano chi si avvicina al sarcofago. Il sarcofago su cui siede Lisetta è quello della contessa Ilde: dentro, il rosario d'argento (contro Ottavio: vantaggio ai TS contro il suo fascino e, brandito, lo costringe a indietreggiare). Dietro il sarcofago, una scala a chiocciola sale al castello. Se Lisetta viene svegliata racconta che il conte vuole sposarla «alla luna nuova», cioè stanotte.",
        npcs: [
          { name: 'Lisetta Morteo', voice: 'sognante, canticchia, parla come una bambina', attitude: 'neutrale', knows: 'Il conte la vuole sposare stanotte nella sala grande del castello; lui teme la luce delle campane.' }
        ],
        advanceCondition: "Lisetta è salvata o messa al sicuro e i personaggi hanno il rosario di Santa Ilde (o un'altra arma contro il conte), salendo verso il castello.",
        nextSceneId: 'n5',
        encounter: { map: 'dungeon', mapName: 'Cripta dei di Nebbia', foes: [{ name: 'Ghoul', key: 'Ghoul', n: 2 }] },
        quickActions: ['Canto piano la ninna nanna a Lisetta', 'Apro il sarcofago della contessa', 'Affronto ciò che si muove nell\'ombra']
      },
      {
        id: 'n5',
        title: 'Scena 5: Il Signore della Notte',
        readAloud:
          "La scala sbuca nella sala grande di Castel Nebbia. Cento candele nere bruciano senza fumo, e la loro luce non scalda. Una tavola è apparecchiata per due, con calici pieni di un vino troppo scuro. In fondo alla sala, davanti a una vetrata rotta da cui entra la nebbia, un uomo alto e pallido si volta lentamente. È giovane, bellissimo, vestito come trent'anni fa. «Ospiti» dice, e sorride mostrando i denti. «Proprio stanotte. Che maleducazione.» Dalle travi, ali di cuoio si aprono nel buio.",
        dmNotes:
          "Il conte Ottavio di Nebbia, il Signore della Notte, è una progenie vampirica (non un vampiro antico: è vulnerabile). Lo servono due pipistrelli giganti. All'inizio parla, cerca di comprare i personaggi o di affascinarne uno (TS Saggezza CD 13, vantaggio con il rosario). Il rosario brandito lo fa indietreggiare; l'acqua benedetta gli infligge 2d6 radiosi. Se qualcuno libera le campane della cappella (Padre Anselmo può farlo se avvisato, oppure un PG torna indietro) il rintocco lo indebolisce: svantaggio ai tiri per colpire finché suonano. Alla luce dell'alba (tra un'ora) brucia. Finale: la nebbia si alza dalla valle per la prima volta in trent'anni e Ilaria riabbraccia la figlia.",
        npcs: [
          { name: 'Ottavio di Nebbia', voice: 'vellutata, ironica, non alza mai la voce; diventa un sibilo quando è ferito', attitude: 'ostile', knows: 'Teme il rosario di Santa Ilde, le campane della cappella e l\'alba; vuole Lisetta come sposa e serva.' }
        ],
        advanceCondition: "Il conte Ottavio è distrutto, messo in fuga dall'alba o imprigionato e la maledizione si spezza: l'avventura si conclude.",
        nextSceneId: '',
        encounter: { map: 'dungeon', mapName: 'Sala grande di Castel Nebbia', foes: [{ name: 'Ottavio di Nebbia', key: 'Progenie vampirica', n: 1 }, { name: 'Pipistrello gigante', key: 'Pipistrello gigante', n: 2 }] },
        quickActions: ['Alzo il rosario di Santa Ilde contro il conte', 'Rispondo al conte per prendere tempo', 'Corro verso la vetrata rotta']
      }
    ]
  },
  {
    id: 'cripta',
    title: 'Il Segreto della Cripta Sommersa',
    subtitle: 'Dungeon crawl ed enigmi runici',
    levelRange: '1–3',
    tone: 'Esplorazione e enigmi',
    toneId: 'epico',
    category: 'Esplorazione di dungeon',
    synopsis:
      "La bassa marea più profonda del secolo ha scoperto, sulla costa di Punta Salsa, i gradini di un tempio dedicato a un dio del mare dimenticato. Gli studiosi parlano di una Perla della Marea capace di calmare le tempeste; i pescatori parlano di luci verdi sotto l'acqua. Avete sei ore prima che il mare si riprenda tutto.",
    scenes: [
      {
        id: 'c1',
        title: "Scena 1: La Discesa nell'Acqua Nera",
        readAloud:
          "I gradini scendono dentro la scogliera, viscidi di alghe, e a ogni passo il rumore delle onde si fa più lontano. In fondo, una porta di pietra verde alta tre uomini chiude il passaggio. Al centro, tre dischi di pietra girevoli portano incise delle rune che brillano debolmente sotto l'acqua che vi arriva alle caviglie: un'onda, una luna, una chiave. Sopra la porta, una scritta in un alfabeto antico corre attorno a un occhio scolpito. Dietro di voi, nell'acqua bassa, qualcosa squittisce.",
        dmNotes:
          "Tre ratti giganti, annidati nelle crepe, attaccano chi resta immobile troppo a lungo nell'acqua. La scritta (Arcano o Storia CD 12, oppure Marinella la legge in un minuto) dice: «La luna chiama l'onda, l'onda apre la chiave». I dischi vanno ruotati in quell'ordine: luna, onda, chiave. Ordine sbagliato: un getto d'acqua gelida (TS Costituzione CD 11 o 1d4 danni da freddo) e i dischi tornano a zero. La marea risale: hanno circa sei ore di gioco, che la studiosa ricorda ogni tanto.",
        npcs: [
          { name: 'Marinella Vescovi', voice: 'entusiasta, parla in fretta, usa parole difficili e poi le spiega', attitude: 'amico', knows: 'Il tempio era di Thalassor, dio delle maree; la Perla calma le tempeste; legge l\'alfabeto antico ma non combatte.' }
        ],
        advanceCondition: "La porta runica viene aperta (dischi nell'ordine luna, onda, chiave, o forzata con un costo) e i personaggi entrano nel tempio.",
        nextSceneId: 'c2',
        encounter: { map: 'dungeon', mapName: 'Porta delle Rune', foes: [{ name: 'Ratto gigante', key: 'Ratto gigante', n: 3 }] },
        quickActions: ['Studio la scritta sopra la porta', 'Provo a ruotare i dischi di pietra', 'Controllo da dove arrivano gli squittii']
      },
      {
        id: 'c2',
        title: 'Scena 2: La Sala delle Maree',
        readAloud:
          "Oltre la porta si apre una sala rotonda, allagata fino alla vita. Il soffitto è una cupola di conchiglie incastonate, e da quattro bocche di pesce scolpite nelle pareti l'acqua entra e esce con un respiro lento, come se la sala stessa dormisse. Al centro, su un'isola di pietra, quattro leve di bronzo verdastro sporgono da un piedistallo. Sul fondo, attraverso l'acqua torbida, si intravede un'altra porta, sommersa. Una macchia grigia, sul pavimento, si muove contro corrente.",
        dmNotes:
          "La macchia è una melma grigia: attacca chi tocca il fondo vicino al piedistallo (Percezione CD 13 per distinguerla dalla pietra). Le quattro leve controllano le bocche di pesce: abbassate nell'ordine delle fasi lunari incise sul piedistallo (nuova, crescente, piena, calante; Indagare CD 12 per notarlo) svuotano la sala e scoprono la porta. Una leva sbagliata alza l'acqua di trenta centimetri (alla terza, chi è Piccolo deve nuotare: Atletica CD 10). Marinella copia le incisioni: una dice «i guardiani rispondono a chi conosce la loro domanda».",
        npcs: [
          { name: 'Marinella Vescovi', voice: 'entusiasta, parla in fretta, ma qui sussurra', attitude: 'amico', knows: 'Le leve seguono un calendario lunare; i guardiani del tempio ponevano un indovinello a chi voleva passare.' }
        ],
        advanceCondition: "La sala viene svuotata con le leve (o la porta sommersa viene raggiunta a nuoto con un costo) e i personaggi proseguono.",
        nextSceneId: 'c3',
        encounter: { map: 'dungeon', mapName: 'Sala delle Maree', foes: [{ name: 'Melma grigia', key: 'Melma grigia', n: 1 }] },
        quickActions: ['Esamino le incisioni sul piedistallo', 'Abbasso una leva con cautela', 'Scandaglio il fondo con il bastone']
      },
      {
        id: 'c3',
        title: 'Scena 3: Il Corridoio dei Guardiani di Corallo',
        readAloud:
          "Il corridoio è lungo, dritto, coperto di corallo rosso che cresce sulle pareti come vene. Ai lati, in nicchie regolari, stanno in piedi figure armate di lance: soldati del tempio, morti da secoli, con il corallo cresciuto dentro le armature. Quando posate il piede sulla prima lastra, tre di loro alzano la testa nello stesso istante. Dalle mascelle senza carne esce una voce sola, rauca come la risacca: «Chi passa, risponda. Che cosa sale ogni giorno e non scende mai?»",
        dmNotes:
          "La risposta è «l'età» (accettare anche «gli anni»). Ogni risposta sbagliata fa avanzare un guardiano; alla terza attaccano tutti e tre (scheletri). Un suggerimento se il gruppo è in difficoltà: Marinella mormora che sulle lapidi del corridoio sono incise età dei caduti. Rispondendo bene i guardiani si inginocchiano e indicano la porta in fondo; uno di loro porge una conchiglia-chiave (serve nel santuario). Chi attacca senza rispondere perde la conchiglia: dovrà forzare la porta del santuario (Atletica CD 15).",
        npcs: [
          { name: 'I Guardiani di Corallo', voice: 'una voce sola per tutti, rauca come la risacca', attitude: 'neutrale', knows: 'Proteggono il santuario; consegnano la conchiglia-chiave solo a chi risponde all\'indovinello.' }
        ],
        advanceCondition: "I personaggi superano i guardiani (risolvendo l'indovinello o sconfiggendoli) e raggiungono la porta del santuario.",
        nextSceneId: 'c4',
        encounter: { map: 'dungeon', mapName: 'Corridoio dei Guardiani', foes: [{ name: 'Guardiano di Corallo', key: 'Scheletro', n: 3 }] },
        quickActions: ["Rispondo all'indovinello dei guardiani", 'Esamino le lapidi del corridoio', 'Chiedo a Marinella cosa ne pensa']
      },
      {
        id: 'c4',
        title: 'Scena 4: Il Santuario Sommerso',
        readAloud:
          "Il santuario è una grotta di cristallo verde dove l'acqua del mare filtra dall'alto in mille fili luminosi. Al centro, su un altare a forma di conchiglia aperta, brilla una perla grande come un pugno, e la sua luce pulsa al ritmo delle onde. Davanti all'altare, inginocchiato, un sacerdote in vesti fradice vi volta le spalle. Quando si alza, l'acqua gli cola dalle orbite vuote. «La marea è mia» gorgoglia. Ai suoi lati, due annegati si sollevano dalla pozza.",
        dmNotes:
          "Il Custode Annegato è l'ultimo sacerdote di Thalassor: si è lasciato annegare per non consegnare la Perla ai pirati, e ora la difende da tutti (usa le statistiche del ghoul, con due zombi annegati). Mostrargli la conchiglia-chiave dei guardiani (o Religione CD 14 invocando Thalassor) lo calma: chiede solo che la Perla torni a proteggere i pescatori, non a un re. Prendendo la Perla l'acqua comincia a salire: hanno dieci round per uscire (Atletica CD 10 per le parti allagate, Marinella va aiutata). Finale: la Perla calma le tempeste di Punta Salsa; Marinella la vuole studiare, i pescatori la vogliono nel faro.",
        npcs: [
          { name: 'Il Custode Annegato', voice: 'gorgogliante, lenta, ogni frase finisce in un rantolo d\'acqua', attitude: 'ostile', knows: 'La Perla della Marea deve proteggere chi vive del mare; si placa davanti alla conchiglia-chiave o al nome di Thalassor.' }
        ],
        advanceCondition: "La Perla della Marea è recuperata (o lasciata al suo posto per scelta) e i personaggi escono dal tempio prima che la marea lo sommerga: l'avventura si conclude.",
        nextSceneId: '',
        encounter: { map: 'grotta', mapName: 'Santuario Sommerso', foes: [{ name: 'Custode Annegato', key: 'Ghoul', n: 1 }, { name: 'Annegato', key: 'Zombi', n: 2 }] },
        quickActions: ['Mostro la conchiglia-chiave al sacerdote', 'Invoco il nome di Thalassor', 'Afferro la perla e corro']
      }
    ]
  },
  {
    id: 'leonedoro',
    title: "Intriganti alla Corte del Leone d'Oro",
    subtitle: 'Investigazione urbana e inseguimento',
    levelRange: '2–4',
    tone: 'Investigativo',
    toneId: 'investigativo',
    category: 'Intrighi e politica',
    synopsis:
      "Aurampia, città di canali e di torri dorate, festeggia i vent'anni di governo del duca Aurelio Leonforte con un banchetto a palazzo. Siete stati invitati come ospiti d'onore, o come guardie discrete: dipende da chi ve lo chiede. Prima del dolce qualcuno cercherà di uccidere il duca, e prima dell'alba qualcuno dovrà dire chi.",
    scenes: [
      {
        id: 'l1',
        title: "Scena 1: Il Banchetto del Leone d'Oro",
        readAloud:
          "La sala del Leone d'Oro brilla di cento candelabri. Musici in livrea suonano liuti dalla balconata, i servitori passano tra i tavoli con fagiani dorati e caraffe di vino ambrato. A capotavola siede il duca Aurelio Leonforte, barba grigia e risata facile; alla sua destra la contessa Viola Sarrazzi sventaglia un ventaglio di piume lilla, alla sua sinistra l'ambasciatore Kaelen Dorn non tocca cibo. Dietro il duca, rigido come una colonna, il maestro di palazzo Gualtiero Brina sorveglia ogni calice. Il duca si alza per il brindisi.",
        dmNotes:
          "Durante il brindisi il duca beve e crolla: è avvelenato (vivo, ma morirà all'alba senza antidoto). Prima del brindisi i personaggi possono notare (Percezione CD 14) che il coppiere, un ragazzo dai capelli rossi, scambia il calice del duca con uno preso da un vassoio laterale, poi sparisce dietro un arazzo. Intuizione CD 12 sui sospetti: la contessa è nervosa per altri motivi (ha un amante a corte), l'ambasciatore è disgustato dal lusso, Gualtiero è troppo calmo. Gualtiero, dopo il crollo, ordina di chiudere le porte e chiede proprio ai personaggi di indagare in segreto: vuole che sospettino di qualcun altro.",
        npcs: [
          { name: 'Aurelio Leonforte', voice: 'gioviale, tonante, ride delle proprie battute', attitude: 'amico', knows: 'Domani firmerà un trattato con l\'ambasciatore Dorn che danneggia i mercanti di veleni e spezie del porto.' },
          { name: 'Viola Sarrazzi', voice: 'melodiosa, ironica, risponde con domande', attitude: 'diffidente', knows: 'Ha visto Gualtiero parlare in un corridoio con un uomo dal mantello verde del Porto Franco.' },
          { name: 'Gualtiero Brina', voice: 'impeccabile, misurata, non alza mai la voce', attitude: 'neutrale', knows: 'È lui il mandante: lavora per la gilda del Porto Franco, che perderebbe tutto con il trattato. Non lo ammette mai.' }
        ],
        advanceCondition: "Il duca crolla avvelenato e i personaggi accettano (o si prendono) il compito di scoprire il colpevole prima dell'alba.",
        nextSceneId: 'l2',
        encounter: null,
        quickActions: ['Osservo chi serve il vino al duca', 'Converso con la contessa Sarrazzi', 'Studio il maestro di palazzo']
      },
      {
        id: 'l2',
        title: 'Scena 2: Veleno nel Calice',
        readAloud:
          "Le porte sono chiuse, gli ospiti ammassati nelle sale laterali sotto lo sguardo delle guardie. Il duca respira piano su un divano, la pelle grigia e le labbra viola, mentre il medico di corte scuote la testa. Sul pavimento della sala, tra i cocci, il calice del brindisi giace in una pozza scura. Qualcuno ha già spento metà delle candele. In un angolo, un servitore anziano si torce le mani e continua a guardare l'arazzo con la caccia al cervo, come se aspettasse che si muova.",
        dmNotes:
          "Tre indizi, ne servono almeno due. 1) Il calice: Medicina o Natura CD 13 riconosce la Lacrima di Serpe, un veleno lento che si compra solo al Porto Franco; l'antidoto è nella stessa bottega (o nelle stanze di chi l'ha usato). 2) Il servitore anziano, Sandro (Persuasione CD 12), ha visto il coppiere, Fiorino, sparire dietro l'arazzo: lì c'è una porta di servizio (Indagare CD 12). 3) Un guanto bianco da maestro di palazzo, abbandonato dietro l'arazzo, profuma di mandorla amara (Percezione CD 13). Gualtiero cerca di indirizzare i sospetti sull'ambasciatore Dorn; Intuizione CD 14 per capire che mente.",
        npcs: [
          { name: 'Sandro', voice: 'tremante, rispettosa, chiama tutti «vossignoria»', attitude: 'diffidente', knows: 'Il coppiere Fiorino è passato dietro l\'arazzo della caccia al cervo subito dopo il brindisi; lì c\'è la porta delle stanze di servizio.' },
          { name: 'Kaelen Dorn', voice: 'asciutta, accento straniero, disprezzo malcelato', attitude: 'diffidente', knows: 'Il trattato rovinerebbe la gilda del Porto Franco; qualcuno a palazzo ha cercato di comprarlo perché non firmasse.' }
        ],
        advanceCondition: "I personaggi raccolgono almeno due indizi che portano alla porta dietro l'arazzo e alle stanze di servizio, e ci entrano.",
        nextSceneId: 'l3',
        encounter: null,
        quickActions: ['Esamino il calice rovesciato', "Interrogo il servitore che fissa l'arazzo", "Sposto l'arazzo della caccia al cervo"]
      },
      {
        id: 'l3',
        title: 'Scena 3: Le Stanze Segrete',
        readAloud:
          "Dietro l'arazzo una porta stretta si apre su una scala di servizio che scende e sale nel ventre del palazzo. L'aria sa di cera, di bucato e di paura. Corridoi bassi, illuminati da lanterne cieche, portano a ripostigli, cucine e a una porta di quercia chiusa a chiave, con lo stemma del maestro di palazzo. Da dietro la porta arrivano voci concitate: un ragazzo che piange, un uomo che gli ordina di stare zitto, e il rumore di carte che vengono gettate nel fuoco.",
        dmNotes:
          "Nelle stanze di Gualtiero ci sono due sicari della gilda (teppisti) e un agente del Porto Franco, Merlo (spia), che stanno bruciando le lettere e minacciano Fiorino, il coppiere. Scassinare la serratura richiede strumenti da scasso CD 13 (o Atletica CD 15, ma li allerta). Fiorino, salvato, confessa: Gualtiero gli ha dato il calice. Tra le carte salvate dal fuoco (Indagare CD 12) c'è una lettera della gilda che promette a Gualtiero mille corone «a trattato non firmato» e una fiala di antidoto nello scrittoio. Quando i personaggi escono, Gualtiero li aspetta in cima alla scala: capito di essere scoperto, fugge verso i tetti.",
        npcs: [
          { name: 'Fiorino', voice: 'piagnucolosa, parla a raffica quando si sente al sicuro', attitude: 'amico', knows: 'Gualtiero gli ha consegnato il calice avvelenato dicendogli che era «un vino speciale per il duca».' },
          { name: 'Merlo', voice: 'beffarda, sussurra, chiama tutti «amico mio»', attitude: 'ostile', knows: 'La gilda del Porto Franco paga Gualtiero; una barca aspetta il maestro di palazzo al canale delle Sette Lune.' }
        ],
        advanceCondition: "I personaggi smascherano Gualtiero con una prova (la lettera, l'antidoto o la confessione di Fiorino) e lui fugge verso i tetti di Aurampia.",
        nextSceneId: 'l4',
        encounter: { map: 'taverna', mapName: 'Stanze di servizio', foes: [{ name: 'Merlo', key: 'Spia', n: 1 }, { name: 'Sicario', key: 'Teppista', n: 2 }] },
        quickActions: ['Origlio alla porta di quercia', 'Forzo la serratura senza far rumore', "Sfondo la porta per salvare il ragazzo"]
      },
      {
        id: 'l4',
        title: 'Scena 4: Inseguimento sui Tetti di Aurampia',
        readAloud:
          "Il vento della notte vi sferza la faccia appena uscite dall'abbaino. Sotto di voi Aurampia è un mare di tegole rosse, comignoli e ponti sospesi tra le torri, con i canali che luccicano come lame. Una figura col mantello del maestro di palazzo corre sul colmo del tetto accanto, salta un vicolo e atterra rotolando. In lontananza, una barca con una lanterna verde aspetta sotto il ponte delle Sette Lune. Gualtiero si volta un istante, vi vede, e alza la mano: dalle ombre dei comignoli si staccano altre due figure.",
        dmNotes:
          "Inseguimento in quattro tratti, ciascuno con una prova (CD 12, o 14 se si vuole guadagnare terreno): un salto tra due tetti (Atletica), le tegole bagnate (Acrobazia), il ponte di corde (Acrobazia o Atletica), il campanile da aggirare (Percezione o Sopravvivenza per la scorciatoia). Ogni fallimento fa guadagnare un tratto a Gualtiero; se arriva alla barca con due tratti di vantaggio fugge, a meno di bloccare la barca (un tiro a distanza contro la lanterna, o convincere il barcaiolo). Due sicari lo coprono. Gualtiero, raggiunto, combatte poco e poi si arrende chiedendo un processo. Finale: l'antidoto salva il duca all'alba e il trattato viene firmato; il duca offre ai personaggi un posto alla sua corte.",
        npcs: [
          { name: 'Gualtiero Brina', voice: 'misurata anche in fuga; diventa velenosa quando è messo all\'angolo', attitude: 'ostile', knows: 'La barca della gilda lo aspetta sotto il ponte delle Sette Lune; ha con sé il resto della Lacrima di Serpe.' }
        ],
        advanceCondition: "Gualtiero è catturato, ucciso o fuggito e il duca riceve l'antidoto prima dell'alba (o muore): l'avventura si conclude.",
        nextSceneId: '',
        encounter: { map: 'strada', mapName: 'Tetti di Aurampia', foes: [{ name: 'Gualtiero Brina', key: 'Spia', n: 1 }, { name: 'Sicario', key: 'Teppista', n: 2 }] },
        quickActions: ['Salto sul tetto accanto dietro di lui', 'Cerco una scorciatoia tra i comignoli', 'Miro alla lanterna della barca']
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

Object.assign(C.Data, { CAMPAIGNS, SCRIPT_RULES, SCRIPT_LIMITS, SCRIPT_SAMPLE });
})(window.Cronache);

/* ================================================
   Di Dio Training — Service Worker
   Strategie:
   - Font e immagini  → Cache-First   (non cambiano a parità di nome)
   - CSS e JS         → Network-First (devono restare allineati all'HTML)
   - Pagine HTML      → Network-First con fallback offline
   - Chiamate /api/   → Network-Only  (mai in cache)
   ================================================ */

// IMPORTANTE: bumpare questa versione ad ogni deploy che modifica CSS/JS,
// altrimenti il Service Worker servirà le versioni cached vecchie causando
// disallineamento (HTML nuovo + asset vecchi → bug visivi imprevedibili).
// Sequenza storica:
//   v1 → setup iniziale PWA
//   v2 → Phase A navbar unificata (.app-nav) + DOMPurify restore + bug fix UX
//   v3 → Step 1 Bilancio Calorico: espansione form misurazioni
//        (height/body_fat/muscle_mass) + merge-per-data
//   v4 → Step 2 Calorie chiare: label espliciti su dashboard + kcal per
//        giorno nel calendario settimanale + nuova KPI calorie su /stats
//   v5 → Step 3a Bilancio Calorico: caloric-math.js + card BMR/TDEE/
//        deficit sulla dashboard
//   v6 → Opzione B: Annulla + Modifica completamento workout su /stats
//        (modal pre-compilato + sync workout_plans/completed_workouts)
//   v7 → Rebrand: icona runner + nome app "Vortex Stride" + credito
//        "Di Dio Pietro" su ogni pagina (bump per rinfrescare icone+JS)
//   v8 → Pagina Archivio (calendario mensile + dettaglio giorno)
//   v9 → Icone maskable separate (runner 60% safe-zone, niente tagli)
//   v10 → Icona "any" finale: runner + scritta VORTEX STRIDE (Opzione B)
//   v11 → Icona: runner avvicinato alla scritta (meno spazio bianco)
//   v12 → Icona: gruppo runner+scritta ingrandito per riempire il canvas
//   v13 → Fix mobile: bottone empty-state "Crea primo allenamento" centrato
//   v14 → Dashboard: allenamenti raggruppati per mese (cartelle collassabili)
//   v15 → Sfondo: rimosso pattern "+", gradiente tenue grigio-azzurro
//   v16 → Sostituiti alert() nativi con toast eleganti (no dominio in popup)
//   v17 → Fix: rimossa barra bianca card "Calorie oggi" + cartelle mese
//         che ora si chiudono del tutto (max-height invece di grid 0fr)
//   v18 → confirm() nativi sostituiti con popup elegante window.showConfirm
//   v19 → Import attività da file TCX (Garmin) su pagina Statistiche
//   v20 → Import GPX + Share Target Android (condividi attività → app)
//   v21 → Grafici barre /stats più leggibili (larghezza max, etichette,
//         tooltip) — una sola settimana non sembra più un blocco
//   v22 → Trend durata: barra con 1 sola settimana + asse da 0 (no zoom)
//   v23 → Grafici settimanali: etichette con intervallo "8 giu – 14 giu"
//   v24 → Import: nome con orario + momento giornata (mattina/sera)
//   v25 → Sicurezza: auth sull'endpoint AI, sanitizzazione XSS AI Trainer,
//         CDN pinnati, rimossa pagina di test
//   v26 → Accessibilità (skip link, focus visibile, aria-live sui toast,
//         etichette sui bottoni icona) + dark mode rotta rimossa +
//         2653 righe di codice morto eliminate + shortcuts nel manifest
//   v27 → Zone cardio su /stats (FCmax da birthdate, nessuna colonna nuova)
//   v28 → Mappa dei percorsi nell'Archivio (traccia GPS salvata
//         dall'import Garmin) + FC massima. Richiede migrations/001.
//   v29 → Zone cardio con Karvonen (come Garmin) + FC max/riposo nel
//         profilo + calorie stimate per i GPX. Richiede migrations/002.
//   v30 → Fix mappa: veniva disegnata su un contenitore ancora nascosto
//   v31 → Fix profilo: il salvataggio falliva senza migrations/002
//   v32 → Mappa anche nel dettaglio allenamento della dashboard
//   v33 → Dashboard riordinata (sezione Oggi) + Cancella Dati nel Profilo
//   v34 → Temperatura dagli import + meteo manuale. Richiede migrations/003.
//   v35 → CSS/JS passano a network-first: cache-first serviva codice
//         vecchio con HTML nuovo dopo ogni deploy, e il riquadro "Oggi"
//         restava in caricamento finché non si ricaricava la pagina.
//   v36 → Provenienza degli allenamenti (garmin/ai/manual) + filtri
//         rapidi sulla dashboard. Richiede migrations/004.
//   v37 → Fix: 'source' era finita anche nelle liste di RIPIEGO, quindi
//         il ripiego falliva insieme al tentativo principale e la
//         dashboard mostrava "Errore nel caricamento degli allenamenti".
//   v38 → Fix: la creazione manuale di una scheda non aveva ripiego e
//         falliva con "Could not find the 'source' column" senza la 004.
//   v39 → Fix: la card del bilancio calorico era rimasta mezzo stilata
//   v40 → Fix: nota del bilancio calorico disallineata
//   v41 → Dettaglio delle attività Garmin: metriche complete + mappa
//   v42 → Fix: il ripiego tutto-o-niente perdeva la mappa insieme alla
//         colonna mancante. Sostituito dal ripiego graduale, che toglie
//         una alla volta solo le colonne che il database non conosce.
//   v43 → Fix: la traccia GPS non veniva salvata in import, quindi la
//         mappa non compariva nemmeno reimportando l'attività.
//   v44 → Meteo storico dell'attività da Open-Meteo, via /api/weather
//   v45 → Recupero muscolare pesato sull'intensità, dichiarato come stima
//   v46 → Fix: le attività importate finivano nel mese sbagliato
//         (raggruppamento per created_at invece che per data attività).
//   v47 → Umidità relativa: dal servizio meteo fino al prompt dell'AI.
//         Richiede migrations/005.
//   v48 → Log di serie/ripetizioni/carico per la palestra, con
//         sovraccarico progressivo nel dettaglio. Richiede migrations/006
//         (tabella nuova): senza, la sezione resta nascosta e il resto
//         della dashboard non cambia.
//   v49 → L'AI Trainer riceve i dati che l'app già aveva e non inviava:
//         FC media e zona per attività, ritmo, carichi in palestra,
//         sessioni percepite come dure. Più un campo per incollare a mano
//         i dati che l'app non registra (VO2max, sonno, FC a riposo).
//   v50 → Fix: reports.js non veniva interpretato per un SyntaxError
//         ("const data" dove data era già il parametro della funzione),
//         quindi la pagina Report era senza JavaScript dalla PR #23.
//   v51 → Metriche giornaliere di recupero (variabilità cardiaca, sonno,
//         FC a riposo, VO2max) inseribili a mano, con confronto sulla
//         linea di base personale. Primo passo verso Health Connect.
//         Richiede migrations/007 (tabella nuova): senza, la striscia
//         resta nascosta e il recupero non cambia.
//   v52 → Tempo REALE in zona: il tracciato cardiaco veniva attraversato
//         dall'import per prendere il GPS e la frequenza si leggeva solo
//         dalle medie di lap. Su una corsa vera erano 16 medie invece di
//         3153 campioni, e la sessione risultava "zona 2" mentre il 45%
//         era in zona 3. Richiede migrations/008.
//   v53 → Il tempo reale in zona arriva all'AI e al recupero. L'AI
//         riceve la distribuzione invece della zona dedotta dalla media,
//         e il recupero pesa l'intensità sul tempo davvero passato in
//         ogni zona: sulla stessa corsa il recupero delle gambe passa da
//         54 a 66 ore, perché la media la trattava come fondo lento.
//   v54 → Fix: le schede di un piano dell'AI uscivano in ordine casuale.
//         Entrano con un solo INSERT, quindi hanno created_at identico al
//         microsecondo, e l'ordinamento non aveva un secondo criterio: a
//         parità di chiave Postgres non garantisce nessun ordine. Aggiunta
//         la data pianificata come secondo criterio, e sopra il titolo
//         l'etichetta "Giorno N", ricavata dalle date senza nuove colonne.
//   v55 → Fix: il piano partiva dal giorno della generazione invece che
//         dalla data chiesta. L'utente aveva chiesto un piano "dal 24
//         agosto" il 23; il modello aveva ubbidito e datato i titoli, ma
//         il parser scartava quelle date e ripartiva da oggi: tutto
//         sfasato di un giorno. Ora la data si legge dal titolo, e il
//         prompt dice al modello che giorno è — prima se lo inventava.
//   v56 → Il markdown delle schede viene finalmente interpretato: le
//         tabelle di esercizi si vedevano come "| Esercizio | Serie |
//         |-----|-----|" tutte su una riga sola. Renderer locale
//         (md-lite.js) invece di una libreria da CDN, perche in
//         dashboard.html gli script esterni hanno l'hash SRI verificato
//         e per marked non e possibile calcolarlo qui.
//   v57 → Fix: completando un allenamento la pagina restava bloccata in
//         "Caricamento...". Lo spinner restava acceso durante la domanda
//         "vuoi vedere le statistiche?", la copriva col suo blur e ne
//         intercettava i clic: nessuno poteva rispondere, quindi la
//         promessa non si risolveva e lo spinner non veniva mai tolto.
//         L'allenamento era comunque salvato. Ora lo spinner si spegne
//         prima della domanda, e la finestra di conferma sta sopra.
//   v58 -> Gli appunti scritti completando un allenamento arrivano
//         all'AI. Il campo note di completed_workouts non era letto da
//         nessuna parte: l'AI Trainer chiedeva durata, distanza, calorie,
//         FC media, difficolta e gradimento, ma non le note - dove
//         finisce il dettaglio DENTRO la sessione (ritmi per tratto,
//         fondo, FC per blocco) che le medie appiattiscono.
//   v59 -> La dashboard tiene solo cio' che c'e' da fare, in ordine
//         crescente. Le completate si consultano dall'Archivio, che ora
//         chiede anche hr_series e mostra il tempo in zona: senza,
//         togliendole dalla dashboard quel riquadro sarebbe sparito.
//         Il ripiego dell'Archivio passa da tutto-o-niente a graduale.
//   v60 -> Una scheda si puo' completare caricando il file .tcx/.gpx
//         dell'attivita' registrata col Garmin, invece di digitare i
//         dati. Prima l'import creava una scheda NUOVA: la corsa
//         pianificata e la corsa fatta restavano due voci diverse.
//         La data la decide il file (nel TCX e' obbligatoria), quindi
//         anticipando un allenamento la scheda si sposta al giorno
//         giusto; resta correggibile a mano prima di confermare.
//   v61 -> Piu' file .tcx/.gpx sulla stessa scheda: chi suddivide il
//         lavoro (corsa, pesi, camminata) registra tre attivita' per
//         una sola sessione pianificata. Durata, distanza e calorie si
//         sommano, la FC media si pesa sulla durata, i tracciati
//         cardiaci si uniscono. La mappa tiene la traccia del blocco
//         piu' lungo: attaccandole si disegnerebbe un tratto mai
//         percorso. Le note si precompilano con il dettaglio per
//         blocco, che da li' arriva all'AI.
//   v62 -> Fix: caricando piu' file la finestra dell'import non
//         scorreva piu' e il pulsante Completa finiva fuori schermo.
//         .tcx-dlg aveva overflow:hidden e nessun max-height, il
//         corpo nessun overflow-y. Con un file solo il contenuto ci
//         stava, con due no. Corretto anche l'elenco dei blocchi, che
//         era in ordine di caricamento mentre le note sotto erano in
//         ordine di orologio: due elenchi che si contraddicevano.
//   v63 -> Fix: la scheda del recupero non salvava e il messaggio che
//         spiegava perche' era illeggibile. Due cause: parseSleep
//         rifiutava "5.42" col punto (accettava solo 5:42 / 5h42), e
//         utils.js scriveva class="toast warning" mentre
//         dashboard-enhanced.css stila .toast-warning col trattino e
//         dichiara .toast{color:white}: nessuno sfondo colorato,
//         sfondo chiaro, testo bianco. Bianco su bianco, su OGNI
//         messaggio di window.showToast in dashboard.
//   v64 -> Fix: i piani generati non si salvavano. Il parser pretendeva
//         il formato ESATTO (### per il titolo, #### per le sezioni) e
//         qualunque altra forma dava ZERO schede IN SILENZIO: il piano
//         si vedeva a schermo ma Salva rispondeva "nessun allenamento".
//         Delle sei forme che un modello scrive comunemente ne veniva
//         letta UNA. Ora si leggono tutte, e se non si capisce niente
//         l'app lo dice subito invece che al salvataggio.
//   v65 -> Fix: l'AI diceva di non avere dati storici mentre nel database
//         c'erano 25 sessioni. Il client spediva workoutContext: null e
//         il prompt restava senza storico, ma NIENTE lo mostrava:
//         selectContext restituiva una lista vuota su qualsiasi errore
//         (rete e permessi indistinguibili da "nessun allenamento"), la
//         card "Cosa riceve l'AI" spariva invece di dirlo, e "Genera"
//         era cliccabile prima che lo storico fosse letto. Ora la card
//         c'e' sempre e dichiara cosa manca e perche', e la generazione
//         aspetta la lettura.
//   v66 -> Il rifiuto per quota di Groq (429) arrivava a schermo come
//         "Errore:" seguito dal testo inglese di Groq, con l'id
//         dell'organizzazione e un link al billing. Non e' un guasto ed
//         era pure inoltrato come 502. Ora e' un 429, il messaggio e' in
//         italiano coi numeri dichiarati da Groq, e il pulsante conta
//         alla rovescia i secondi da aspettare e si riaccende da solo.
//   v67 -> Pulsante "Da file" sulla dashboard: importa un'attivita' gia'
//         svolta come scheda NUOVA. Serviva per la seconda attivita'
//         dello stesso giorno, che non ha nessuna scheda da completare
//         perche' la prima si e' presa quella in programma. L'app sapeva
//         gia' farlo, ma l'unica porta era sulla pagina Statistiche.
//         Stessa scorciatoia in cima al modulo di /workout, e un avviso
//         col collegamento all'Archivio: l'attivita' importata nasce
//         completata, quindi la dashboard resta identica e senza avviso
//         il pulsante sembrerebbe rotto.
//   v68 -> Il pulsante "Da file" era impilato sopra "+ Nuovo
//         Allenamento" invece che accanto: .section-actions non aveva
//         nessuna regola, e .btn di workout.css dichiara display:flex,
//         che fa di ogni pulsante un blocco a se'. Finche' il pulsante
//         era uno solo non si vedeva. Ed era grigio ferro pieno
//         (.btn-secondary): una seconda macchia scura accanto all'azione
//         principale. Ora stanno in riga e quello di appoggio e' chiaro.
//   v69 -> Finestra di import: il campo note compariva solo caricando
//         DUE o piu' file, perche' era legato al riepilogo dei blocchi
//         (partsSummary torna vuoto sotto i due) e con un file solo
//         non veniva disegnato affatto. Ora c'e' sempre, in entrambi i
//         percorsi. Aggiunti i dati del mattino - variabilita', VO2max,
//         FC a riposo - richiudibili e precompilati dal giorno
//         dell'attivita': si scrivono con un'unione, quindi un campo
//         lasciato vuoto NON azzera quello inserito dalla dashboard.
//   v69 → Stati scheda: Riposo/Saltato (dashboard) + aderenza (stats)
//         + puntini sul calendario (archivio) + contesto IA.
//   v70 → Cadenza dai file Garmin (TCX/GPX): import, dettaglio, archivio.
//   v71 → Zone FC personalizzate: confini esatti copiati da Garmin.
//   v72 → Sincronizzazione Garmin: sonno, variabilità e FC a riposo
//         scaricati dalla Personal API e scritti in daily_metrics,
//         con un pulsante nel Profilo. Chiude un buco grosso: il
//         sonno c'era in 4 giorni su 61, perché era l'unico campo
//         che non compariva nella finestra di import.
//         Garmin vince sui valori scritti a mano, ma OGNI
//         sostituzione viene elencata a schermo. Richiede
//         migrations/009: senza, la scrittura fallisce dicendo
//         quale migrazione manca e il resto non cambia.
//   v73 → "Da Garmin" nelle schede, accanto a "Da file": completa
//         l'allenamento prendendo l'attività dalla Personal API, senza
//         esportare nulla. Scegli tu quale attività, così un
//         abbinamento sbagliato non può finire nello storico.
//         Arrivano anche tempo in zona e carico GIÀ calcolati da
//         Garmin; NON arriva la traccia GPS, che sta nel FIT dentro
//         uno ZIP — per la mappa resta "Da file".
//         Richiede migrations/010: senza, il completamento funziona
//         lo stesso e si perde solo il riquadro delle zone.
//   v74 → la mappa adesso arriva anche "Da Garmin". La diagnosi del 10
//         dicembre ha trovato la traccia in JSON (608 punti su una
//         corsa di 1,4 km), e con essa i campioni cardiaci: il tempo
//         in zona si calcola dal tracciato invece che dai totali di
//         Garmin, come dal file .tcx. L'avviso "niente mappa" è stato
//         tolto perché non era più vero.
//         Nessuna migrazione nuova: gps_track e hr_series esistono
//         dalla 001 e dalla 008.
//   v75 → "Da Garmin" accetta PIÙ attività nello stesso giorno. Prima
//         il primo clic completava la scheda e le altre attività
//         restavano fuori, cioè perse. Ora si spuntano tutte: quella
//         segnata «questa scheda» completa l'allenamento in programma,
//         le altre si creano la propria scheda già completata, com'è
//         per i file. Non si sommano: una media cardiaca fra corsa e
//         pesi non descriverebbe nessuna delle due.
//         Il tipo di Garmin viene tradotto nei sei che il database
//         accetta: 'strength_training' faceva rifiutare la riga intera.
//   v76 → Recupero muscolare: la fatica si SOMMA. Prima contava solo
//         l'ultima sessione per muscolo, e siccome una corsetta leggera
//         dopo una seduta dura pesa meno, le ore di recupero previste
//         SCENDEVANO: l'allenamento in più alzava il recupero. Ora ogni
//         uscita lascia un residuo che si esaurisce, e il recupero è
//         cento meno la somma dei residui. Gli allenamenti a meno di
//         un'ora di stacco contano come una uscita sola, perché tre
//         corse di fila sono una uscita spezzata dall'orologio.
//         Sui dati del 9 dicembre: gambe a 24h passano da 45% a 26%.
//   v77 → Recupero muscolare: i muscoli si leggono dagli ESERCIZI, nel
//         corpo della scheda, non da pezzi di parola nel titolo. La
//         seduta dell'8 dicembre risultava «gambe, braccia, core»:
//         gambe perché il titolo diceva «gambe risparmiate», braccia
//         perché «arm» sta dentro «rispARMiate», e la schiena mancava
//         benché fosse tutta trazioni e rematore. Ora: petto, schiena,
//         braccia, core. Le parole anatomiche valgono solo nel titolo
//         (dove dichiarano l'intenzione) e solo se non negate; nel
//         corpo sono indicazioni tecniche, «gambe ferme», non bersagli.
//   v78 → La FC a riposo misurata da Garmin arriva finalmente al calcolo
//         delle zone. Il profilo ce l'ha vuota, ma daily_metrics ha
//         venti notti fra 50 e 56: se ne prende la MEDIANA (53) e le
//         zone passano da «percentuale della FC massima» a Karvonen
//         sulla riserva cardiaca. Un valore scritto a mano nel profilo
//         ha sempre la precedenza.
//         ATTENZIONE: cambia i confini di TUTTE le zone, quindi anche i
//         riquadri «tempo in zona» degli allenamenti passati e il TRIMP.
//         I numeri vecchi non erano sbagliati, erano calcolati con il
//         metodo meno preciso.
//   v79 → Su telefono la pagina non scorre più di lato. La striscia dei
//         giorni rendeva la dashboard larga 531px a qualunque schermo:
//         non scorreva la striscia, scorreva tutta la pagina, e titoli
//         e riquadri finivano fuori a sinistra. Sotto i 420px l'unità
//         «kcal» sparisce dal badge (resta il numero, e la legenda dice
//         già cosa sia) e le colonne possono stringersi davvero.
//         Stesso difetto corretto nel riquadro dei pesi del profilo:
//         due schede affiancate chiedevano 371px su uno schermo da 360.
//   v80 → La sincronizzazione Garmin tornava a funzionare. Dal 14 al 20
//         dicembre falliva con 400 e non scriveva più nulla: Garmin
//         manda la variabilità a 0 per le notti in cui non riesce a
//         misurarla, il database pretende >= 1, e siccome le giornate
//         partivano in una richiesta sola quella notte ne faceva
//         perdere otto. Ora ogni valore è confrontato con i limiti
//         veri dei vincoli, gli scarti vengono elencati a schermo, e
//         se il blocco fallisce si riprova giorno per giorno: si tiene
//         quel che si può, e si dice QUALE giornata non è passata e
//         perché, invece di rimandare a log che dal telefono non si
//         aprono.
//   v81 → La causa scritta qui sopra per la v80 era sbagliata. Non era
//         la variabilità a 0: quando una giornata ha meno campi delle
//         altre (il 20 dicembre c'è solo la FC a riposo) il database
//         rifiuta tutto il blocco, perché le righe di una stessa
//         richiesta devono avere gli stessi campi. Ora le giornate
//         partono raggruppate per campi presenti; riempire i mancanti
//         con null avrebbe cancellato i valori già scritti.
//         E la pagina offline ora porta la firma, come tutte le altre.
//   v82 → Versione 2.0, prima pagina: Oggi. Una seduta in grande con la
//         sua forma, la settimana disegnata, le schede da fare in una
//         riga ciascuna (i comandi sono nel dettaglio), menu in basso.
//         Tre correzioni venute fuori rifacendola: il collegamento
//         "Vai all'Archivio" dopo un import non era mai comparso; fra
//         mezzanotte e l'una "oggi" era ancora ieri; "Completa a mano"
//         dal dettaglio si apriva dietro al dettaglio.
//   v83 → Versione 2.0: l'Archivio. Ogni giorno del calendario porta la
//         sagoma di ciò che si è fatto, sotto c'è l'elenco del mese, il
//         giorno si apre in una finestra. Eliminando una seduta la
//         scheda tornava "da fare" a metà: status restava 'completato'.
//         Zone cardio coi colori della sagoma, anche su Oggi.
//         "Recupera da Garmin": battito e mappe delle sedute arrivate
//         senza, dal file originale invece che dal dettaglio.
//   v84 → Il recupero da Garmin conta le righe davvero scritte: se non
//         ne scrive nessuna lo dice, invece di "Recuperate 0 sedute".
//   v85 → Versione 2.0: le Statistiche, senza piu' Chart.js. Tre conti
//         sbagliati corretti: l'aderenza ignorava le sedute fatte ma con
//         status 'da_fare' e le schede passate mai svolte; le zone mettevano
//         tutta la seduta in quella della media; i km di bici finivano in
//         quelli di corsa. I file condivisi da Android arrivano su Oggi.
//   v86 → Versione 2.0: il Coach. Il piano generato si vede come schede,
//         ognuna con la sua sagoma, e si salva con un tocco. La durata e'
//         quella scritta nel piano (era sempre 45 minuti) e il tipo quello
//         del titolo (la palestra in un piano di corsa finiva in corsa).
//   v87 → Versione 2.0: il Profilo. Salvandolo non si riscrive piu' il
//         peso con la data di oggi, e se la lettura fallisce non si apre
//         una finestra vuota da salvarci sopra. Via Chart.js; punti.js e'
//         il grafico comune a Statistiche e Profilo.
//   v88 → Profilo: il girovita, con l'obiettivo giudicato sulla media di
//         due settimane. Richiede migrations/011.
//   v89 → Versione 2.0: Nuovo allenamento. "Modifica" apriva il modulo
//         vuoto e salvando riscriveva la scheda; la data non si poteva
//         scegliere. La sagoma si disegna mentre si scrive.
//   v90 → Versione 2.0: Pianifica. Lavora sulle schede vere: la pagina di
//         prima scriveva in una tabella che nessun'altra leggeva. Si
//         sposta una scheda, o se ne scambiano due.
//   v91 → Versione 2.0: accesso, registrazione e pagina offline. Chi e'
//         gia' entrato va dritto a Oggi; il link di recupero ha finalmente
//         una pagina dove scegliere la password nuova.
//   v92 → Tolte Planner e Report, e con loro gli ultimi fogli di stile
//         vecchi. /planner porta a Pianifica, /reports a Statistiche.
//         Un file mancante qui sotto impedisce TUTTA l'installazione: lo
//         controlla scripts/test-vs2-base.js.
//   v93 → Profilo: le sedute in CSV per Excel, e la copia completa.
//   v94 → Il Coach e' Alex: gli si scrive dall'app e la risposta arriva
//         nella pagina. Le modifiche alle schede entrano solo dopo la
//         conferma. Il generatore di piani sta su /bozza. Richiede
//         migrations/012; senza, il Coach resta il generatore.
//   v95 → Oggi: il girovita una volta a settimana, da scrivere li'.
//   v96 → Archivio: le sedute dell'anno che stanno solo su Garmin. Lo
//         storico del sonno riprova da solo quando Garmin rallenta.
//   v97 → "Il tuo 2026": il recap dell'anno, da Statistiche.
//   v98 → Archivio: una seduta fatta di piu' file contiene gia' le attivita'
//         che la compongono, e non si aggiungono una seconda volta.
//   v99 → Storico del sonno: se Garmin chiede una pausa si aspetta e si
//         ripete il mese, invece di crederlo senza dati.
const CACHE_NAME  = 'didio-v99';
const OFFLINE_URL = '/offline.html';

const PRECACHE = [
  '/',
  '/offline.html',
  '/css/archivio.css',
  '/css/hr-zones.css',
  '/css/vs2.css',
  '/css/vs2-finestre.css',
  '/css/oggi.css',
  '/css/statistiche.css',
  '/css/ai-trainer.css',
  '/css/alex.css',
  '/css/recap.css',
  '/css/profile.css',
  '/css/scheda.css',
  '/css/pianifica.css',
  '/css/accesso.css',
  '/fonts/archivo.woff2',
  '/fonts/archivo-italic.woff2',
  '/js/sagoma.js',
  '/js/oggi.js',
  '/js/conti.js',
  '/js/statistiche.js',
  '/js/recap-conti.js',
  '/js/recap-immagine.js',
  '/js/recap.js',
  '/js/punti.js',
  '/js/corpo.js',
  '/js/vita-oggi.js',
  '/js/profile.js',
  '/js/scheda.js',
  '/js/settimana.js',
  '/js/pianifica.js',
  '/js/auth.js',
  '/js/danger-zone.js',
  '/js/esporta.js',
  '/js/garmin-sync.js',
  '/js/utils.js',
  '/js/app-core.js',
  '/js/archivio.js',
  '/js/confronto.js',
  '/js/garmin-anno.js',
  '/js/tcx-import.js',
  '/js/weather.js',
  '/js/exercise-log.js',
  '/js/hr-model.js',
  '/js/ai-context.js',
  '/js/ai-trainer.js',
  '/js/proposta.js',
  '/js/alex.js',
  '/js/plan-days.js',
  '/js/md-lite.js',
  '/js/daily-metrics.js',
  '/js/caloric-math.js',
  '/js/supabase-config.js',
  '/js/fase1-features.js',
  '/js/fase3-features.js',
];

// ── Install: pre-cache critical assets ───────────
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting())
  );
});

// ── Activate: clean old caches ───────────────────
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

// ── Fetch: routing strategy ──────────────────────
self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);

  // ── Share Target (Android): ricezione file condiviso da Garmin ──
  // Android invia un POST multipart a /share-target. Salviamo il file
  // in cache 'shared-file' e reindirizziamo a /dashboard?shared=1, dove la
  // pagina lo legge e apre l'anteprima di import (tcx-import.js).
  if (request.method === 'POST' && url.pathname === '/share-target') {
    event.respondWith((async () => {
      try {
        const formData = await request.formData();
        const file = formData.get('file');
        if (file) {
          const cache = await caches.open('shared-file');
          await cache.put('/__shared_activity', new Response(file));
        }
      } catch (e) { /* ignora: reindirizza comunque */ }
      return Response.redirect('/dashboard?shared=1', 303);
    })());
    return;
  }

  // Skip non-GET and cross-origin
  if (request.method !== 'GET' || url.origin !== location.origin) return;

  // API calls → Network-Only
  if (url.pathname.startsWith('/api/')) return;

  // Font e immagini → Cache-First (non cambiano mai a parità di nome)
  if (isImmutableAsset(url.pathname)) {
    event.respondWith(cacheFirst(request));
    return;
  }

  // CSS e JS → Network-First: devono restare allineati all'HTML,
  // che è già servito network-first. Cache solo come fallback offline.
  if (isCodeAsset(url.pathname)) {
    event.respondWith(networkFirst(request));
    return;
  }

  // HTML pages → Network-First with offline fallback
  if (request.headers.get('accept')?.includes('text/html')) {
    event.respondWith(networkFirstHtml(request));
    return;
  }

  // Everything else → Network-First
  event.respondWith(networkFirst(request));
});

// Font e immagini: il contenuto non cambia mai a parità di nome, quindi
// cache-first è sicuro e velocissimo.
function isImmutableAsset(pathname) {
  return /\.(woff2?|ttf|otf|eot|png|jpg|jpeg|gif|svg|ico|webp)$/i.test(pathname);
}

// CSS e JS: cache-first era la causa di un intero filone di bug. Il codice
// cambia a ogni deploy MANTENENDO lo stesso nome, e cache-first non
// rivalida mai: al primo caricamento dopo un aggiornamento la pagina
// riceveva HTML nuovo (servito network-first) e JavaScript vecchio, con
// risultati incoerenti — riquadri che restavano in caricamento, funzioni
// assenti — che sparivano "magicamente" ricaricando.
//
// Ora vanno in network-first: si paga qualche centinaio di millisecondi
// sulla prima richiesta, ma il codice è sempre allineato all'HTML. La
// cache resta come fallback offline.
function isCodeAsset(pathname) {
  return /\.(css|js)$/i.test(pathname);
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(CACHE_NAME);
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    return new Response('Asset non disponibile offline', { status: 503 });
  }
}

async function networkFirst(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(CACHE_NAME);
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    const cached = await caches.match(request);
    return cached || new Response('Non disponibile offline', { status: 503 });
  }
}

async function networkFirstHtml(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(CACHE_NAME);
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    const cached = await caches.match(request);
    if (cached) return cached;
    const offline = await caches.match(OFFLINE_URL);
    return offline || new Response('<h1>Offline</h1>', {
      status: 503,
      headers: { 'Content-Type': 'text/html' }
    });
  }
}

#!/usr/bin/env node
/**
 * test-garmin-complete.js
 *
 * Verifica il pulsante "Da Garmin" nelle schede: completare un
 * allenamento prendendo l'attivita' dalla Personal API invece che dal
 * file .tcx.
 *
 * COSA SORVEGLIA, IN ORDINE DI IMPORTANZA
 *
 * 1. LE DUE TABELLE RESTANO D'ACCORDO. Il completamento tocca
 *    workout_plans E completed_workouts: se la seconda scrittura
 *    fallisce, la scheda risulterebbe fatta senza il record che la
 *    racconta. Si torna indietro.
 * 2. NIENTE DOPPIONI. La stessa attivita' non puo' finire su due schede.
 *    L'indice unico della 009 lo impedirebbe comunque, ma un messaggio
 *    chiaro vale piu' di un errore del database.
 * 3. LE CONVERSIONI. Garmin manda secondi e metri, l'app vuole minuti e
 *    chilometri. E l'orario arriva senza fuso: va dichiarato GMT, o il
 *    server lo interpreta come ora locale e l'attivita' finisce nel
 *    giorno sbagliato.
 * 4. IL RIPIEGO sulla migrazione 010. Senza, il completamento deve
 *    funzionare lo stesso, perdendo solo il tempo in zona.
 * 5. SI DICE COSA E' ARRIVATO, SENZA PROMETTERLO PRIMA. La traccia ora
 *    arriva (diagnosi del 10 dicembre), ma non per ogni attivita': una
 *    seduta di pesi non ne ha. Annunciare una mappa che non c'e'
 *    manderebbe a cercarla.
 *
 * Le funzioni pure vengono ESEGUITE sui dati veri dell'attivita' letta
 * nella diagnosi del 7 dicembre.
 *
 * Uso:  node scripts/test-garmin-complete.js
 */
'use strict';
const fs   = require('fs');
const path = require('path');

const p    = (...a) => path.join(__dirname, '..', ...a);
const SRC  = fs.readFileSync(p('index.js'), 'utf8');
const CLI  = fs.readFileSync(p('public', 'js', 'garmin-complete.js'), 'utf8');
const DASH = fs.readFileSync(p('public', 'js', 'dashboard.js'), 'utf8');
const ARC  = fs.readFileSync(p('public', 'js', 'archivio.js'), 'utf8');
const HR   = fs.readFileSync(p('public', 'js', 'hr-model.js'), 'utf8');
const HTML = fs.readFileSync(p('public', 'html', 'dashboard.html'), 'utf8');
const MIG  = fs.readFileSync(p('migrations', '010-garmin-zone-load.sql'), 'utf8');
const CSS  = fs.readFileSync(p('public', 'css', 'vs2-finestre.css'), 'utf8');

let pass = 0, fail = 0;
function check(name, actual, expected) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.error('  FAIL ' + name + '\n       atteso ' + e + '\n       avuto  ' + a); }
}
function checkTrue(name, cond, detail) {
  if (cond) { pass++; console.log('  ok   ' + name + (detail ? ' (' + detail + ')' : '')); }
  else { fail++; console.error('  FAIL ' + name + (detail ? '\n       ' + detail : '')); }
}
function bodyOf(src, name) {
  const start = src.indexOf('function ' + name + '(');
  if (start === -1) return '';
  let i = src.indexOf('{', start), depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(start, i + 1);
  }
  return '';
}
function senzaCommenti(s) {
  return s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

const iComp = SRC.indexOf("app.post('/api/garmin/complete'");
const COMPLETA = senzaCommenti(SRC.slice(iComp, SRC.indexOf('\n});', iComp) + 4));
const iList = SRC.indexOf("app.get('/api/garmin/activities'");
const ELENCO = senzaCommenti(SRC.slice(iList, SRC.indexOf('\n});', iList) + 4));

const KMAX  = /const GARMIN_MAX_PUNTI = \d+;/.exec(SRC);
const KTIPI = /const GARMIN_TIPI = \{[\s\S]*?\n\};/.exec(SRC);
const srv = new Function(
  (KMAX ? KMAX[0] : '') + '\n' + (KTIPI ? KTIPI[0] : '') + '\n' +
  bodyOf(SRC, 'garminKm') + bodyOf(SRC, 'garminDaAttivita') + bodyOf(SRC, 'garminIstante') +
  bodyOf(SRC, 'garminCampiona') + bodyOf(SRC, 'garminTracciaGps') +
  bodyOf(SRC, 'garminSerieCardiaca') + bodyOf(SRC, 'garminTipoApp') +
  bodyOf(SRC, 'garminRiassunto') +
  'return { garminKm, garminDaAttivita, garminIstante, garminCampiona, ' +
  'garminTracciaGps, garminSerieCardiaca, garminTipoApp, garminRiassunto, ' +
  'GARMIN_MAX_PUNTI, GARMIN_TIPI };')();

// L'attivita' VERA letta nella diagnosi del 7 dicembre.
const VERA = {
  activityId: 25313336268, activityName: 'Pesi',
  startTimeLocal: '2026-12-06 18:52:48', startTimeGMT: '2026-12-06 17:52:48',
  activityType: { typeKey: 'strength_training' },
  distance: 0, duration: 326.9150085449219, calories: 57,
  averageHR: 124, maxHR: 141, steps: 92,
  minTemperature: 24, maxTemperature: 24,
  activityTrainingLoad: 11.421646118164062,
  hrTimeInZone_1: 25.158, hrTimeInZone_2: 211.149, hrTimeInZone_3: 86.31,
  hrTimeInZone_4: 0, hrTimeInZone_5: 0, totalSets: 4, totalReps: 46
};

console.log('\n— le conversioni: Garmin conta in secondi e metri —');
const a = srv.garminDaAttivita(VERA);
check('durata 326,9 s diventa 5 minuti', a.durataMin, 5);
check('5000 metri diventano 5 km',       srv.garminKm(5000), 5);
check('7560 metri diventano 7,6 km',     srv.garminKm(7560), 7.6);
check('zero metri non e una distanza',   srv.garminKm(0), null);
check('e nemmeno un valore assente',     srv.garminKm(null), null);
check('frequenza media', a.fcMedia, 124);
check('frequenza massima', a.fcMax, 141);
check('calorie', a.calorie, 57);
check('carico di Garmin', Math.round(a.carico), 11);
check('temperatura: media fra min e max', a.temperatura, 24);
check('temperatura con estremi diversi',
  srv.garminDaAttivita(Object.assign({}, VERA,
    { minTemperature: 10, maxTemperature: 15 })).temperatura, 12.5);

console.log('\n— l orario: senza fuso finirebbe nel giorno sbagliato —');
check('startTimeGMT diventa un istante UTC',
  srv.garminIstante(a), '2026-12-06T17:52:48.000Z');
checkTrue('la Z viene aggiunta esplicitamente',
  /replace\(' ', 'T'\) \+ 'Z'/.test(bodyOf(SRC, 'garminIstante')),
  'senza, new Date lo legge come ora locale del server');
check('un orario malformato non diventa una data finta',
  srv.garminIstante({ inizioGMT: 'ieri sera' }), null);
check('e nemmeno uno assente', srv.garminIstante({}), null);

console.log('\n— il tempo in zona di Garmin —');
check('i cinque valori arrivano interi',
  a.zoneSecondi, [null, 25.158, 211.149, 86.31, 0, 0]);
checkTrue('tutte le zone a zero: nessun vettore da salvare',
  srv.garminDaAttivita(Object.assign({}, VERA, {
    hrTimeInZone_1: 0, hrTimeInZone_2: 0, hrTimeInZone_3: 0,
    hrTimeInZone_4: 0, hrTimeInZone_5: 0 })).zoneSecondi === null,
  'un riquadro con tutte le barre vuote direbbe solo che qualcosa non va');

console.log('\n— lo stesso riquadro, da due provenienze —');
checkTrue('hr-model sa disegnare dai secondi gia contati',
  /function zoneBreakdownFromSeconds\(/.test(HR));
checkTrue('ed e esportata', /zoneBreakdownFromSeconds: zoneBreakdownFromSeconds/.test(HR));
checkTrue('il disegno e condiviso, non duplicato',
  /function disegnaZone\(/.test(HR) &&
  (HR.match(/class="hrz-row"/g) || []).length === 1,
  'due copie finirebbero per divergere');
checkTrue('il tracciato ha la precedenza, in dashboard',
  /zoneBreakdownHtml\(\s*\n?\s*workout\.hr_series[\s\S]{0,200}?if \(daTracciato\) return daTracciato/.test(DASH),
  'dove c e, e il dato piu ricco');
checkTrue('e in archivio',
  /zoneBreakdownHtml\(plan\.hr_series[\s\S]{0,160}?\|\|[\s\S]{0,120}?zoneBreakdownFromSeconds/.test(ARC));
['dashboard.js', 'archivio.js'].forEach((f, i) => {
  const src = [DASH, ARC][i];
  checkTrue(f + ' legge le colonne nuove',
    /garmin_zone_seconds/.test(src) && /garmin_training_load/.test(src));
});

console.log('\n— una correzione: Garmin il carico lo espone eccome —');
checkTrue('sparita la frase "Garmin non espone il proprio"',
  !/Garmin non \n?\s*espone il proprio/.test(HR) && !/Garmin non espone il proprio/.test(HR),
  'era vera per il file .tcx, non per l API, che lo da in activityTrainingLoad');
checkTrue('e il carico di Garmin si distingue dal nostro TRIMP',
  /carico Garmin/.test(HR) && /metodo TRIMP/.test(HR),
  'sono due scale diverse: confonderle darebbe un numero senza significato');

console.log('\n— le due tabelle restano d accordo —');
checkTrue('si scrive prima la scheda, poi il completamento',
  COMPLETA.indexOf('workout_plans?id=eq.') < COMPLETA.indexOf('rest/v1/completed_workouts'));
// Si guardano i TRE campi che devono tornare indietro, ciascuno per
// conto suo. La versione precedente pretendeva che fossero scritti di
// fila in quell'ordine, e il controllo e' caduto appena ne e' stato
// aggiunto un quarto (status) in mezzo — un fallimento che non
// corrispondeva a nessun guasto.
const RIPIEGO = /completed: false[\s\S]{0,200}?garmin_activity_id: null/.exec(COMPLETA);
checkTrue('e se il secondo fallisce si torna indietro',
  !!RIPIEGO && /completed_at: null/.test(RIPIEGO[0]),
  'altrimenti la scheda risulterebbe fatta senza il record che la racconta');
checkTrue('dicendolo',
  /Completamento annullato/.test(COMPLETA));

console.log('\n— niente doppioni —');
checkTrue('si controlla se l attivita e gia legata a un altra scheda',
  /garmin_activity_id=eq\.\$\{activityId\}/.test(COMPLETA));
checkTrue('e si risponde 409 con il nome di quella scheda',
  /status\(409\)/.test(COMPLETA) && /gia stata usata per un altra scheda/.test(COMPLETA));
checkTrue('ma completare DUE VOLTE la stessa scheda non e un doppione',
  /gia\[0\]\.id !== planId/.test(COMPLETA),
  'ripetere lo stesso abbinamento deve poter correggere, non bloccare');

console.log('\n— il ripiego sulla migrazione 010 —');
checkTrue('le colonne nuove sono opzionali',
  /const opzionali = \{\};/.test(COMPLETA) &&
  /opzionali\.garmin_zone_seconds/.test(COMPLETA));
checkTrue('si toglie UNA colonna alla volta, leggendone il nome',
  /Could not find the '\(\[\^'\]\+\)' column/.test(COMPLETA) &&
  /delete opzionali\[nome\]/.test(COMPLETA),
  'il ripiego tutto-o-niente ha gia causato quattro guasti in produzione');
checkTrue('e solo se la colonna e fra le opzionali',
  /hasOwnProperty\.call\(opzionali, nome\)/.test(COMPLETA),
  'un errore su una colonna che pretendiamo non va mascherato');
checkTrue('l utente viene avvisato di cosa manca',
  // Senza la /i il controllo cadeva per una maiuscola: ora l'avviso e'
  // una frase a se', non un pezzo di frase.
  /manca la migrazione 010/i.test(COMPLETA));

// ─── La traccia e il tracciato cardiaco dal dettaglio JSON ────────────
// I numeri sono quelli VERI misurati il 10 dicembre sull'attivita'
// 25343285068: 608 punti, il primo a 1796829543000 ms e l'ultimo a
// 1796830150000, cioe' 607 secondi, un punto al secondo.
const T0 = 1796829543000;
function polilinea(n, opt) {
  const o = opt || {};
  const p = [];
  for (let i = 0; i < n; i++) {
    p.push({ lat: 39.896172573789954 + i * 0.00001,
             lon: 8.581701926887035 + i * 0.00001,
             altitude: null, time: T0 + i * 1000, valid: true });
  }
  if (o.conZero)    p.splice(2, 0, { lat: 0, lon: 0, time: T0, valid: true });
  if (o.conInvalido) p.splice(1, 0, { lat: 39.9, lon: 8.58, time: T0, valid: false });
  if (o.conAssurdo)  p.splice(1, 0, { lat: 999, lon: 8.58, time: T0, valid: true });
  return { geoPolylineDTO: { polyline: p } };
}

console.log('\n— la traccia GPS dal JSON —');
const tre = srv.garminTracciaGps(polilinea(3));
check('tre punti diventano tre coppie', tre.length, 3);
check('arrotondate a 5 decimali, circa un metro', tre[0], [39.89617, 8.5817]);
checkTrue('e sono coppie [lat, lon], come vuole gps_track',
  Array.isArray(tre[0]) && tre[0].length === 2,
  'la colonna esiste dalla migrazione 001 e la disegna route-map.js');

check('il punto (0,0) si scarta: e in mezzo all Atlantico',
      srv.garminTracciaGps(polilinea(3, { conZero: true })).length, 3);
check('e un punto marcato non valido pure',
      srv.garminTracciaGps(polilinea(3, { conInvalido: true })).length, 3);
check('e una latitudine impossibile',
      srv.garminTracciaGps(polilinea(3, { conAssurdo: true })).length, 3);
checkTrue('un punto solo non e un percorso',
  srv.garminTracciaGps(polilinea(1)) === null,
  'sarebbe una mappa con uno spillo');
checkTrue('niente polilinea, niente traccia',
  srv.garminTracciaGps({ geoPolylineDTO: { polyline: [] } }) === null);
checkTrue('e un dettaglio vuoto non fa cadere niente',
  srv.garminTracciaGps(null) === null);

const lunga = srv.garminTracciaGps(polilinea(608));
check('608 punti veri scendono a 500', lunga.length, 500);
check('la partenza resta esatta', lunga[0], [39.89617, 8.5817]);
check('e l arrivo anche', lunga[499],
      [Math.round((39.896172573789954 + 607 * 0.00001) * 1e5) / 1e5,
       Math.round((8.581701926887035  + 607 * 0.00001) * 1e5) / 1e5]);
check('il tetto e lo stesso del percorso dal file', srv.GARMIN_MAX_PUNTI, 500);
checkTrue('e il file lo conferma, non e una coincidenza',
  /MAX_TRACK_POINTS = 500/.test(fs.readFileSync(p('public', 'js', 'tcx-import.js'), 'utf8')),
  'le due provenienze scrivono nella stessa colonna');

console.log('\n— il tracciato cardiaco dai campioni —');
// Le colonne come le dichiara Garmin: 24 descrittori, directHeartRate
// in posizione 0 (misurato il 10 dicembre).
function dettaglioFc(n, opt) {
  const o = opt || {};
  const desc = [
    { metricsIndex: 0, key: 'directHeartRate' },
    { metricsIndex: 1, key: o.tempo === 'nessuno' ? 'directSpeed' : 'directTimestamp' },
    { metricsIndex: 2, key: 'directSpeed' }
  ];
  if (o.senzaFc) desc[0].key = 'directCadence';
  // Le colonne SCAMBIATE: la frequenza in fondo invece che in testa.
  // Serve a distinguere una ricerca per NOME da una per posizione, che
  // sui dati veri darebbero lo stesso risultato per caso.
  if (o.fcAltrove) { desc[0].key = 'directSpeed'; desc[2].key = 'directHeartRate'; }
  const righe = [];
  for (let i = 0; i < n; i++) {
    const t = o.tempoX1000 ? (T0 + i * 1000) * 1000 : T0 + i * 1000;
    const bpm = 120 + (i % 10);
    righe.push({ metrics: o.fcAltrove ? [3.1, t, bpm] : [bpm, t, 3.1] });
  }
  if (o.fuoriOrdine && righe.length > 3) {
    righe[2].metrics[1] = righe[1].metrics[1];
  }
  return { metricDescriptors: desc, activityDetailMetrics: righe };
}

const fc = srv.garminSerieCardiaca(dettaglioFc(608), 10);
check('608 campioni scendono a 500',       fc.length, 500);
check('il primo parte da zero secondi',    fc[0][0], 0);
check('coi bpm arrotondati',               fc[0][1], 120);
check('e l ultimo e la durata vera: 607 s', fc[499][0], 607);
checkTrue('sono coppie [secondi, bpm], come vuole hr_series',
  Array.isArray(fc[0]) && fc[0].length === 2,
  'la colonna esiste dalla migrazione 008 e la legge hr-model.js');

const scambiate = srv.garminSerieCardiaca(dettaglioFc(608, { fcAltrove: true }), 10);
check('la colonna si cerca per NOME, non per posizione',
      scambiate[0][1], 120);
checkTrue('e infatti non legge la velocita al posto dei battiti',
  scambiate.every(x => x[1] >= 120 && x[1] <= 129),
  'l ordine e quello che manda Garmin, e un giorno potrebbe non esserlo');

checkTrue('senza la colonna della frequenza non si inventa niente',
  srv.garminSerieCardiaca(dettaglioFc(10, { senzaFc: true }), 10) === null);
const senzaTempo = srv.garminSerieCardiaca(dettaglioFc(11, { tempo: 'nessuno' }), 10);
checkTrue('senza una colonna del tempo si ripiega sulla spaziatura uniforme',
  Array.isArray(senzaTempo) && senzaTempo.length === 11,
  'i campioni di Garmin sono equidistanti');
check('distribuiti sulla durata dell attivita', senzaTempo[10][0], 600);
checkTrue('ma senza nemmeno la durata si rinuncia',
  srv.garminSerieCardiaca(dettaglioFc(11, { tempo: 'nessuno' }), null) === null,
  'un tracciato inventato falserebbe le zone in silenzio');

// IL CONTROLLO CHE CONTA DI PIU'.
checkTrue('un tempo mille volte troppo grande viene RIFIUTATO',
  srv.garminSerieCardiaca(dettaglioFc(20, { tempoX1000: true }), 10) === null,
  'e il guasto che la migrazione 008 e stata scritta per chiudere: ' +
  'le percentuali in zona sarebbero false senza che nulla lo segnali');
checkTrue('un tracciato piu corto dell attivita invece si accetta',
  Array.isArray(srv.garminSerieCardiaca(dettaglioFc(200), 10)),
  'la fascia puo perdere il contatto, o fermarsi prima');
checkTrue('e un tracciato lungo nove secondi su dieci minuti pure',
  srv.garminSerieCardiaca(dettaglioFc(10), 10) === null,
  'l 1,5% della sessione non descrive la sessione: le percentuali in ' +
  'zona sarebbero calcolate su niente');
const ordinati = srv.garminSerieCardiaca(dettaglioFc(608, { fuoriOrdine: true }), 10);
checkTrue('i campioni fuori ordine si scartano',
  ordinati.every((x, i) => i === 0 || x[0] > ordinati[i - 1][0]),
  'il tempo in zona si calcola per intervalli: uno all indietro lo spezza');

console.log('\n— come finiscono nel database —');
checkTrue('la traccia e il tracciato si scrivono fra le colonne opzionali',
  /opzionali\.gps_track = traccia/.test(COMPLETA) &&
  /opzionali\.hr_series = serieFc/.test(COMPLETA),
  'se una colonna mancasse, il completamento non deve morire con lei');
checkTrue('i tentativi del ripiego bastano per TUTTE le opzionali',
  /Object\.keys\(opzionali\)\.length \+ 1/.test(COMPLETA),
  'con un numero fisso, l ultima colonna scartata porterebbe via tutto');
checkTrue('il dettaglio si chiede con la risoluzione piena',
  /maxChartSize=1000&maxPolylineSize=1000/.test(bodyOf(SRC, 'garminTracciati')),
  'col default tornavano 166 campioni sui 608 misurati');
// Cosa succede quando il dettaglio non arriva lo prova test-garmin-file.js,
// facendo girare il server.
checkTrue('mappa e battito li cerca garminTracciati', /await garminTracciati\(activityId, att, token, garminCall\)/.test(COMPLETA));
checkTrue('non si avvisa per una mappa che non puo esserci',
  !/avvisi\.push\('Garmin non ha dato la traccia/.test(COMPLETA),
  'su tapis roulant manca sempre: avvisare ogni volta insegna a ignorare gli avvisi');
checkTrue('ma si avvisa se la frequenza c era e il tracciato no',
  /!serieFc && att\.fcMedia !== null/.test(COMPLETA));

console.log('\n— piu di una attivita nello stesso giorno —');
// I SEI VALORI che il database accetta davvero, letti dal vincolo
// workout_plans_activity_type_check il 10 dicembre. Scrivere fuori da
// questa lista non produce un campo strano: fa RIFIUTARE l'intera riga,
// quindi l'attivita' non verrebbe importata affatto.
const TIPI_AMMESSI = ['running', 'gym', 'yoga', 'cycling', 'mobility', 'walking'];

check('running resta running',             srv.garminTipoApp('running'), 'running');
check('strength_training diventa gym',     srv.garminTipoApp('strength_training'), 'gym');
checkTrue('e non resta strength_training',
  srv.garminTipoApp('strength_training') !== 'strength_training',
  'il vincolo rifiuterebbe la riga INTERA, e l attivita sarebbe persa');
check('indoor_cycling diventa cycling',    srv.garminTipoApp('indoor_cycling'), 'cycling');
check('hiking diventa walking',            srv.garminTipoApp('hiking'), 'walking');
check('trail_running diventa running',     srv.garminTipoApp('trail_running'), 'running');
check('pilates diventa mobility',          srv.garminTipoApp('pilates'), 'mobility');
check('una chiave sconosciuta che contiene "run" si colloca comunque',
      srv.garminTipoApp('ultra_run_something'), 'running');
check('e una del tutto ignota non blocca l import',
      srv.garminTipoApp('padel'), 'gym');
check('e nemmeno un tipo assente',         srv.garminTipoApp(null), 'gym');
checkTrue('NESSUNA traduzione esce dai sei valori ammessi',
  Object.keys(srv.GARMIN_TIPI).concat(
    ['padel', 'swimming', null, undefined, '', 'cose_mai_viste', 'YOGA', 'Running'])
    .every(k => TIPI_AMMESSI.indexOf(srv.garminTipoApp(k)) !== -1),
  'basta un valore fuori lista perche la scheda non venga creata');
checkTrue('e la tabella di traduzione punta solo a quei sei',
  Object.keys(srv.GARMIN_TIPI).every(
    k => TIPI_AMMESSI.indexOf(srv.GARMIN_TIPI[k]) !== -1));

const riass = srv.garminRiassunto(srv.garminDaAttivita(VERA));
checkTrue('il riepilogo di main_phase non e vuoto: la colonna e NOT NULL',
  typeof riass === 'string' && riass.length > 10, riass);
checkTrue('e dice da dove viene', /Garmin/.test(riass));
check('anche di un attivita senza nessun dato', srv.garminRiassunto({
  durataMin: null, distanzaKm: null, fcMedia: null, fcMax: null, calorie: null
}), 'Importata da Garmin.');

checkTrue('la rotta accetta una scheda NUOVA, oltre a una esistente',
  /body\.nuova === true/.test(COMPLETA) && /if \(!nuova && !\/\^\[0-9a-f-\]/.test(COMPLETA),
  'la seconda attivita del giorno non ha una scheda a cui attaccarsi');
checkTrue('la crea coi soli campi obbligatori, e la riempie il PATCH',
  /objective:/.test(COMPLETA) && /main_phase: garminRiassunto/.test(COMPLETA) &&
  /activity_type: garminTipoApp/.test(COMPLETA),
  'una sola strada di scrittura, ripiego compreso');
checkTrue('nasce "da_fare" e non "completato"',
  /status: 'da_fare',\s*\n?\s*completed: false/.test(COMPLETA),
  'per un istante direbbe due cose diverse di se');
checkTrue('e il completamento segna lo stato, come fa l app a mano',
  /status: 'completato'/.test(COMPLETA),
  'ometterlo lasciava "da fare" su una scheda fatta');
checkTrue('se poi qualcosa va storto la scheda creata si CANCELLA',
  /ripulisciSeCreata/.test(COMPLETA) && /method: 'DELETE'/.test(COMPLETA),
  'lasciarla a "da fare" metterebbe in programma un allenamento inventato');
checkTrue('e si ripulisce anche quando fallisce l aggiornamento, non solo il record',
  (COMPLETA.match(/await ripulisciSeCreata\(\)/g) || []).length >= 3,
  'tre uscite di errore dopo la creazione: PATCH fallita, PATCH a vuoto, INSERT fallita');
checkTrue('una scheda che NON abbiamo creato torna a "da fare", non viene cancellata',
  /status: 'da_fare', garmin_activity_id: null/.test(COMPLETA),
  'e una scheda dell utente: si annulla il completamento, non la si butta');

checkTrue('si possono spuntare piu attivita',
  /type="checkbox" class="gc-sel"/.test(CLI),
  'in un giorno si fa corsa la mattina e pesi la sera');
checkTrue('e un radio dice QUALE completa la scheda aperta',
  /name="gcPrim"/.test(CLI));
checkTrue('il radio di una riga non spuntata e disabilitato',
  /radio\.disabled = !dentro/.test(CLI),
  'non si completa una scheda con un attivita che non si sta importando');
checkTrue('se la principale viene despuntata il ruolo passa a un altra',
  /if \(!prim && scelte\.length\)/.test(CLI),
  'una selezione senza principale lascerebbe il pulsante senza significato');
checkTrue('le altre si chiedono con nuova:true',
  /nuova: true, activityId/.test(CLI));
checkTrue('e una chiamata per attivita, non una sola per tutte',
  /for \(var i = 0; i < ordine\.length; i\+\+\)/.test(CLI) &&
  /await chiedi\('\/api\/garmin\/complete'/.test(CLI),
  'ogni chiamata e atomica sul server: se la terza fallisce le prime due restano');
checkTrue('un fallimento non ferma le altre',
  /catch \(err\) \{[\s\S]{0,200}?segna\(id/.test(CLI),
  'perdere le attivita riuscite per una fallita sarebbe un danno in piu');
checkTrue('e l esito si vede riga per riga',
  /gc-esito--ok/.test(CLI) && /gc-esito--ko/.test(CLI));
checkTrue('la nota va SOLO alla sessione in cui e stata scritta',
  /nuova: true, activityId: Number\(id\), note: ''/.test(CLI),
  'darla anche alle altre attribuirebbe a ognuna parole scritte per un altra');
checkTrue('se non entra niente la finestra resta aperta coi motivi',
  /if \(!fatte\) \{/.test(CLI) && /disabled = false/.test(CLI),
  'richiuderla costringerebbe a ricominciare alla cieca');
checkTrue('il pulsante dice quante schede creera',
  /schede nuove/.test(CLI),
  'un pulsante che crea tre righe nel database deve dirlo prima');
checkTrue('e il CSS della riga selezionata esiste',
  /\.gc-att\.is-scelta/.test(CSS) && /\.gc-esito--ok/.test(CSS));

console.log('\n— si dichiara cosa e arrivato, senza promesse —');
// QUESTI CONTROLLI SONO STATI CAPOVOLTI il 10 dicembre.
//
// Pretendevano che la finestra avvertisse "la mappa non c e", ed era
// giusto finche' era vero. Ora la traccia arriva in JSON, l'avviso e'
// stato tolto, e il controllo giusto e' l'opposto: che la frase NON ci
// sia piu', e che quello che si annuncia venga da cosa il server ha
// davvero letto.
//
// La versione precedente cercava "traccia GPS" in tutto il file ed e'
// rimasta verde quando ho rotto la finestra: quelle parole compaiono
// anche nei commenti, e un commento sopravvive alla rimozione del codice
// che descrive. Si guarda il MARKUP, senza commenti.
const CLI_CODICE = senzaCommenti(CLI);
checkTrue('la finestra NON avverte piu che la mappa manca',
  !/gc-avviso/.test(CLI_CODICE) && !/niente mappa/.test(CLI_CODICE),
  'sarebbe falso, e insegnerebbe a ignorare gli avvisi');
checkTrue('cosa e arrivato lo dice il SERVER, attivita per attivita',
  /r\.tracciaPunti/.test(CLI_CODICE) && /r\.serieFcPunti/.test(CLI_CODICE),
  'una seduta di pesi non ha traccia: annunciarla manderebbe a cercarla');
checkTrue('e il messaggio nomina la mappa solo se c e',
  /if \(r\.tracciaPunti\) [\s\S]{0,60}?'mappa'/.test(CLI_CODICE));
checkTrue('il riquadro delle zone non dice piu che serve il file',
  !/serve ancora il file/.test(HR) && !/mappa del percorso non c/.test(HR),
  'il riquadro compare per i campioni cardiaci, non per la mappa');
checkTrue('"Da file" non e stato toccato',
  /completeFromFile\('\$\{workout\.id\}'\)/.test(DASH),
  'resta la strada per i file che si hanno gia, e per le attivita vecchie');

console.log('\n— scelta a mano, non indovinata —');
checkTrue('si chiede l elenco di UN giorno',
  /\/api\/garmin\/activities\?date=/.test(CLI));
checkTrue('filtrato sul giorno LOCALE',
  /inizioLocale \|\| ''\)\.slice\(0, 10\) === giorno/.test(ELENCO),
  'una corsa delle 00:30 appartiene alla notte di chi l ha fatta');
// Il gesto e' cambiato il 10 dicembre: non piu' un clic che completa
// subito, ma una spunta per riga e un pulsante di conferma. Quello che
// NON e' cambiato, ed e' il motivo del controllo, e' che la scelta la fa
// l'utente e non un abbinamento automatico.
checkTrue('ed e l utente a scegliere quale',
  /data-id="/.test(CLI) && /selezionate\(\)/.test(CLI) && /#gcConferma/.test(CLI),
  'un abbinamento sbagliato finisce nello storico e falsa tutto il resto');
checkTrue('e niente si scrive prima della conferma',
  /conferma\.addEventListener\('click', esegui\)/.test(CLI) &&
  !/addEventListener\('change',\s*esegui/.test(CLI),
  'una spunta non deve scrivere nel database da sola');
checkTrue('il giorno si puo correggere',
  /id="gcGiorno"/.test(CLI) && /addEventListener\('change'/.test(CLI));
checkTrue('e c e il campo note, che arriva all AI',
  /id="gcNote"/.test(CLI) && /note:/.test(CLI));

console.log('\n— protezione, forma, stile —');
checkTrue('entrambe le rotte dietro requireAuth',
  /app\.get\('\/api\/garmin\/activities', requireAuth,/.test(SRC) &&
  /app\.post\('\/api\/garmin\/complete', requireAuth,/.test(SRC));
checkTrue('si scrive col token dell utente',
  /'Authorization': 'Bearer ' \+ req\.userToken/.test(COMPLETA));
['service_role', 'SERVICE_ROLE'].forEach(v =>
  checkTrue('nessun "' + v + '"', COMPLETA.indexOf(v) === -1));
checkTrue('planId validato come uuid',
  /\[0-9a-f-\]\{36\}/.test(COMPLETA));
checkTrue('activityId validato come numero',
  /Number\.isFinite\(activityId\)/.test(COMPLETA));
checkTrue('il testo passa dall escape', /function esc\(/.test(CLI) && /esc\(a\.nome/.test(CLI));
checkTrue('il pulsante c e sulla seduta di oggi',
  /onclick="completeFromGarmin\('\$\{escapeHtml\(w\.id\)\}'\)">Prendi da Garmin/.test(DASH));
checkTrue('e nel dettaglio, che prima si chiude',
  /closeModal\('workoutDetailsModal'\);completeFromGarmin\('\$\{workout\.id\}'\)/.test(DASH));
checkTrue('lo script e caricato DOPO dashboard.js',
  HTML.indexOf('/js/garmin-complete.js') > HTML.indexOf('/js/dashboard.js'),
  'usa window.findWorkout e window.dashboardRefresh, esposti da li');
checkTrue('che infatti li espone',
  /window\.findWorkout = function/.test(DASH) && /window\.dashboardRefresh = function/.test(DASH));
checkTrue('la finestra scorre con piu attivita',
  /\.gc-body[,)][^{]*\{[^}]*min-height: 0/.test(CSS),
  'stessa trappola gia vista nella finestra dell import da file');

console.log('\n— la migrazione 010 —');
checkTrue('additiva', /ADD COLUMN IF NOT EXISTS garmin_zone_seconds jsonb/.test(MIG) &&
                      /ADD COLUMN IF NOT EXISTS garmin_training_load/.test(MIG));
checkTrue('e non cancella niente',
  !/DROP TABLE|DROP COLUMN|DELETE FROM|TRUNCATE/.test(MIG));
checkTrue('il carico ha un vincolo di sanita',
  /workout_plans_garmin_load_range/.test(MIG));
checkTrue('e finisce con una verifica', /VERIFICA/.test(MIG) && /zone_seconds/.test(MIG));

console.log('\n' + (fail === 0
  ? `  Tutti i ${pass} controlli del completamento da Garmin superati.`
  : `  ${fail} FALLITI su ${pass + fail}.`));
process.exit(fail === 0 ? 0 : 1);

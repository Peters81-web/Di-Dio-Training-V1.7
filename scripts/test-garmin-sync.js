#!/usr/bin/env node
/**
 * test-garmin-sync.js
 *
 * Verifica la sincronizzazione del recupero dalla Garmin Personal API.
 *
 * COSA SORVEGLIA, IN ORDINE DI IMPORTANZA
 *
 * 1. LA SCELTA "C". Garmin vince sui valori inseriti a mano, ma ogni
 *    sostituzione viene ELENCATA. Un aggiornamento che non dice cosa ha
 *    cambiato e' indistinguibile da una perdita, e la colonna source
 *    nasce (migrazione 007) proprio per non sostituire in silenzio un
 *    dato di una provenienza con uno di un'altra.
 * 2. NESSUNA CREDENZIALE ELEVATA. Le scritture viaggiano col token
 *    dell'utente, quindi le policy RLS si applicano. Un service_role qui
 *    scavalcherebbe le regole per comodita'.
 * 3. LE UNITA'. Garmin conta in secondi, daily_metrics in minuti. Una
 *    divisione sbagliata produce un sonno di 27000 minuti, che nessun
 *    vincolo del database accetta ma che a schermo sembrerebbe solo
 *    strano.
 * 4. IL VINCOLO SULLE FASI. profondo + REM non puo' superare il totale:
 *    gli arrotondamenti possono sforare, e il database rifiuterebbe
 *    l'intera riga perdendo anche la durata.
 *
 * Le funzioni pure vengono ESEGUITE sui dati veri osservati nella
 * diagnosi, non cercate nel testo.
 *
 * Uso:  node scripts/test-garmin-sync.js
 */
'use strict';
const fs   = require('fs');
const path = require('path');

const p    = (...a) => path.join(__dirname, '..', ...a);
const SRC  = fs.readFileSync(p('index.js'), 'utf8');
const CLI  = fs.readFileSync(p('public', 'js', 'garmin-sync.js'), 'utf8');
const HTML = fs.readFileSync(p('public', 'html', 'profile.html'), 'utf8');
const MIG  = fs.readFileSync(p('migrations', '009-garmin-sync.sql'), 'utf8');
const SW   = fs.readFileSync(p('public', 'sw.js'), 'utf8');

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

const iRotta = SRC.indexOf("app.post('/api/garmin/sync'");
const ROTTA = senzaCommenti(SRC.slice(iRotta, SRC.indexOf('\n});', iRotta) + 4));

// Le funzioni pure del server, eseguite.
const KS = /const GARMIN_SYNC_MAX_GIORNI = \d+;/.exec(SRC);
const KC = /const GARMIN_CAMPI_RECUPERO = \[[\s\S]*?\];/.exec(SRC);
const srv = new Function(
  (KS ? KS[0] : '') + '\n' + (KC ? KC[0] : '') + '\n' +
  bodyOf(SRC, 'garminIntervallo') + '\n' + bodyOf(SRC, 'garminMinuti') + '\n' +
  (/const GARMIN_LIMITI = \{[\s\S]*?\n\};/.exec(SRC) || [''])[0] + '\n' +
  bodyOf(SRC, 'garminNelLimite') + '\n' +
  bodyOf(SRC, 'garminRaccogliRecupero') + '\n' + bodyOf(SRC, 'garminDifferenze') + '\n' +
  'return { garminIntervallo, garminMinuti, garminRaccogliRecupero, ' +
  'garminDifferenze, garminNelLimite, GARMIN_LIMITI, GARMIN_SYNC_MAX_GIORNI };')();

// E quella del client.
const cli = (function () {
  const win = {}, doc = { addEventListener() {} };
  new Function('window', 'document', CLI)(win, doc);
  return win.GarminSync;
})();

// I dati VERI osservati nella diagnosi del 7 dicembre.
const SONNO_VERO = [{
  calendarDate: '2026-11-30', sleepTimeSeconds: 27000,
  deepSleepSeconds: 4260, lightSleepSeconds: 20760,
  remSleepSeconds: 1980, awakeSleepSeconds: 2460
}];
const HRV_VERO = { hrvSummaries: [
  { calendarDate: '2026-11-30', lastNightAvg: 40, weeklyAvg: 46,
    lastNight5MinHigh: 65, status: 'UNBALANCED' }
] };

console.log('\n— le unita: Garmin conta in secondi, noi in minuti —');
check('27000 secondi sono 450 minuti', srv.garminMinuti(27000), 450);
check('e 4260 sono 71',                srv.garminMinuti(4260), 71);
check('null resta null, non diventa zero', srv.garminMinuti(null), null);
check('e nemmeno un testo diventa zero',   srv.garminMinuti('7h'), null);

console.log('\n— la riga composta dai dati veri —');
const righe = srv.garminRaccogliRecupero(SONNO_VERO, HRV_VERO, { '2026-11-30': 50 });
const r = righe['2026-11-30'];
check('sonno totale',   r.sleep_minutes, 450);
check('sonno profondo', r.sleep_deep_minutes, 71);
check('sonno REM',      r.sleep_rem_minutes, 33);
check('FC a riposo',    r.resting_hr, 50);
check('variabilita dalla MEDIA DELLA NOTTE', r.hrv_rmssd, 40);
checkTrue('e non dalla media settimanale',  r.hrv_rmssd !== 46,
  'weeklyAvg e gia una media di medie: falserebbe la linea di base che l app calcola');
checkTrue('il tempo sveglio non entra nel totale',
  r.sleep_minutes === 450 && 27000 === 4260 + 20760 + 1980,
  'sleepTimeSeconds esclude gia awakeSleepSeconds');

console.log('\n— il vincolo sulle fasi non deve far perdere la riga —');
// profondo + REM > totale: il database rifiuterebbe TUTTA la riga.
const incoerente = srv.garminRaccogliRecupero(
  [{ calendarDate: '2026-12-01', sleepTimeSeconds: 600,
     deepSleepSeconds: 400, remSleepSeconds: 400 }], null, {});
check('la durata totale si salva', incoerente['2026-12-01'].sleep_minutes, 10);
checkTrue('ma le fasi incoerenti si scartano',
  incoerente['2026-12-01'].sleep_deep_minutes === undefined,
  'meglio perdere le fasi che l intera riga per un vincolo violato');

console.log('\n— un giorno senza orologio non inventa zeri —');
const vuoto = srv.garminRaccogliRecupero([], { hrvSummaries: [] }, {});
check('nessuna riga', Object.keys(vuoto).length, 0);
const soloFc = srv.garminRaccogliRecupero([], null, { '2026-12-02': 0 });
checkTrue('una FC a riposo di 0 non e un dato',
  !soloFc['2026-12-02'] || soloFc['2026-12-02'].resting_hr === undefined);

console.log('\n— LA SCELTA C: Garmin vince, ma lo dice —');
const cambiati = srv.garminDifferenze(righe, [{
  metric_date: '2026-11-30', hrv_rmssd: 44, resting_hr: 50,
  sleep_minutes: null, source: 'manual'
}]);
check('un solo valore cambiato', cambiati.length, 1);
check('ed e la variabilita',     cambiati[0].campo, 'variabilita');
check('da 44',                   cambiati[0].prima, 44);
check('a 40',                    cambiati[0].dopo, 40);
check('scritto a mano',          cambiati[0].scrittoDa, 'manual');
checkTrue('un valore IDENTICO non viene segnalato',
  !cambiati.some(c => c.campo === 'FC a riposo'),
  'altrimenti ogni sincronizzazione produrrebbe un elenco che nessuno legge');
checkTrue('e riempire un vuoto non e una sostituzione',
  !cambiati.some(c => c.campo === 'sonno'),
  'sleep_minutes era null: non si sta togliendo niente a nessuno');
check('una riga che non esisteva non genera segnalazioni',
  srv.garminDifferenze(righe, []).length, 0);
checkTrue('e il client li mostra uno per uno',
  /gr-cambiati/.test(CLI) && /c\.prima.*c\.dopo|prima.*→.*dopo/.test(CLI),
  'e la ragione per cui questo pannello esiste');

console.log('\n— nessuna credenziale elevata —');
checkTrue('le scritture usano il token dell UTENTE',
  /'Authorization': 'Bearer ' \+ req\.userToken/.test(ROTTA),
  'cosi le policy RLS si applicano normalmente');
['service_role', 'SERVICE_ROLE', 'serviceRole'].forEach(v => {
  checkTrue('nessun "' + v + '" nella rotta', ROTTA.indexOf(v) === -1,
    'scavalcherebbe le regole che proteggono una riga dall altra');
});
checkTrue('requireAuth conserva il token per questo scopo',
  /req\.userToken = token;/.test(SRC));
checkTrue('e la rotta e protetta',
  /app\.post\('\/api\/garmin\/sync', requireAuth,/.test(SRC));

console.log('\n— il periodo si spezza, e client e server concordano —');
check('tetto del server', srv.GARMIN_SYNC_MAX_GIORNI, 31);
check('e del client',     cli._GIORNI_PER_TRONCONE, 31);
checkTrue('sono lo stesso numero',
  srv.GARMIN_SYNC_MAX_GIORNI === cli._GIORNI_PER_TRONCONE,
  'un troncone piu lungo verrebbe rifiutato con un 400');
const pezzi = cli._tronconi('2026-07-05', '2026-12-07');
checkTrue('lo storico dal 5 luglio si divide in piu periodi', pezzi.length >= 5,
  pezzi.length + ' periodi');
check('il primo parte dalla data chiesta', pezzi[0].from, '2026-07-05');
check('l ultimo arriva alla data chiesta', pezzi[pezzi.length - 1].to, '2026-12-07');
checkTrue('i periodi non si sovrappongono e non lasciano buchi',
  pezzi.every((x, i) => i === 0 ||
    new Date(x.from) - new Date(pezzi[i - 1].to) === 86400000));
checkTrue('e nessuno supera il tetto',
  pezzi.every(x => (new Date(x.to) - new Date(x.from)) / 86400000 + 1 <= 31));
check('un solo giorno resta un solo periodo',
  cli._tronconi('2026-12-07', '2026-12-07'), [{ from: '2026-12-07', to: '2026-12-07' }]);
checkTrue('il server rifiuta un intervallo troppo lungo',
  /Intervallo troppo lungo/.test(ROTTA));
checkTrue('e un intervallo malformato',
  /Intervallo non valido/.test(ROTTA));

console.log('\n— i guasti si spiegano, non si subiscono —');
const senza = new Function(bodyOf(SRC, 'garminSenzaToken') + '\nreturn garminSenzaToken;')();
const scaduta = senza({ stato: 401 });
checkTrue('chiave scaduta: messaggio esplicito',
  /non ha accettato la chiave/.test(scaduta.corpo.error) && scaduta.corpo.chiave === true && scaduta.stato === 502,
  'e il guasto piu probabile nel tempo: la chiave dura un anno');
checkTrue('e dice come rigenerarla',
  /Impostazioni -> Chiave API personale/.test(scaduta.corpo.comeSiRisolve));
checkTrue('troppe letture, o Garmin giu: non si da la colpa alla chiave',
  [{ stato: 429 }, { stato: 503 }, { errore: 'timeout' }].every(r => { const x = senza(r); return !x.corpo.chiave && !/chiave/.test(x.corpo.error) && [429, 503].includes(x.stato); }));
check('tutte le rotte che leggono da Garmin lo chiedono qui',
  (SRC.match(/garminSenzaToken\(tokenRes\)/g) || []).length, 5);
checkTrue('migrazione 009 mancante: riconosciuta e spiegata',
  /migrazione 009/.test(ROTTA) && /source/.test(ROTTA),
  'senza, la colonna source rifiuta il valore garmin e l errore sarebbe incomprensibile');
checkTrue('lettura riuscita ma scrittura fallita: si distinguono',
  /Lettura da Garmin riuscita, ma la scrittura nel database no/.test(ROTTA));
checkTrue('il client mostra il "come si risolve" del server',
  /comeSiRisolve/.test(CLI),
  'quel testo e la cosa piu utile che ci sia: si mostra, non si riassume');
checkTrue('e i periodi gia scritti non si perdono',
  /non si sono persi/.test(CLI),
  'ogni troncone riuscito e guadagnato');

console.log('\n— la migrazione 009 —');
checkTrue('e additiva sulla colonna',  /ADD COLUMN IF NOT EXISTS garmin_activity_id/.test(MIG));
checkTrue('bigint, non integer',       /garmin_activity_id bigint/.test(MIG),
  'l id osservato e 25313336268, oltre i due miliardi di integer');
checkTrue('source accetta garmin',     /CHECK \(source IN \('manual', 'health_connect', 'garmin'\)\)/.test(MIG));
checkTrue('indice unico parziale contro i doppioni',
  /CREATE UNIQUE INDEX IF NOT EXISTS workout_plans_garmin_activity_unique/.test(MIG) &&
  /WHERE garmin_activity_id IS NOT NULL/.test(MIG),
  'l unicita si impone nel database, non nel codice');
checkTrue('idempotente',  /DROP CONSTRAINT IF EXISTS/.test(MIG) && /IF NOT EXISTS/.test(MIG));
checkTrue('e non cancella niente',
  !/DROP TABLE|DROP COLUMN|DELETE FROM|TRUNCATE/.test(MIG));
checkTrue('finisce con una verifica', /VERIFICA/.test(MIG) && /ammette_garmin/.test(MIG));

console.log('\n— il pannello nel Profilo —');
checkTrue('la sezione esiste',       /id="garminSection"/.test(HTML));
checkTrue('con i due campi data',    /id="garminFrom"/.test(HTML) && /id="garminTo"/.test(HTML));
checkTrue('il pulsante principale',  /id="garminSyncBtn"/.test(HTML));
checkTrue('e la scorciatoia 7 giorni', /id="garminRecentBtn"/.test(HTML));
checkTrue('lo script e caricato',    /src="\/js\/garmin-sync\.js"/.test(HTML));
checkTrue('non parte da solo',
  !/sincronizza\(\s*iso/.test(CLI.slice(0, CLI.indexOf('DOMContentLoaded'))),
  'una sincronizzazione automatica sbaglia mentre non guardi');
checkTrue('il testo passa dall escape',
  /function esc\(/.test(CLI) && /esc\(c\.giorno\)/.test(CLI));
const ver = /const CACHE_NAME  = 'didio-v(\d+)'/.exec(SW);
checkTrue('CACHE_NAME bumpato oltre la v71', ver && Number(ver[1]) > 71,
  ver ? 'v' + ver[1] : 'non trovato');

// ─── I LIMITI DEL DATABASE ────────────────────────────────────────────
//
// Un valore fuori scala fa rifiutare la richiesta intera. Questi
// controlli esistono perche' nessun campo nuovo nasca senza difesa.
// (Non era questa la causa del blocco del 14-20 dicembre: vedi in fondo.)

console.log('\n— i valori che il database non accetta —');
check('i limiti sono quelli dei vincoli CHECK veri', srv.GARMIN_LIMITI, {
  hrv_rmssd:          [1, 300],
  resting_hr:         [30, 120],
  sleep_minutes:      [0, 1440],
  sleep_deep_minutes: [0, 1440],
  sleep_rem_minutes:  [0, 1440]
});
check('una variabilita a 0 viene rifiutata', srv.garminNelLimite('hrv_rmssd', 0), null);
check('una a 41 passa',                      srv.garminNelLimite('hrv_rmssd', 41), 41);
check('una FC a riposo di 25 viene rifiutata', srv.garminNelLimite('resting_hr', 25), null);
check('un sonno di 2000 minuti pure',        srv.garminNelLimite('sleep_minutes', 2000), null);
check('e un valore non numerico',            srv.garminNelLimite('hrv_rmssd', '41'), null);
check('e NaN',                               srv.garminNelLimite('hrv_rmssd', NaN), null);

console.log('\n— una notte storta non fa perdere la giornata —');
const SONNO_OK = [{ calendarDate: '2026-12-18', sleepTimeSeconds: 27000,
                    deepSleepSeconds: 4260, remSleepSeconds: 1980 }];
const HRV_ZERO = { hrvSummaries: [{ calendarDate: '2026-12-18', lastNightAvg: 0 }] };
const scartati = [];
const r18 = srv.garminRaccogliRecupero(SONNO_OK, HRV_ZERO,
                                       { '2026-12-18': 54 }, scartati)['2026-12-18'];
check('la variabilita a 0 non finisce nella riga', r18.hrv_rmssd, undefined);
check('ma il sonno si',      r18.sleep_minutes, 450);
check('e la FC a riposo si', r18.resting_hr, 54);
check('e lo scarto viene DETTO, non taciuto', scartati,
      [{ giorno: '2026-12-18', campo: 'hrv_rmssd', valore: 0 }]);

console.log('\n— e una giornata tutta da buttare non diventa una riga vuota —');
// Dal ramo del SONNO, che e' l'unico a creare la riga prima di sapere
// se i valori sono buoni. Con la variabilita' la riga non nasce proprio,
// quindi un fixture fatto con quella non proverebbe la cancellazione.
const soloScarti = srv.garminRaccogliRecupero(
  [{ calendarDate: '2026-12-19', sleepTimeSeconds: 120000 }], null, {}, []);
check('nessuna riga per quel giorno', Object.keys(soloScarti).length, 0);
checkTrue('perche sarebbe una riga marcata "garmin" senza un solo dato',
  soloScarti['2026-12-19'] === undefined);

console.log('\n— il client mostra il motivo —');
// Si guarda chi PASSA il dato, non chi lo disegna: rompendo solo
// l'assegnazione, il codice che stampa resta li' e un controllo sul
// disegno continuerebbe a passare su una finestra ormai vuota.
checkTrue('il client raccoglie il motivo dalla risposta',
  /e\.giorniFalliti = dati\.giorniFalliti/.test(CLI) &&
  /e\.dettaglio\s*= dati\.dettaglio/.test(CLI),
  'dal telefono i log del server non si aprono');
checkTrue('e lo mostra, invece di rimandare ai log',
  /err\.giorniFalliti/.test(CLI) && /err\.dettaglio/.test(CLI));
checkTrue('i valori scartati arrivano fino allo schermo',
  /r\.scartati/.test(CLI) && /gr-scartati/.test(CLI));

// ─── LA SCRITTURA, CONTRO UN FINTO POSTGREST ──────────────────────────
//
// IL GUASTO DEL 14-20 DICEMBRE 2026. Il 20 c'era la sola FC a riposo:
// una riga con meno campi delle altre. PostgREST rifiuta con 400
// (PGRST102) un blocco dalle chiavi disomogenee, e l'intera settimana
// restava fuori. Il finto database qui sotto applica quella regola e i
// limiti dei vincoli, cosi' si prova il COMPORTAMENTO e non il testo.
function fintoDb() {
  const db = { righe: {}, richieste: 0 };
  db.upsert = async (corpo) => {
    db.richieste++;
    const no = (m) => ({ ok: false, status: 400, text: async () => JSON.stringify({ message: m }) });
    const firma = (r) => Object.keys(r).sort().join(',');
    if (new Set(corpo.map(firma)).size > 1) return no('All object keys must match');
    if (corpo.some(r => r.resting_hr > 120)) return no('violates daily_metrics_resting_hr_range');
    corpo.forEach(r => { db.righe[r.metric_date] = Object.assign({}, db.righe[r.metric_date], r); });
    return { ok: true, status: 201, text: async () => '' };
  };
  return db;
}

(async function () {
  const scrivi = new Function(bodyOf(SRC, 'garminGruppiPerCampi') + '\nasync ' +
    bodyOf(SRC, 'garminScriviGiornate') + '\nreturn garminScriviGiornate;')();
  const notte = (d, hr) => ({ metric_date: d, sleep_minutes: 450, hrv_rmssd: 47, resting_hr: hr || 54 });

  console.log('\n— una giornata con meno campi non blocca le altre —');
  let db = fintoDb();
  const settimana = [notte('2026-12-18'), notte('2026-12-19'),
                     { metric_date: '2026-12-20', resting_hr: 58 }, notte('2026-12-21')];
  check('il blocco unico verrebbe rifiutato, come il 20 dicembre',
        (await fintoDb().upsert(settimana)).status, 400);
  let e = await scrivi(settimana, db.upsert);
  check('entrano tutte e quattro', [e.riusciti, e.falliti.length], [4, 0]);
  check('con due richieste, non una per giorno', db.richieste, 2);
  check('e senza passare da un errore', e.primoStato, null);

  console.log('\n— quello che c era gia resta —');
  db = fintoDb();
  db.righe['2026-12-20'] = { metric_date: '2026-12-20', sleep_minutes: 400 };
  await scrivi(settimana, db.upsert);
  check('il sonno scritto a mano non viene azzerato',
        db.righe['2026-12-20'], { metric_date: '2026-12-20', sleep_minutes: 400, resting_hr: 58 });

  console.log('\n— una giornata rifiutata non ne trascina altre —');
  db = fintoDb();
  e = await scrivi([notte('2026-12-18'), notte('2026-12-19', 300), notte('2026-12-21')], db.upsert);
  check('le due buone entrano', e.riusciti, 2);
  check('e della terza si dice giorno e motivo', e.falliti,
        [{ giorno: '2026-12-19', motivo: 'violates daily_metrics_resting_hr_range' }]);
  checkTrue('la rotta usa davvero questa funzione',
    /await garminScriviGiornate\(payload, upsert\)/.test(ROTTA) && /if \(!scritte\.riusciti\)/.test(ROTTA));

  console.log('\n' + (fail === 0
    ? `  Tutti i ${pass} controlli della sincronizzazione Garmin superati.`
    : `  ${fail} FALLITI su ${pass + fail}.`));
  process.exit(fail === 0 ? 0 : 1);
})();

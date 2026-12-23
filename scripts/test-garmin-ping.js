#!/usr/bin/env node
/**
 * test-garmin-ping.js
 *
 * Verifica l'endpoint di diagnosi della Garmin Connect Personal API.
 *
 * PERCHE' ESISTE
 * /api/garmin/ping serve a decidere quanto lavoro sia la sincronizzazione
 * vera, e in particolare a rispondere a una domanda sola: il file di
 * un'attivita' arriva in TCX/GPX — che tcx-import.js sa gia' leggere — o
 * in FIT, che e' binario e richiede un lettore nuovo. Da li' dipende se
 * parliamo di giorni o di settimane.
 *
 * COSA SORVEGLIA DAVVERO
 * Un endpoint di diagnosi tocca due cose delicate insieme: una
 * CREDENZIALE e un DATABASE. Quindi i controlli piu' importanti qui non
 * riguardano la diagnosi, ma i suoi limiti:
 *
 *   1. la chiave e il token non devono MAI finire nella risposta, che e'
 *      fatta apposta per essere copiata e incollata altrove;
 *   2. l'endpoint non deve scrivere niente nel database;
 *   3. deve stare dietro l'autenticazione come tutte le altre rotte;
 *   4. un fallimento deve essere leggibile, non inghiottito.
 *
 * Le funzioni pure vengono ESEGUITE, non cercate nel testo: il
 * mascheramento di una credenziale si dimostra solo passandogliene una.
 *
 * Uso:  node scripts/test-garmin-ping.js
 */
'use strict';
const fs   = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');
const ENV = fs.readFileSync(path.join(__dirname, '..', '.env.example'), 'utf8');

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

// Il corpo del gestore della rotta, isolato: i controlli su "non scrive
// nel database" devono guardare QUESTO, non tutto index.js, dove di
// scritture ce ne sono parecchie e legittime.
const iRotta = SRC.indexOf("app.get('/api/garmin/ping'");
const ROTTA = senzaCommenti(
  SRC.slice(iRotta, SRC.indexOf('\n});', iRotta) + 4));

// Le funzioni pure, eseguite davvero.
const SEG = /const GARMIN_CAMPI_SEGRETI = [^;]+;/.exec(SRC);
// garminShape maschera anche le coordinate (vedi test-garmin-traccia.js):
// senza questa costante la funzione gira ma lancia alla prima posizione,
// e il guasto sembrerebbe suo invece che di questo caricamento.
const POS = /const GARMIN_CAMPI_POSIZIONE = [^;]+;/.exec(SRC);
const mod = new Function(
  (SEG ? SEG[0] : '') + '\n' + (POS ? POS[0] : '') + '\n' +
  bodyOf(SRC, 'garminShape') + '\n' +
  bodyOf(SRC, 'garminFormatoFile') + '\n' +
  bodyOf(SRC, 'garminDay') + '\n' +
  bodyOf(SRC, 'garminEstraiToken') + '\n' +
  'return { garminShape, garminFormatoFile, garminDay, garminEstraiToken };')();

console.log('\n— la credenziale non esce mai dal server —');
const conToken = mod.garminShape({ access_token: 'abc123', expires_in: 86400 });
checkTrue('un access_token corto viene mascherato',
  !JSON.stringify(conToken).includes('abc123'),
  'senza, un token breve finirebbe in un report nato per essere incollato');
check('e se ne riporta solo la lunghezza',
  conToken.access_token, 'string (6 caratteri) [nascosto]');
['token', 'accessToken', 'apiKey', 'api_key', 'Authorization', 'refresh_secret',
 'password', 'jwt'].forEach(function (nome) {
  const o = {}; o[nome] = 'SEGRETO';
  checkTrue('mascherato anche "' + nome + '"',
    !JSON.stringify(mod.garminShape(o)).includes('SEGRETO'));
});
checkTrue('ma i campi normali restano leggibili',
  JSON.stringify(mod.garminShape({ calendarDate: '2026-12-07' })).includes('2026-12-07'),
  'servono a capire il formato delle date');
checkTrue('e i numeri pure',
  JSON.stringify(mod.garminShape({ sleepTimeSeconds: 27000 })).includes('27000'),
  'e l unico modo di distinguere secondi da minuti');

console.log('\n— il token arriva NUDO, non dentro un JSON —');
// Trovato sul servizio vero: lo scambio risponde 200 con il token come
// testo semplice, circa 1200 caratteri. La prima versione cercava un
// campo access_token, non lo trovava, e la diagnosi si fermava al primo
// passo pur avendo gia' in mano un token valido.
const jwt = 'eyJhbGciOi' + 'x'.repeat(1172);
const daTesto = mod.garminEstraiToken(null, jwt);
check('il corpo in chiaro viene accettato', daTesto.token, jwt);
check('e il report dice come', daTesto.come, 'corpo della risposta, testo semplice');
check('con la lunghezza, non il contenuto', daTesto.lunghezza, 1182);
checkTrue('"come" non contiene mai il token',
  !JSON.stringify({ come: daTesto.come, lunghezza: daTesto.lunghezza }).includes(jwt.slice(0, 40)),
  'quel campo finisce dritto nel report');
check('gli spazi intorno si tolgono',
  mod.garminEstraiToken(null, '\n  ' + jwt + '  \n').token, jwt);

checkTrue('una pagina d errore travestita da 200 viene RIFIUTATA',
  mod.garminEstraiToken(null, '<html><body>Service Unavailable</body></html>').token === null,
  'usarla produrrebbe un fallimento incomprensibile due passi dopo');
checkTrue('e una stringa troppo corta pure',
  mod.garminEstraiToken(null, 'ok').token === null);

console.log('  — ma se un giorno diventasse JSON, funziona lo stesso —');
check('access_token',
  mod.garminEstraiToken({ access_token: 'abc12345678901234567890' }, null).come,
  'campo JSON "access_token"');
check('accessToken',
  mod.garminEstraiToken({ accessToken: 'abc12345678901234567890' }, null).come,
  'campo JSON "accessToken"');
check('un JSON senza i nomi attesi lo dichiara',
  mod.garminEstraiToken({ qualcosaltro: 1 }, null).come,
  'JSON senza nessuno dei nomi attesi');
checkTrue('e il testo grezzo non viaggia nel report',
  /Object\.defineProperty\(esito, '_testo', \{ value: testo, enumerable: false \}\)/.test(SRC),
  'per lo scambio quel testo E la credenziale');

console.log('\n— il formato del file: la domanda da cui dipende tutto —');
const fit = Buffer.concat([Buffer.alloc(8), Buffer.from('.FIT')]);
checkTrue('FIT riconosciuto dai byte 8-11',
  /^FIT/.test(mod.garminFormatoFile(fit)),
  'il content-type di questi servizi e spesso un generico octet-stream');
checkTrue('TCX riconosciuto',
  /^TCX/.test(mod.garminFormatoFile(Buffer.from('<?xml version="1.0"?><TrainingCenterDatabase>'))));
checkTrue('GPX riconosciuto',
  /^GPX/.test(mod.garminFormatoFile(Buffer.from('<?xml version="1.0"?><gpx version="1.1">'))));
checkTrue('ZIP riconosciuto',
  /^ZIP/.test(mod.garminFormatoFile(Buffer.from([0x50, 0x4b, 3, 4]))));
checkTrue('e l ignoto si dichiara ignoto',
  /sconosciuto/.test(mod.garminFormatoFile(Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]))),
  'inventare un formato qui farebbe progettare il lettore sbagliato');
checkTrue('TCX e GPX dicono che il lettore c e gia',
  /gia leggibile/.test(mod.garminFormatoFile(Buffer.from('<?xml?><gpx>'))) &&
  /lettore nuovo/.test(mod.garminFormatoFile(fit)),
  'e la conclusione operativa, non un dettaglio');

console.log('\n— le date dell intervallo —');
check('oggi',            mod.garminDay(0), new Date().toISOString().slice(0, 10));
check('sette giorni fa', mod.garminDay(7),
  new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10));

console.log('\n— i dati veri non viaggiano nella risposta —');
// _dati serve a chi chiama per estrarre il token o un id, ma deve
// sparire da solo quando la risposta viene serializzata.
checkTrue('_dati e definito come NON enumerabile',
  /Object\.defineProperty\(esito, '_dati', \{ value: dati, enumerable: false \}\)/.test(SRC),
  'un campo normale finirebbe dritto nel JSON di risposta');
const prova = {};
Object.defineProperty(prova, '_dati', { value: { segreto: 1 }, enumerable: false });
checkTrue('e infatti JSON.stringify lo salta',
  !JSON.stringify(prova).includes('segreto'));
checkTrue('e grazie a quello la chiamata non si ripete',
  (ROTTA.match(/garminCall\(GARMIN_TOKEN_PATH/g) || []).length === 1,
  'scambiare la credenziale due volte sarebbe sciocco oltre che lento');

console.log('\n— l endpoint non tocca il database —');
checkTrue('la rotta e estraibile', ROTTA.length > 500, ROTTA.length + ' caratteri');
['supabase', '.insert(', '.update(', '.delete(', '.upsert('].forEach(function (v) {
  checkTrue('nessun "' + v + '" nel gestore', ROTTA.indexOf(v) === -1,
    'e una diagnosi: deve poter essere eseguita senza conseguenze');
});
checkTrue('e lo dichiara nella risposta',
  /Nessun dato e stato scritto nel database/.test(ROTTA));

console.log('\n— protezione e limiti —');
checkTrue('sta dietro requireAuth come le altre rotte',
  /app\.get\('\/api\/garmin\/ping', requireAuth,/.test(SRC),
  'espone dati di salute: senza, sarebbe aperta a chiunque');
checkTrue('senza la chiave risponde 503 spiegando come si configura',
  /GARMIN_API_KEY non configurata/.test(ROTTA) && /comeSiRisolve/.test(ROTTA),
  'una variabile mancante non e un guasto: dirlo risparmia un ora di ricerca');
checkTrue('ricorda che serve il redeploy',
  /redeploy/i.test(ROTTA),
  'e l errore che ci e gia costato tempo con AI_MODEL');
checkTrue('ogni chiamata ha un timeout',
  /GARMIN_TIMEOUT_MS/.test(SRC) && /setTimeout\(\(\) => controller\.abort\(\), (?:o\.attesa \|\| )?GARMIN_TIMEOUT_MS\)/.test(SRC));
checkTrue('e la diagnosi intera ha un tetto',
  /GARMIN_BUDGET_MS/.test(SRC) && /restaTempo\(\)/.test(ROTTA),
  'sotto il limite della funzione su Vercel');
checkTrue('una sonda che fallisce non ferma le altre',
  /catch \(err\) \{[\s\S]{0,200}?return \{ path, ok: false/.test(SRC),
  'altrimenti il primo endpoint inesistente nasconderebbe tutti gli altri');
checkTrue('e il motivo del fallimento si legge',
  /esito\.errore = testo\.slice\(0, 300\)/.test(SRC),
  'il messaggio di Garmin e la cosa piu utile che ci sia');
checkTrue('le sonde indipendenti vanno in parallelo',
  /Promise\.all\(sonde\.map/.test(ROTTA),
  'sommare sette latenze dentro un budget di 25 secondi non avrebbe senso');

console.log('\n— l host e il percorso del token sono quelli documentati —');
checkTrue('host personal.connectapi.garmin.com',
  /const GARMIN_API_BASE   = 'https:\/\/personal\.connectapi\.garmin\.com'/.test(SRC));
checkTrue('percorso dello scambio chiave -> token',
  /personalapitoken-service\/personal-api\/personal-api-key\/token/.test(SRC));
checkTrue('la chiave si manda come "ApiKey", non come Bearer',
  /auth: 'ApiKey ' \+ apiKey/.test(ROTTA),
  'lo scambio usa uno schema diverso dalle chiamate successive');
checkTrue('mentre le chiamate ai dati usano Bearer',
  /'Bearer ' \+ token/.test(SRC));

console.log('\n— la variabile e documentata —');
checkTrue('.env.example parla di GARMIN_API_KEY', /GARMIN_API_KEY/.test(ENV));
checkTrue('e dice che e in sola lettura', /sola lettura/i.test(ENV));

console.log('\n' + (fail === 0
  ? `  Tutti i ${pass} controlli della diagnosi Garmin superati.`
  : `  ${fail} FALLITI su ${pass + fail}.`));
process.exit(fail === 0 ? 0 : 1);

#!/usr/bin/env node
/**
 * test-garmin-traccia.js
 *
 * Verifica la diagnosi che cerca la traccia GPS nella Personal API.
 *
 * COSA SORVEGLIA, IN ORDINE DI IMPORTANZA
 *
 * 1. NESSUNA COORDINATA NEL REPORT. Il punto di partenza di una corsa e'
 *    l'indirizzo di casa, e il report nasce per essere copiato e
 *    incollato altrove. garminShape riporta i numeri per intero di
 *    proposito (e' il solo modo di capire le unita'): la maschera sulla
 *    posizione e' quindi una eccezione a una regola che spinge nella
 *    direzione opposta, ed e' il primo controllo di questo file.
 * 2. IL LETTORE ZIP, SU UN ARCHIVIO VERO. L'indice centrale si cerca
 *    dalla coda e gli offset sono a mano: un errore di quattro byte
 *    produce "indice illeggibile" su archivi validi, cioe' il verdetto
 *    sbagliato sulla strada da prendere. Il fixture viene costruito qui
 *    e, dove c'e' python3, si verifica che sia un archivio VERO: un
 *    lettore provato solo contro i propri byte non prova niente.
 * 3. IL VERDETTO DISTINGUE LE TRE VIE. E' l'unica riga che si legge
 *    davvero, e sceglie fra preventivi che differiscono di un ordine di
 *    grandezza. Un ".fit" letto come "via aperta" farebbe partire il
 *    lavoro sbagliato.
 * 4. UN 200 CON DENTRO UNA PAGINA D'ERRORE NON E' UNA TRACCIA. E' XML a
 *    tutti gli effetti: se bastasse il formato, un rifiuto travestito da
 *    successo verrebbe contato come via aperta.
 * 5. SI SONDA UN'ATTIVITA' CON GPS. L'ultima in assoluto puo' essere una
 *    seduta di pesi, che non ha traccia per natura: sondare quella
 *    direbbe "niente coordinate" per il motivo sbagliato.
 * 6. LA DIAGNOSI NON SCRIVE. Come l'altra: e' una domanda, non una
 *    funzione.
 *
 * Le funzioni pure vengono ESEGUITE, non cercate nel testo.
 *
 * Uso:  node scripts/test-garmin-traccia.js
 */
'use strict';
const fs   = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const p   = (...a) => path.join(__dirname, '..', ...a);
const SRC = fs.readFileSync(p('index.js'), 'utf8');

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

const iRotta = SRC.indexOf("app.get('/api/garmin/ping-traccia'");
const ROTTA  = senzaCommenti(SRC.slice(iRotta, SRC.indexOf('\n});', iRotta) + 4));

// Le funzioni pure del server, eseguite.
const KSEG = /const GARMIN_CAMPI_SEGRETI = [^\n]+/.exec(SRC);
const KPOS = /const GARMIN_CAMPI_POSIZIONE = [^\n]+/.exec(SRC);
const srv = new Function(
  (KSEG ? KSEG[0] : '') + '\n' + (KPOS ? KPOS[0] : '') + '\n' +
  bodyOf(SRC, 'garminShape') + '\n' +
  bodyOf(SRC, 'garminFormatoFile') + '\n' +
  bodyOf(SRC, 'garminZipVoci') + '\n' +
  bodyOf(SRC, 'garminIspezionaFile') + '\n' +
  bodyOf(SRC, 'garminTracciaDaDettaglio') + '\n' +
  'return { garminShape, garminFormatoFile, garminZipVoci, ' +
  'garminIspezionaFile, garminTracciaDaDettaglio };')();

// ─── Un archivio ZIP VERO, costruito qui ──────────────────────────────
// Senza compressione (metodo 0): al lettore non serve scompattare, gli
// serve l'indice. Il CRC e' calcolato per davvero, altrimenti il
// fixture non sarebbe un archivio ma solo byte che assomigliano a uno.
function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = (crc ^ buf[i]) & 0xff;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function zipDi(file) {
  const locali = [], centrali = [];
  let off = 0;
  file.forEach(f => {
    const nome = Buffer.from(f.nome, 'utf8');
    const dati = Buffer.from(f.dati);
    const l = Buffer.alloc(30);
    l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(20, 4); l.writeUInt16LE(0, 6);
    l.writeUInt16LE(0, 8); l.writeUInt16LE(0, 10); l.writeUInt16LE(0, 12);
    l.writeUInt32LE(crc32(dati), 14);
    l.writeUInt32LE(dati.length, 18); l.writeUInt32LE(dati.length, 22);
    l.writeUInt16LE(nome.length, 26); l.writeUInt16LE(0, 28);
    locali.push(l, nome, dati);

    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6);
    c.writeUInt32LE(crc32(dati), 16);
    c.writeUInt32LE(dati.length, 20); c.writeUInt32LE(dati.length, 24);
    c.writeUInt16LE(nome.length, 28); c.writeUInt16LE(0, 30); c.writeUInt16LE(0, 32);
    c.writeUInt32LE(off, 42);
    centrali.push(c, nome);
    off += 30 + nome.length + dati.length;
  });
  const corpo = Buffer.concat(locali);
  const indice = Buffer.concat(centrali);
  const fine = Buffer.alloc(22);
  fine.writeUInt32LE(0x06054b50, 0);
  fine.writeUInt16LE(file.length, 8); fine.writeUInt16LE(file.length, 10);
  fine.writeUInt32LE(indice.length, 12); fine.writeUInt32LE(corpo.length, 16);
  return Buffer.concat([corpo, indice, fine]);
}

const ZIP_FIT = zipDi([{ nome: '25313336268.fit', dati: Buffer.alloc(120, 7) }]);
const ZIP_TCX = zipDi([{ nome: 'attivita.tcx', dati: '<?xml version="1.0"?><x/>' }]);

console.log('\n— il fixture e un archivio vero, non byte che gli assomigliano —');
let pyDice = null;
try {
  const f = path.join(require('os').tmpdir(), 'didio-zip-' + process.pid + '.zip');
  fs.writeFileSync(f, ZIP_FIT);
  pyDice = execFileSync('python3',
    ['-I', '-c', 'import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);' +
                 'print(z.testzip() is None and z.namelist()[0])', f],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  fs.unlinkSync(f);
} catch (e) { /* python3 assente: si dichiara, non si finge */ }
if (pyDice === null) {
  console.log('  --   python3 non disponibile: la controprova e saltata');
} else {
  check('python3 apre l archivio e ne legge il nome', pyDice, '25313336268.fit');
}

console.log('\n— nessuna coordinata nel report, mai —');
const PUNTO = { lat: 45.46427, lon: 9.18951, altitude: 122.4, time: 1765000000000 };
const forma = srv.garminShape(PUNTO);
check('la latitudine e nascosta',  forma.lat, 'number [coordinata, nascosta]');
check('e anche la longitudine',    forma.lon, 'number [coordinata, nascosta]');
checkTrue('il numero non compare da nessuna parte',
  JSON.stringify(forma).indexOf('45.46') === -1 &&
  JSON.stringify(forma).indexOf('9.189') === -1,
  'il report si copia e si incolla: sarebbe un indirizzo');
check('ma l altitudine si vede, non e un luogo', forma.altitude, 'number 122.4');
check('e nemmeno gli altri numeri cambiano', forma.time, 'number 1765000000000');

// IL CASO CHE E' SFUGGITO DAVVERO, il 10 dicembre. La prima regola
// elencava /^(lat|lon|lng)$|latitude|longitude/ e questi quattro nomi non
// le somigliavano: il rettangolo che contiene l'attivita' e' finito in un
// report, ed e' il quartiere. I valori qui sotto sono quelli veri.
const RETTANGOLO = {
  minLat: 39.896172573789954, maxLat: 39.9006480909884,
  minLon: 8.581701926887035, maxLon: 8.591784434393048
};
const rett = srv.garminShape(RETTANGOLO);
check('minLat e nascosta', rett.minLat, 'number [coordinata, nascosta]');
check('maxLat e nascosta', rett.maxLat, 'number [coordinata, nascosta]');
check('minLon e nascosta', rett.minLon, 'number [coordinata, nascosta]');
check('maxLon e nascosta', rett.maxLon, 'number [coordinata, nascosta]');
checkTrue('il rettangolo non compare: era il quartiere',
  !/39\.|8\.58|8\.59/.test(JSON.stringify(rett)),
  'quattro numeri bastano a dire dove abiti');
check('e la forma abbreviata in mezzo a un nome composto',
      srv.garminShape({ cornerLng: 9.1 }).cornerLng, 'number [coordinata, nascosta]');

const LISTA = { startLatitude: 45.1, startLongitude: 9.1, distance: 10234.5 };
check('startLatitude e nascosta anche col nome composto',
  srv.garminShape(LISTA).startLatitude, 'number [coordinata, nascosta]');
check('la distanza resta leggibile: serve a capire le unita',
  srv.garminShape(LISTA).distance, 'number 10234.5');
check('e il null resta VISIBILE: dice che il GPS non c era',
  srv.garminShape({ startLatitude: null }).startLatitude, 'null');
checkTrue('e nemmeno l inizio di un token esce, su quella rotta',
  /personal-api-key\/token.*===\s*-1|non riportato: questa rotta risponde con la credenziale/s
    .test(senzaCommenti(SRC)),
  'lo scambio risponde col token nudo: i primi caratteri sono i suoi');
checkTrue('ma sulle altre rotte l inizio si vede ancora, serve a capire',
  /esito\.inizio = testo\.slice\(0, 120\)/.test(senzaCommenti(SRC)),
  'una pagina d errore non JSON va letta');
checkTrue('il token resta nascosto come prima',
  /nascosto/.test(srv.garminShape({ access_token: 'x'.repeat(1182) }).access_token),
  'la maschera nuova non ha scalzato quella vecchia');

console.log('\n— il lettore dell indice ZIP —');
const vociFit = srv.garminZipVoci(ZIP_FIT);
checkTrue('l indice si legge', Array.isArray(vociFit), JSON.stringify(vociFit));
check('una voce sola',        Array.isArray(vociFit) ? vociFit.length : null, 1);
check('col nome giusto',      Array.isArray(vociFit) ? vociFit[0].nome : null,
      '25313336268.fit');
check('e la dimensione vera', Array.isArray(vociFit) ? vociFit[0].byteScompattati : null, 120);
const vociDue = srv.garminZipVoci(zipDi([
  { nome: 'a.tcx', dati: 'uno' }, { nome: 'b.gpx', dati: 'due' }]));
check('due voci si leggono entrambe',
      Array.isArray(vociDue) ? vociDue.map(v => v.nome) : null, ['a.tcx', 'b.gpx']);
check('un archivio con un commento finale si legge comunque',
      (function () {
        const z = ZIP_FIT, commento = Buffer.from('x'.repeat(300));
        const con = Buffer.concat([z, commento]);
        con.writeUInt16LE(300, con.length - 300 - 2);
        const v = srv.garminZipVoci(con);
        return Array.isArray(v) ? v[0].nome : v;
      })(), '25313336268.fit');
checkTrue('byte che non sono un archivio non fanno cadere niente',
  typeof srv.garminZipVoci(Buffer.alloc(500, 0x41)) === 'string',
  srv.garminZipVoci(Buffer.alloc(500, 0x41)));
checkTrue('e nemmeno un buffer di tre byte',
  typeof srv.garminZipVoci(Buffer.from('PK\x03')) === 'string');

console.log('\n— cosa c e dentro un file scaricato —');
const FIT = Buffer.concat([Buffer.alloc(8), Buffer.from('.FIT'), Buffer.alloc(100)]);
checkTrue('un FIT si riconosce dai byte, non dal content-type',
  /^FIT/.test(srv.garminIspezionaFile(FIT).formato));
const isoZip = srv.garminIspezionaFile(ZIP_FIT);
checkTrue('di uno ZIP si dice COSA contiene, non solo che e uno ZIP',
  Array.isArray(isoZip.dentroLArchivio) &&
  isoZip.dentroLArchivio[0].nome === '25313336268.fit',
  'era il passo che mancava alla diagnosi del 7 dicembre');

const TCX_VERO =
  '<?xml version="1.0"?><TrainingCenterDatabase><Activities><Activity><Lap><Track>' +
  '<Trackpoint><Time>2026-12-06T17:52:48Z</Time><Position>' +
  '<LatitudeDegrees>45.46427</LatitudeDegrees><LongitudeDegrees>9.18951</LongitudeDegrees>' +
  '</Position><HeartRateBpm><Value>132</Value></HeartRateBpm></Trackpoint>' +
  '<Trackpoint><Position><LatitudeDegrees>45.4643</LatitudeDegrees>' +
  '<LongitudeDegrees>9.1895</LongitudeDegrees></Position></Trackpoint>' +
  '</Track></Lap></Activity></Activities></TrainingCenterDatabase>';
const isoTcx = srv.garminIspezionaFile(Buffer.from(TCX_VERO));
checkTrue('un TCX si riconosce',        /^TCX/.test(isoTcx.formato), isoTcx.formato);
check('e i suoi punti si contano',      isoTcx.puntiTcx, 2);
check('le coordinate ci sono',          isoTcx.haCoordinate, true);
checkTrue('ma non vengono riportate',
  JSON.stringify(isoTcx).indexOf('45.46') === -1,
  'si dice SE ci sono, non quali');

const GPX_VERO =
  '<?xml version="1.0"?><gpx><trk><trkseg>' +
  '<trkpt lat="45.46427" lon="9.18951"><time>2026-12-06T17:52:48Z</time></trkpt>' +
  '<trkpt lat="45.4643" lon="9.1895"/></trkseg></trk></gpx>';
const isoGpx = srv.garminIspezionaFile(Buffer.from(GPX_VERO));
checkTrue('un GPX si riconosce',   /^GPX/.test(isoGpx.formato), isoGpx.formato);
check('e i suoi punti si contano', isoGpx.puntiGpx, 2);
check('le coordinate ci sono',     isoGpx.haCoordinate, true);

// IL CASO CHE INGANNA: 200, XML valido, zero punti.
const RIFIUTO = '<?xml version="1.0"?><error><code>403</code>' +
                '<message>Not entitled</message></error>';
const isoRif = srv.garminIspezionaFile(Buffer.from(RIFIUTO));
check('un rifiuto travestito da XML ha zero punti TCX', isoRif.puntiTcx, 0);
check('e zero punti GPX',                               isoRif.puntiGpx, 0);
check('e nessuna coordinata',                           isoRif.haCoordinate, false);
checkTrue('percio non puo passare per una traccia',
  !(isoRif.haCoordinate && (isoRif.puntiTcx + isoRif.puntiGpx) > 0),
  'il formato da solo direbbe "XML", e basterebbe a sbagliare preventivo');

console.log('\n— dove sta la traccia nel dettaglio JSON —');
const CON_DTO = { geoPolylineDTO: { polyline: [
  { lat: 45.46427, lon: 9.18951, altitude: 122, time: 1765000000000, distance: 0 },
  { lat: 45.4643,  lon: 9.1895,  altitude: 122, time: 1765000001000, distance: 3.1 }
] } };
const t1 = srv.garminTracciaDaDettaglio(CON_DTO);
check('si trova sotto geoPolylineDTO.polyline', t1.dove, 'geoPolylineDTO.polyline');
check('coi punti contati',                      t1.punti, 2);
check('e le coordinate dichiarate leggibili',   t1.coordinateLeggibili, true);
check('dei campi si riportano i NOMI',          t1.campiDiUnPunto,
      ['lat', 'lon', 'altitude', 'time', 'distance']);
checkTrue('e nessun valore di posizione',
  JSON.stringify(t1).indexOf('45.46') === -1 && JSON.stringify(t1).indexOf('9.189') === -1);

check('la forma senza DTO si trova ugualmente',
      srv.garminTracciaDaDettaglio({ polyline: [{ latitude: 45.1, longitude: 9.1 }] }).dove,
      'polyline');
check('e quella intermedia pure',
      srv.garminTracciaDaDettaglio({ geoPolyline: { polyline: [{ lat: 1, lon: 2 }] } }).dove,
      'geoPolyline.polyline');
checkTrue('una polilinea vuota non conta come trovata',
  srv.garminTracciaDaDettaglio({ geoPolylineDTO: { polyline: [] } }).dove === null,
  'un array vuoto e un "no", non un "si" da zero punti');
checkTrue('e nemmeno una di punti senza coordinate',
  srv.garminTracciaDaDettaglio({ polyline: [{ time: 1, distance: 2 }] })
     .coordinateLeggibili !== true);

const A_COLONNE = {
  metricDescriptors: [
    { key: 'directTimestamp' }, { key: 'directLatitude' },
    { key: 'directLongitude' }, { key: 'directHeartRate' }
  ],
  activityDetailMetrics: new Array(1430).fill({ metrics: [] })
};
const t2 = srv.garminTracciaDaDettaglio(A_COLONNE);
check('la seconda forma possibile si riconosce', t2.dove,
      'metricDescriptors + activityDetailMetrics');
check('con le colonne giuste', t2.colonne, ['directLatitude', 'directLongitude']);
check('e i campioni contati',  t2.campioni, 1430);
check('senza colonne di posizione si elenca cosa C E, per capire',
      srv.garminTracciaDaDettaglio({ metricDescriptors: [{ key: 'directHeartRate' }] }),
      { dove: null, chiaviDisponibili: ['directHeartRate'] });
check('e una risposta vuota non inventa niente',
      srv.garminTracciaDaDettaglio(null), { dove: null });

console.log('\n— la rotta: cosa fa, e cosa non fa —');
checkTrue('e dietro requireAuth',
  /app\.get\('\/api\/garmin\/ping-traccia',\s*requireAuth/.test(SRC),
  'sono dati di salute, e la chiave e del server');
checkTrue('NON scrive nel database',
  !/workout_plans|daily_metrics|completed_workouts|SUPABASE_URL/.test(ROTTA),
  'e una domanda, non una funzione');
checkTrue('dichiara nel report che le coordinate non ci sono',
  /nota:[^\n]*coordinata/i.test(ROTTA),
  'chi legge deve sapere perche non le vede');
checkTrue('ha un tetto di tempo, come l altra diagnosi',
  /GARMIN_BUDGET_MS/.test(ROTTA) && /restaTempo/.test(ROTTA));
checkTrue('sceglie un attivita CON posizione',
  /hasPolyline|startLatitude/.test(ROTTA),
  'l ultima in assoluto puo essere una seduta di pesi');
checkTrue('e lo dice se non ne trova nessuna, invece di sondare a vuoto',
  /Nessuna delle ultime/.test(ROTTA) && /activityId=/.test(ROTTA));
checkTrue('accetta un activityId scelto a mano, ripulito',
  /replace\(\/\\D\/g, ''\)/.test(ROTTA),
  'un id arriva dalla querystring e finisce in un URL');
checkTrue('prova TUTTE E TRE le vie, non la prima che viene in mente',
  /activity\/' \+ id \+ '\/details/.test(ROTTA) &&
  /export\/tcx/.test(ROTTA) && /export\/gpx/.test(ROTTA) &&
  /files\/activity/.test(ROTTA),
  'il preventivo dipende da quale e aperta');
checkTrue('e in parallelo, dentro il budget',
  /Promise\.all/.test(ROTTA));

console.log('\n— il verdetto, che e la riga che si legge davvero —');
// Il verdetto comincia dove si rileggono gli esiti, non alla prima
// assegnazione: il filtro sulle coordinate sta nelle righe prima, ed e'
// la parte che conta.
const VERD = ROTTA.slice(ROTTA.indexOf('const tr'));
checkTrue('la sezione del verdetto si individua', VERD.indexOf('verdetto') !== -1);
checkTrue('distingue la via 1 (JSON)',   /VIA 1 APERTA/.test(VERD));
checkTrue('la via 2 (TCX o GPX)',        /VIA 2 APERTA/.test(VERD));
checkTrue('la via 3 lieve (.tcx dentro l archivio)',
  /VIA 3, ma lieve/.test(VERD) && /tcx\|gpx/.test(VERD));
checkTrue('e la via 3 piena (.fit: lettore nuovo)',
  /SOLO VIA 3/.test(VERD) && /\\\.fit/.test(VERD) && /lettore nuovo/.test(VERD));
checkTrue('non chiama "aperta" una via senza coordinate',
  /haCoordinate/.test(VERD) && /puntiTcx/.test(VERD),
  'un 200 con dentro un rifiuto e XML valido');
checkTrue('e se tutto fallisce lo dice, invece di tacere',
  /NESSUNA VIA CHIARA/.test(VERD) && /403/.test(VERD));
checkTrue('la via 1 si considera aperta solo se le coordinate si leggono',
  /coordinateLeggibili/.test(VERD),
  'trovare il campo non basta: dentro potrebbero esserci due null');

console.log('\n— l ispezione e usata, non solo definita —');
checkTrue('garminCall ispeziona i file binari',
  /Object\.assign\(esito, garminIspezionaFile\(buf\)\)/.test(senzaCommenti(SRC)),
  'definirla senza chiamarla lascerebbe la diagnosi dov era');
checkTrue('e dei byte continua a non restituire niente',
  !/esito\.contenuto\s*=\s*buf|esito\.byte64|toString\('base64'\)/.test(senzaCommenti(SRC)));

console.log('\n' + (fail === 0
  ? 'TUTTI I ' + pass + ' CONTROLLI SUPERATI'
  : fail + ' FALLITI su ' + (pass + fail)));
process.exit(fail === 0 ? 0 : 1);

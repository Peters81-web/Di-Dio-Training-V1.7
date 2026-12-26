#!/usr/bin/env node
/**
 * test-garmin-file.js — mappa e battito dal file originale di Garmin
 *
 * 1. IL LETTORE .FIT, su scripts/dati/corsa-prova.fit: un file scritto
 *    dall'encoder ufficiale @garmin/fitsdk, 300 secondi di corsa in mezzo
 *    all'oceano, con i difetti di una registrazione vera: GPS assente
 *    all'inizio e ogni 97 secondi, battito perso ogni 50, un campo di
 *    un'app Connect IQ da un certo punto in poi. I valori attesi si
 *    ricalcolano dalla stessa formula, non si copiano dall'uscita.
 *    (Il lettore e' stato confrontato con l'SDK anche su 22 file di prova
 *    pubblici, in gran parte registrazioni di orologi veri, che per
 *    licenza e peso non stanno qui.)
 * 2. IL SERVER VERO, con Garmin e Supabase finti: cosa scrive quando il
 *    dettaglio non risponde, e che il recupero riempia solo i buchi.
 *
 * Uso:  node scripts/test-garmin-file.js
 */
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const G = require('../garmin-file.js');

let pass = 0, fail = 0;
function check(nome, avuto, atteso) {
  const a = JSON.stringify(avuto), e = JSON.stringify(atteso);
  if (a === e) { pass++; console.log('  ok   ' + nome); }
  else { fail++; console.error('  FAIL ' + nome + '\n       atteso ' + e + '\n       avuto  ' + a); }
}
const errore = f => { try { f(); return null; } catch (e) { return e.message; } };
const FIT = fs.readFileSync(path.join(__dirname, 'dati', 'corsa-prova.fit'));

/** Uno ZIP con una voce, come lo manda Garmin. */
function zip(nome, dati, metodo) {
  const c = metodo === 0 ? dati : zlib.deflateRawSync(dati), n = Buffer.from(nome);
  const loc = Buffer.alloc(30), cen = Buffer.alloc(46), eo = Buffer.alloc(22);
  loc.writeUInt32LE(0x04034b50, 0); loc.writeUInt16LE(8, 6);        // bit 3: dimensioni assenti qui
  loc.writeUInt16LE(metodo === 0 ? 0 : 8, 8); loc.writeUInt16LE(n.length, 26);
  cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(metodo === 0 ? 0 : 8, 10);
  cen.writeUInt32LE(c.length, 20); cen.writeUInt32LE(dati.length, 24); cen.writeUInt16LE(n.length, 28);
  eo.writeUInt32LE(0x06054b50, 0); eo.writeUInt16LE(1, 8); eo.writeUInt16LE(1, 10);
  eo.writeUInt32LE(46 + n.length, 12); eo.writeUInt32LE(30 + n.length + c.length, 16);
  return Buffer.concat([loc, n, c, cen, n, eo]);
}

console.log('\n— il lettore .fit —');
const t0 = Date.parse('2026-12-16T15:06:00Z') / 1000;
const attesi = Array.from({ length: 300 }, (_, i) => {
  const gps = i >= 5 && i % 97;
  return [t0 + i, i % 50 === 7 ? null : 100 + (i % 60), gps ? +(10 + i * 1e-5).toFixed(5) : null, gps ? +(-20 - i * 2e-5).toFixed(5) : null];
});
const letti = G.leggiFit(FIT).map(x => [x.t, x.bpm, x.lat === null ? null : +x.lat.toFixed(5), x.lon === null ? null : +x.lon.toFixed(5)]);
check('300 campioni', letti.length, 300);
check('ora, battito e posizione di ognuno, buchi compresi', letti.findIndex((x, i) => JSON.stringify(x) !== JSON.stringify(attesi[i])), -1);

// Orari compressi, big endian: scritti a mano, l'encoder non li produce.
const mano = (() => {
  const def = Buffer.from([0x40, 0, 1, 0, 20, 2, 253, 4, 0x86, 3, 1, 2]);
  const def1 = Buffer.from([0x41, 0, 1, 0, 20, 1, 3, 1, 2]);
  const pieno = Buffer.from([0x00, 0, 0, 0, 0, 120]); pieno.writeUInt32BE(1000000030, 1);   // ...30 & 31 = 30
  const corpo = Buffer.concat([def, def1, pieno, Buffer.from([0x80 | 0x20 | 31, 121]), Buffer.from([0x80 | 0x20 | 2, 122]),
    // Il battito perso: gli orologi scrivono 255, non lo omettono.
    Buffer.from([0x80 | 0x20 | 3, 255])]);
  const testa = Buffer.alloc(12); testa[0] = 12; testa.writeUInt32LE(corpo.length, 4); testa.write('.FIT', 8);
  return Buffer.concat([testa, corpo, Buffer.alloc(2)]);
})();
const base = 1000000030 + 631065600, giro = 1000000030 & 31;
check('orari compressi, anche oltre il giro di 32 secondi', G.leggiFit(mano).slice(0, 3).map(x => [x.t - base, x.bpm]),
  [[0, 120], [(31 - giro + 32) & 31, 121], [((31 - giro + 32) & 31) + ((2 - 31 + 32) & 31), 122]]);
check('255 vuol dire battito perso', G.leggiFit(mano)[3].bpm, null);
check('due file in fila', G.leggiFit(Buffer.concat([FIT, FIT])).length, 600);

console.log('\n— lo ZIP, e i file rotti —');
check('compresso o no, lo stesso file', [G.estraiFit(zip('1_ACTIVITY.fit', FIT)).equals(FIT), G.estraiFit(zip('a.fit', FIT, 0)).equals(FIT), G.estraiFit(FIT) === FIT], [true, true, true]);
check('un file a meta si dichiara', errore(() => G.leggiFit(FIT.subarray(0, 3000))), 'FIT troncato');
check('una pagina di errore non e un file', errore(() => G.estraiFit(Buffer.from('<html>errore di Garmin</html>'))), 'il file non e uno ZIP ne un FIT');
check('uno ZIP senza .fit', errore(() => G.estraiFit(zip('leggimi.txt', Buffer.from('ciao')))), 'nello ZIP non c e un file .fit');
const rotto = Buffer.from(FIT); rotto[14] = 0x0f;
check('un messaggio senza definizione', errore(() => G.leggiFit(rotto)), 'FIT illeggibile: messaggio senza definizione');

// ── Il server ───────────────────────────────────────────────────────
const PORTA = 21000 + (process.pid % 20000);
process.env.PORT = String(PORTA);
process.env.NODE_ENV = 'production';
process.env.GARMIN_API_KEY = 'chiave-finta';
const vero = global.fetch;
let mondo;
const risposta = (stato, corpo, tipo) => new Response(corpo instanceof Buffer ? corpo : typeof corpo === 'string' ? corpo : JSON.stringify(corpo),
  { status: stato, headers: { 'content-type': tipo || 'application/json' } });
global.fetch = async (url, o) => {
  const u = String(url), m = (o && o.method) || 'GET';
  if (u.startsWith('http://127.0.0.1')) return vero(url, o);
  mondo.chiamate.push(m + ' ' + u.replace(/^https:\/\/[^/]+/, '').split('?')[0]);
  if (u.includes('/auth/v1/user')) return risposta(200, { id: 'u1' });
  if (u.includes('/personal-api-key/token')) return risposta(200, 'x'.repeat(60), 'text/plain');
  if (u.includes('/activitylist-service/')) return risposta(200, mondo.elenco || []);
  if (u.includes('/details')) return mondo.dettaglio();
  if (u.includes('/download-service/')) return mondo.file();
  if (u.includes('/rest/v1/')) {
    if (m === 'GET') return risposta(200, /garmin_activity_id=eq/.test(u) ? [] : mondo.schede || []);
    mondo.scritture.push([m, u.split('/rest/v1/')[1].split('?')[0], JSON.parse(o.body || 'null')]);
    return risposta(m === 'POST' ? 201 : 200, mondo.nessunaRiga ? [] : [{ id: ID(1) }]);
  }
  throw new Error('chiamata non prevista: ' + u);
};
const ID = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const scena = o => { mondo = Object.assign({ chiamate: [], scritture: [], dettaglio: () => risposta(404, { error: 'no' }),
  file: () => risposta(200, zip('9_ACTIVITY.fit', FIT), 'application/zip') }, o); };
const chiedi = async (via, corpo) => {
  const r = await vero('http://127.0.0.1:' + PORTA + via, { method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer t' }, body: JSON.stringify(corpo) });
  return { stato: r.status, dati: await r.json() };
};
const scaricato = () => mondo.chiamate.filter(c => c.includes('/download-service/')).length;
const CORSA = { activityId: 9, activityName: 'Corsa', startTimeGMT: '2026-12-16 15:06:00', startTimeLocal: '2026-12-16 16:06:00',
  activityType: { typeKey: 'running' }, duration: 300, distance: 750, averageHR: 128, maxHR: 159 };
const DETT = { metricDescriptors: [{ metricsIndex: 0, key: 'directTimestamp' }, { metricsIndex: 1, key: 'directHeartRate' }],
  activityDetailMetrics: [[0, 110], [150000, 120], [299000, 130]].map(m => ({ metrics: m })),
  geoPolylineDTO: { polyline: [{ lat: 10, lon: -20 }, { lat: 10.1, lon: -20.1 }] } };

(async function () {
  try { require.resolve('express'); }
  catch (e) { console.log('\n  --   Dipendenze non installate (npm ci): la prova sul server si salta.'); return; }
  require('../index.js');
  await new Promise(r => setTimeout(r, 200));

  console.log('\n— completare, quando il dettaglio non risponde —');
  scena({ elenco: [CORSA] });
  let r = await chiedi('/api/garmin/complete', { planId: ID(1), activityId: 9 });
  let w = mondo.scritture.find(x => x[0] === 'PATCH')[2];
  check('mappa e battito arrivano dal file', [r.stato, r.dati.serieFcPunti, r.dati.tracciaPunti, r.dati.nota], [200, 294, 292, null]);
  check('il battito parte da zero e arriva in fondo', [w.hr_series[0], w.hr_series[293]], [[0, 100], [299, 159]]);
  check('la mappa ha le coordinate giuste', w.gps_track[0], [10.00005, -20.0001]);

  scena({ elenco: [CORSA], dettaglio: () => risposta(200, DETT) });
  r = await chiedi('/api/garmin/complete', { planId: ID(1), activityId: 9 });
  check('se il dettaglio torna, il file non si scarica', [r.dati.serieFcPunti, scaricato()], [3, 0]);

  scena({ elenco: [CORSA], dettaglio: () => risposta(200, { geoPolylineDTO: null }), file: () => risposta(403, { error: 'no' }) });
  r = await chiedi('/api/garmin/complete', { planId: ID(1), activityId: 9 });
  w = mondo.scritture.find(x => x[0] === 'PATCH')[2];
  check('senza ne l uno ne l altro si completa lo stesso', [r.stato, w.completed, 'hr_series' in w], [200, true, false]);
  check('e si dice perche', /dettaglio: risposta senza battito; file: 403/.test(r.dati.nota), true);

  scena({ elenco: [Object.assign({}, CORSA, { averageHR: null, maxHR: null, distance: 0 })] });
  r = await chiedi('/api/garmin/complete', { planId: ID(1), activityId: 9 });
  check('senza battito ne distanza non si scarica niente', [r.stato, scaricato(), r.dati.nota], [200, 0, null]);

  scena({ elenco: [CORSA], file: () => risposta(200, zip('a.fit', FIT.subarray(0, 900)), 'application/zip') });
  r = await chiedi('/api/garmin/complete', { planId: ID(1), activityId: 9 });
  check('un file rotto non scrive niente di inventato', [r.stato, r.dati.serieFcPunti, /FIT troncato/.test(r.dati.nota)], [200, 0, true]);

  console.log('\n— recuperare le sedute gia salvate —');
  const s = (n, o) => Object.assign({ id: ID(n), name: 'S' + n, garmin_activity_id: n, total_duration: 5, fc: null, gps: null,
    completed_workouts: [{ distance: 0.75, actual_duration: 5, heart_rate_avg: 128 }] }, o);
  scena({ schede: [s(1), s(2, { gps: [1, 2] }), s(3, { fc: [0, 90], gps: [1, 2] })] });
  r = await chiedi('/api/garmin/recupera', { planIds: [ID(1), ID(2), ID(3)] });
  check('si scrive solo cio che manca', mondo.scritture.map(x => Object.keys(x[2])), [['hr_series', 'gps_track'], ['hr_series']]);
  check('e quella completa non si tocca', r.dati.fatte.map(x => x.id), [ID(1), ID(2)]);

  // Le camminate del 2 aprile e del 17 giugno 2026: con pause, e col battito solo all'inizio.
  const lunga = min => ({ completed_workouts: [{ distance: 0.75, actual_duration: min, heart_rate_avg: 90 }] });
  scena({ schede: [s(1, lunga(2))] });
  r = await chiedi('/api/garmin/recupera', { planIds: [ID(1)] });
  check('una camminata con le pause tiene il suo battito', [r.dati.fatte.map(x => x.battito), mondo.scritture[0][2].hr_series.length > 200], [[true], true]);
  scena({ schede: [s(1, Object.assign({ gps: [1, 2] }, lunga(71)))] });
  r = await chiedi('/api/garmin/recupera', { planIds: [ID(1)] });
  check('se il battito nel file quasi non c e, si ricorda e non si richiede piu', [r.dati.fatte.map(x => x.battito), r.dati.fallite, mondo.scritture.map(x => x[2])], [[false], [], [{ hr_series: [] }]]);
  scena({ schede: [s(1), s(2)], file: () => risposta(429, { error: 'troppe' }) });
  r = await chiedi('/api/garmin/recupera', { planIds: [ID(1), ID(2)] });
  check('troppe richieste: ci si ferma, e restano tutte da fare', [r.dati.rallenta, scaricato(), r.dati.fallite, r.dati.restano], [true, 1, [], [ID(1), ID(2)]]);
  check('e non si scrive niente', mondo.scritture, []);
  scena({ schede: [s(1), s(2)], file: () => risposta(401, { error: 'no' }) });
  r = await chiedi('/api/garmin/recupera', { planIds: [ID(1), ID(2)] });
  check('chiave rifiutata: ci si ferma alla prima e si dice', [r.dati.fermato, scaricato(), r.dati.fallite[0].motivo], [true, 1, 'dettaglio: 404; file: 401']);
  scena({ schede: [] });
  r = await chiedi('/api/garmin/recupera', { planIds: [ID(7)] });
  check('una scheda che non c e si dichiara', [r.dati.fatte, r.dati.fallite[0].motivo], [[], 'scheda non trovata']);
  scena({ schede: [s(1)], nessunaRiga: true });
  r = await chiedi('/api/garmin/recupera', { planIds: [ID(1)] });
  check('un salvataggio a vuoto non e un successo', [r.dati.fatte, r.dati.fallite[0].motivo], [[], 'non salvata: nessuna riga modificata']);
  check('un id malformato non arriva al database', [(await chiedi('/api/garmin/recupera', { planIds: ['1);drop'] })).stato, (await chiedi('/api/garmin/recupera', {})).stato], [400, 400]);
})().catch(e => { fail++; console.error('  FAIL la prova si e interrotta\n       ' + e.stack); })
  .then(() => {
    console.log('\n' + (fail === 0 ? `  Tutti i ${pass} controlli del file di Garmin superati.` : `  ${fail} FALLITI su ${pass + fail}.`));
    process.exit(fail === 0 ? 0 : 1);
  });

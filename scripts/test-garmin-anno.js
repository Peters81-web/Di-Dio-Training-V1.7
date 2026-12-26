#!/usr/bin/env node
/**
 * test-garmin-anno.js — le sedute dell'anno che stanno solo su Garmin
 *
 * Il confronto (confronto.js) sulle ore vere dell'archivio, la pagina con un
 * database che ricorda le scritture, il server vero con un Garmin finto, e
 * lo storico del sonno quando Garmin rallenta.
 *
 * Uso:  node scripts/test-garmin-anno.js
 */
'use strict';
process.env.TZ = 'Europe/Rome';
const path = require('path'), fs = require('fs'), os = require('os'), http = require('http'), { spawn } = require('child_process');
globalThis.PlanDays = require('../public/js/plan-days.js');
const Finto = require('./finto-supabase.js'), C = require('../public/js/confronto.js');

let pass = 0, fail = 0;
function check(nome, avuto, atteso) {
  const a = JSON.stringify(avuto), e = JSON.stringify(atteso);
  if (a === e) { pass++; console.log('  ok   ' + nome); }
  else { fail++; console.error('  FAIL ' + nome + '\n       atteso ' + e + '\n       avuto  ' + a); }
}

let id = 100;
const att = (quando, min, km, altro) => Object.assign({ activityId: ++id, nome: 'Oristano Corsa', tipo: 'running', tipoApp: 'running', quando,
  giorno: new Date(quando).toLocaleDateString('sv-SE'), durataMin: min, distanzaKm: km, calorie: 300, fcMedia: 140, fcMax: 160, temperatura: 20,
  zoneSecondi: [null, 1, 2, 3, 4, 5], carico: 70, riassunto: 'Importata da Garmin: ' + min + ' min' }, altro);
const sed = (quando, min, km, altro) => ({ id: 's' + (++id), user_id: 'u1', completed_at: quando, actual_duration: min, distance: km,
  workout_plans: Object.assign({ name: 'Corsa', activity_type: 'running', garmin_activity_id: null }, altro) });
const esito = c => [c.gia, c.nuove.length, c.dubbie.map(d => d.perche), c.doppie.length];

console.log('\n— il confronto —');
const A = att('2026-09-20T05:19:41.000Z', 58, 8.5);
check('presa da un file, con l ora al minuto', esito(C.confronta([A], [sed('2026-09-20T05:19:00+00:00', 58, '8.50')])), [1, 0, [], 0]);
check('presa da Garmin: vale l id, anche se l ora e cambiata', esito(C.confronta([A], [sed('2026-09-21T10:00:00Z', 5, null, { garmin_activity_id: A.activityId })])), [1, 0, [], 0]);
check('l id di un altra non basta a farla credere sua', esito(C.confronta([A], [sed('2026-09-20T05:19:41Z', 58, 8.5, { garmin_activity_id: 7 })])), [0, 1, [], 0]);
check('completata a mano la sera, con le stesse misure', esito(C.confronta([A], [sed('2026-09-20T19:30:00Z', 57, 8.4)])), [1, 0, [], 0]);
check('stesso giorno e tipo ma misure diverse: decide chi legge', esito(C.confronta([A], [sed('2026-09-20T19:30:00Z', 30, 4)])), [0, 0, ['quel giorno c’è già «Corsa»'], 0]);
check('stessa durata ma un altra distanza: non e la stessa', esito(C.confronta([A], [sed('2026-09-20T19:30:00Z', 58, 6)])), [0, 0, ['quel giorno c’è già «Corsa»'], 0]);
check('stesso giorno ma palestra: e un altra cosa', esito(C.confronta([A], [sed('2026-09-20T19:30:00Z', 30, null, { activity_type: 'gym' })])), [0, 1, [], 0]);
check('due corse nello stesso giorno, una sola gia qui', C.confronta([att('2026-07-30T04:01:21Z', 15, 2.2, { nome: 'prima' }), att('2026-07-30T04:18:25Z', 33, 5)], [sed('2026-07-30T04:18:25Z', 33, 5)]).nuove.map(a => a.nome), ['prima']);
check('una seduta non copre due attivita', esito(C.confronta([A, att('2026-09-20T16:00:00Z', 58, 8.5)], [sed('2026-09-20T05:19:00Z', 58, 8.5)])), [1, 1, [], 0]);
check('la corrispondenza sicura vince su quella somigliante, in qualunque ordine',
  C.confronta([att('2026-09-20T16:00:00Z', 58, 8.5, { nome: 'sera' }), A], [sed('2026-09-20T05:19:00Z', 58, 8.5)]).nuove.map(a => a.nome), ['sera']);
// Come la scheda del 26 agosto: 10 di riscaldamento, 21 di ripetute, 5 di defaticamento, con le pause vere.
const conTraccia = (s, tratti) => Object.assign(s, { tracciato: tratti.flatMap(([da, a]) => Array.from({ length: a - da + 1 }, (_, i) => [(da + i) * 60, 140])) });
const E = conTraccia(sed('2026-08-26T04:14:00Z', 36, 6), [[0, 10], [16, 37], [41, 46]]);
const parti = [att('2026-08-26T04:14:10Z', 10, 1.6), att('2026-08-26T04:29:49Z', 21, 3.7), att('2026-08-26T04:55:00Z', 5, .7)];
check('una seduta fatta di tre attivita le contiene tutte', esito(C.confronta(parti, [E])), [3, 0, [], 0]);
check('anche se il tracciato arriva come testo', esito(C.confronta(parti, [Object.assign({}, E, { tracciato: JSON.stringify(E.tracciato) })])), [3, 0, [], 0]);
check('anche se l ultima e la sera, e quella in mezzo che non c e si aggiunge', C.confronta([att('2026-09-17T19:12:00Z', 30, 2.7, { nome: 'sera' }), att('2026-09-17T12:00:00Z', 30, 5, { nome: 'mezzogiorno' })],
  [conTraccia(sed('2026-09-17T05:21:00Z', 60, 4.3, { activity_type: 'walking' }), [[0, 30], [831, 861]])]).nuove.map(a => a.nome), ['mezzogiorno']);
check('una camminata appena dopo e un altra attivita', esito(C.confronta([att('2026-08-31T05:05:00Z', 10, .7, { tipoApp: 'walking' })], [conTraccia(sed('2026-08-31T04:21:00Z', 40, 5.6), [[0, 40]])])), [0, 1, [], 0]);
check('due minuti in comune non bastano', esito(C.confronta([att('2026-08-31T04:59:00Z', 20, 2, { tipoApp: 'walking' })], [conTraccia(sed('2026-08-31T04:21:00Z', 40, 5.6), [[0, 40]])])), [0, 1, [], 0]);
check('senza tracciato valgono inizio e durata', [esito(C.confronta([att('2026-08-31T04:30:00Z', 20, 3)], [sed('2026-08-31T04:21:00Z', 40, 5.6)])), esito(C.confronta([att('2026-08-31T04:50:00Z', 20, 3, { tipoApp: 'walking' })], [sed('2026-08-31T04:21:00Z', 40, 5.6)]))], [[1, 0, [], 0], [0, 1, [], 0]]);
check('una presa da Garmin con l id contiene solo se stessa', esito(C.confronta([att('2026-08-31T04:30:00Z', 20, 3)], [conTraccia(sed('2026-08-31T04:21:00Z', 40, 5.6, { garmin_activity_id: 5 }), [[0, 40]])])), [0, 1, [], 0]);
check('partita per sbaglio: non si spunta', esito(C.confronta([att('2026-03-01T08:00:00Z', 1, null)], [])), [0, 0, ['dura meno di due minuti'], 0]);
check('un doppione gia nell archivio si segnala', esito(C.confronta([], [sed('2026-07-30T04:18:25Z', 33, 5), sed('2026-07-30T04:18:25Z', 33, 5)])), [0, 0, [], 1]);
const R = C.righe(att('2026-01-31T23:30:00Z', 40, 6, { fcMedia: 20, carico: 5000, temperatura: null }), 'P', 'u1');
check('il giorno e quello di chi correva, non quello di Greenwich', [R.scheda.scheduled_date, R.scheda.completed_at], ['2026-02-01', '2026-01-31T23:30:00Z']);
check('un valore impossibile resta vuoto, e il resto si salva', [R.scheda.average_heart_rate, R.seduta.heart_rate_avg, R.scheda.garmin_training_load, R.scheda.max_heart_rate], [null, null, null, 160]);
check('la scheda e fatta, di Garmin, e legata alla sua seduta', [R.scheda.status, R.scheda.completed, R.scheda.source, R.seduta.workout_id], ['completato', true, 'garmin', 'P']);

// ── La pagina ────────────────────────────────────────────────────

const GENNAIO = Array.from({ length: 23 }, (_, i) => att('2026-01-' + String(i + 1).padStart(2, '0') + 'T07:00:00Z', 40, 6));
const FEBBRAIO = [att('2026-02-03T07:00:00Z', 50, 8, { nome: '<b>Lungo</b>' })];
const DUBBIA = att('2026-12-21T17:00:00Z', 44, 7);

async function pagina(browser, porta) {
  const apri = async (o) => {
    const p = await Finto.apri(browser, porta, 'archivio.html', { cambia: d => {
      d.__vivo = true;
      if (o.cambia) o.cambia(d);
    } });
    p.setDefaultTimeout(6000);
    p.chiamate = []; p.recuperi = [];
    await p.route('**/api/garmin/elenco**', async r => {
      const u = new URL(r.request().url()); p.chiamate.push(u.searchParams.get('anno') + '/' + u.searchParams.get('da'));
      const x = (o.pagine || [])[p.chiamate.length - 1] || { json: { attivita: [], prossimo: null } };
      await r.fulfill(x);
    });
    await p.route('**/api/garmin/recupera', r => { const v = r.request().postDataJSON().planIds; p.recuperi.push(v.length); return r.fulfill({ json: { fatte: v.map(i => ({ id: i })), fallite: [], restano: [] } }); });
    return p;
  };
  const testo = (p, q) => p.locator(q).first().innerText().then(t => t.replace(/[\s\u00A0]+/g, ' ').trim());
  const db = (p, t) => p.evaluate(x => window.__D[x], t);
  const cerca = async p => { await p.click('#arcCerca'); await p.waitForFunction(() => !document.getElementById('arcCerca').disabled); };
  const pagine = [{ json: { attivita: [DUBBIA].concat(FEBBRAIO, GENNAIO.slice(10)), prossimo: 100 } }, { json: { attivita: GENNAIO.slice(0, 11), prossimo: null } }];

  await Promise.all([
    (async () => {
      const p = await apri({ pagine });
      const prima = (await db(p, 'completed_workouts')).length;
      check('chiede l anno che si sta guardando', await testo(p, '#arcCerca'), 'Cerca le sedute del 2026');
      await cerca(p);
      check('legge tutte le pagine', p.chiamate, ['2026/0', '2026/100']);
      check('dice quante ce ne sono, senza contare due volte una ripetuta', await testo(p, '#arcImportaStato'), 'Su Garmin ci sono 25 attività nel 2026: nessuna è ancora qui.');
      check('divise per mese, le dubbie a parte', await p.locator('.ar-mancanti summary').allInnerTexts().then(v => v.map(x => x.replace(/\s+/g, ' '))), ['Gennaio 23 sedute', 'Febbraio una seduta', 'Da controllare una seduta']);
      check('le dubbie non sono spuntate', [await testo(p, '#arcAggiungi'), await p.locator('.ar-mancanti').last().locator('input').isChecked()], ['Aggiungi 24 sedute', false]);
      check('cercare non scrive', await p.evaluate(() => window.__scritture.length), 0);
      await p.locator('.ar-mancanti summary').first().click();
      await p.locator('.ar-mancanti input').first().uncheck();
      check('togliendo una spunta il numero segue', await testo(p, '#arcAggiungi'), 'Aggiungi 23 sedute');
      await p.click('#arcAggiungi'); await p.waitForFunction(() => /^Aggiunte .*2026\.$/.test(document.getElementById('arcImportaStato').textContent));
      const s = await db(p, 'completed_workouts'), w = await db(p, 'workout_plans');
      check('scritte tutte, ognuna con la sua scheda', [s.length - prima, s.slice(prima).every(x => w.some(y => y.id === x.workout_id && y.scheduled_date === x.completed_at.slice(0, 10)))], [23, true]);
      check('a gruppi, non una alla volta', await p.evaluate(() => window.__scritture.filter(x => x[1] === 'insert').map(x => x[0] + ' ' + x[2].length)), ['workout_plans 20', 'completed_workouts 20', 'workout_plans 3', 'completed_workouts 3']);
      check('e alla fine lo dice', await testo(p, '#arcImportaStato'), 'Aggiunte 23 sedute del 2026.');
      check('il nome che arriva da Garmin resta testo, e nessun errore', p.errori, []);
    })(),
    (async () => {
      const p = await apri({ pagine: [{ json: { attivita: GENNAIO, prossimo: null } }], cambia: d => { d.__rifiuta = ['completed_workouts', 2]; } });
      const prima = (await db(p, 'workout_plans')).length;
      await cerca(p); await p.click('#arcAggiungi'); await p.waitForFunction(() => !document.getElementById('arcCerca').disabled);
      check('se il secondo gruppo fallisce il primo resta, e non restano schede orfane', [(await db(p, 'workout_plans')).length - prima, (await db(p, 'completed_workouts')).filter(x => /2026-01/.test(x.completed_at)).length], [20, 20]);
      check('e si dice come finire', await testo(p, '#arcImportaStato'), 'Aggiunte 20 sedute, poi si è fermato: scrittura rifiutata. Cerca di nuovo per finire.');
    })(),
    (async () => {
      // La pagina chiusa a meta': una scheda senza seduta, e una gia' completa.
      const p = await apri({ pagine: [{ json: { attivita: GENNAIO.slice(0, 3), prossimo: null } }], cambia: d => {
        d.workout_plans.push({ id: 'orfana', user_id: 'u1', garmin_activity_id: GENNAIO[0].activityId, completed_workouts: [] }, { id: 'intera', user_id: 'u1', garmin_activity_id: GENNAIO[1].activityId, completed_workouts: [{ id: 'x' }] }); } });
      await cerca(p); await p.click('#arcAggiungi'); await p.waitForFunction(() => !document.getElementById('arcCerca').disabled);
      check('una scheda rimasta a meta si completa, una intera non si ripete', await p.evaluate(() => window.__scritture.filter(x => x[1] === 'insert').map(x => x[0] + ' ' + x[2].length + (x[0] === 'completed_workouts' ? ' ' + x[2][0].workout_id : ''))), ['workout_plans 1', 'completed_workouts 2 orfana']);
    })(),
    (async () => {
      const p = await apri({ pagine: [{ status: 429, json: { error: 'Garmin chiede di rallentare.', comeSiRisolve: 'Riprova fra qualche minuto.' } }] });
      await cerca(p);
      check('un guasto di Garmin si legge, e si puo riprovare', [await testo(p, '#arcImportaStato'), await p.isEnabled('#arcCerca')], ['Garmin chiede di rallentare. Riprova fra qualche minuto.', true]);
      const q = await apri({ pagine: [{ json: { attivita: GENNAIO, prossimo: null } }] });
      await q.evaluate(() => { window.__D.__guasto = ['completed_workouts']; });
      await cerca(q);
      check('se l archivio non si legge non si propone di aggiungere niente', [await testo(q, '#arcImportaStato'), await q.locator('#arcAggiungi').count(), q.chiamate], ['Non riesco a leggere l’archivio. Riprova.', 0, []]);
      const m = await apri({ pagine: [{ json: { attivita: parti, prossimo: null } }], cambia: d => {
        d.workout_plans.push({ id: 'unita', user_id: 'u1', completed: true, scheduled_date: '2026-08-26', garmin_activity_id: null, hr_series: E.tracciato });
        d.completed_workouts.push(Object.assign({}, E, { workout_id: 'unita', tracciato: undefined })); } });
      await cerca(m);
      check('la pagina legge il battito e non propone le parti', [await testo(m, '#arcImportaStato'), await m.locator('#arcAggiungi').count()], ['Su Garmin ci sono 3 attività nel 2026: sono già tutte qui.', 0]);
      const t = await apri({ pagine: [{ json: { attivita: [], prossimo: null } }] });
      await t.click('#arcPrev'); for (let i = 0; i < 11; i++) await t.click('#arcPrev');
      await cerca(t);
      check('si puo cercare anche un altro anno', [t.chiamate, await testo(t, '#arcImportaStato')], [['2025/0'], 'Su Garmin non ci sono attività nel 2025.']);
    })()
  ]);

  // Lo storico del sonno, quando Garmin rallenta.
  const p = await Finto.apri(browser, porta, 'profile.html');
  p.setDefaultTimeout(6000);
  let n = 0;
  await p.route('**/api/garmin/sync', r => (++n === 2 ? r.fulfill({ status: 429, json: { error: 'Garmin chiede di rallentare' } })
    : n === 4 ? r.fulfill({ status: 502, json: { error: 'Garmin non ha accettato la chiave.', chiave: true } })
    : r.fulfill({ json: { giorniScritti: 31, conSonno: 31, conHrv: 31, conFc: 29, cambiati: [], senzaRisposta: ['2026-01-30', '2026-01-31'] } })));
  await p.evaluate(() => { const v = window.setTimeout; window.setTimeout = (f, ms) => v(f, ms === 1000 ? 5 : ms); });
  await p.click('.pr-periodo summary');
  await p.fill('#garminFrom', '2026-01-01'); await p.fill('#garminTo', '2026-02-20'); await p.click('#garminSyncBtn');
  await p.waitForFunction(() => !document.getElementById('garminSyncBtn').disabled);
  check('sonno: un rallentamento si aspetta, e il mese si rifa', [n, /62 giorni scritti/.test(await testo(p, '#garminResult'))], [3, true]);
  check('i giorni senza risposta si dicono', /In 4 giorni Garmin non ha risposto \(2026/.test(await testo(p, '#garminResult')), true);
  await p.click('#garminSyncBtn'); await p.waitForFunction(() => !document.getElementById('garminSyncBtn').disabled);
  // Il caso vero del 26 dicembre: risposta 200, ma con dentro solo una parte.
  const q = await Finto.apri(browser, porta, 'profile.html'); q.setDefaultTimeout(6000);
  const chiesti = [];
  await q.route('**/api/garmin/sync', r => { chiesti.push(r.request().postDataJSON().from); const primo = chiesti.length === 1;
    return r.fulfill({ json: { giorniScritti: primo ? 9 : 31, conSonno: 31, conHrv: 31, conFc: 31, incompleto: primo, senzaRisposta: primo ? ['2026-01-10'] : [],
      cambiati: primo ? [{ giorno: '2026-01-02', campo: 'sonno', prima: 400, dopo: 410 }] : [] } }); });
  await q.evaluate(() => { const v = window.setTimeout; window.setTimeout = (f, ms) => v(f, ms === 1000 ? 2 : ms); });
  await q.click('.pr-periodo summary');
  await q.fill('#garminFrom', '2026-01-01'); await q.fill('#garminTo', '2026-01-31'); await q.click('#garminSyncBtn');
  await q.waitForFunction(() => !document.getElementById('garminSyncBtn').disabled);
  const esitoQ = await testo(q, '#garminResult');
  check('un mese arrivato a meta si ripete, e non si conta due volte', [chiesti, /^31 giorni scritti/.test(esitoQ), /non ha risposto/.test(esitoQ)], [['2026-01-01', '2026-01-01'], true, false]);
  check('i valori sostituiti al primo giro non si perdono', /400 → 410/.test(esitoQ), true);
  check('una chiave rifiutata non si ritenta', [n, /non ha accettato la chiave/.test(await testo(p, '#garminResult'))], [4, true]);
}

// ── Il server ────────────────────────────────────────────────────

async function serverVero() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'anno-')), finta = path.join(dir, 'rete.js'), scena = path.join(dir, 'scena.json'), log = path.join(dir, 'log');
  fs.writeFileSync(finta, `const fs = require('fs');
    globalThis.fetch = async (u, o) => {
      u = String(u); const s = JSON.parse(fs.readFileSync(${JSON.stringify(scena)}, 'utf8'));
      const r = (st, j) => new Response(typeof j === 'string' ? j : JSON.stringify(j), { status: st, headers: { 'content-type': 'application/json' } });
      if (/auth\\/v1\\/user/.test(u)) return r(200, { id: 'u1' });
      fs.appendFileSync(${JSON.stringify(log)}, u.replace(/^https:..[^/]*/, '') + '\\n');
      if (/personal-api-key.token/.test(u)) return s.token ? r(s.token, 'no') : r(200, { access_token: 'x'.repeat(30) });
      if (s.lento) { const ora = Date.now; Date.now = () => ora() + 13000; }
      if (/daily_metrics/.test(u)) { fs.appendFileSync(${JSON.stringify(log)}, 'corpo ' + (o.body || '') + '\\n'); return r(o.method === 'POST' ? 201 : 200, []); }
      if (/-service/.test(u) && !/activitylist/.test(u)) {
        globalThis.__n = (globalThis.__n || 0) + 1; if (s.daCapo && /sleep/.test(u)) globalThis.__n = 1;
        if (globalThis.__n > (s.quante || 1e9)) return r(429, 'no');
        const g = new URL(u).searchParams.get('date');
        return /sleep/.test(u) ? r(200, [{ calendarDate: '2026-01-05', sleepTimeSeconds: 27000 }]) : g ? (s.vuoto === g ? r(404, 'no') : r(200, { restingHeartRate: 52 })) : r(200, {});
      }
      const q = new URL(u).searchParams, da = Number(q.get('start')), max = Math.min(Number(q.get('limit')), s.tetto || 100);
      if (s.rifiuta && Number(q.get('limit')) > s.rifiuta) return r(400, 'no');
      return s.elenco ? r(s.elenco, 'no') : r(200, s.att.slice(da, da + max));
    };`);
  const P = 23000 + process.pid % 9000;   // sotto le porte che il sistema da' a caso
  const srv = spawn(process.execPath, ['-r', finta, 'index.js'], { cwd: path.join(__dirname, '..'), env: Object.assign({}, process.env, { PORT: P, NODE_ENV: 'development', GARMIN_API_KEY: 'k' }) });
  await new Promise((ok, ko) => { srv.stdout.on('data', t => { if (/ascolto/.test(t)) ok(); }); srv.on('exit', () => ko(new Error('il server non parte'))); });
  const chiedi = (q, s) => {
    fs.writeFileSync(scena, JSON.stringify(s)); fs.writeFileSync(log, '');
    return new Promise((ok, ko) => http.get({ port: P, path: '/api/garmin/elenco?' + q, headers: { Authorization: 'Bearer t' } }, x => {
      let t = ''; x.on('data', c => { t += c; }); x.on('end', () => ok({ stato: x.statusCode, json: JSON.parse(t), rete: fs.readFileSync(log, 'utf8').trim().split('\n').filter(x => /search/.test(x)).map(x => new URL('http://x' + x).searchParams.get('start')) })); }).on('error', ko));
  };
  // 250 attivita', dalla piu' recente: 30 del 2027, 180 del 2026, 40 del 2025.
  const giorno = i => new Date(Date.UTC(2027, 0, 30) - i * 2 * 86400000);
  const grezza = i => { const d = giorno(i).toISOString().slice(0, 10); return { activityId: 9000 + i, activityName: 'A' + i, activityType: { typeKey: 'lap_swimming' }, startTimeGMT: d + ' 07:00:00', startTimeLocal: d + ' 08:00:00', duration: 1800, distance: 1000, averageHR: 120 }; };
  const tutte = Array.from({ length: 250 }, (_, i) => grezza(i)), del26 = tutte.filter(a => a.startTimeLocal.startsWith('2026')).length;
  try {
    let r = await chiedi('anno=2026&da=0', { att: tutte });
    check('server: solo l anno chiesto, e si ferma quando e finito', [r.json.attivita.length, r.json.prossimo, r.rete], [del26, null, ['0', '100']]);
    check('ogni attivita con giorno, ora e tipo dell app', [r.json.attivita[0].giorno, r.json.attivita[0].quando, r.json.attivita[0].tipoApp].map(x => String(x).slice(0, 10)), ['2026-12-31', '2026-12-31', 'gym']);
    r = await chiedi('anno=2026&da=0', { att: tutte, tetto: 30 });
    check('se Garmin ne da meno di quante chieste non se ne salta nessuna', [r.json.attivita.length, new Set(r.json.attivita.map(a => a.activityId)).size], [del26, del26]);
    r = await chiedi('anno=2026&da=0', { att: tutte, lento: true });
    check('finito il tempo dice da dove riprendere', [r.json.prossimo, r.rete], [100, ['0']]);
    r = await chiedi('anno=2026&da=0', { att: tutte, rifiuta: 20 });
    check('se cento per volta sono troppe si torna a venti', [r.json.attivita.length, r.json.prossimo], [del26, null]);
    r = await chiedi('anno=2024&da=0', { att: tutte });
    check('un anno vuoto finisce', [r.json.attivita.length, r.json.prossimo], [0, null]);
    const notte = Object.assign(grezza(0), { startTimeGMT: '2025-12-31 23:30:00', startTimeLocal: '2026-01-01 00:30:00' });
    r = await chiedi('anno=2026&da=0', { att: [notte] });
    check('la corsa di Capodanno sta nell anno di chi la corre', r.json.attivita.map(a => a.giorno), ['2026-01-01']);
    check('troppe letture: 429, non colpa della chiave', [(r = await chiedi('anno=2026', { att: [], elenco: 429 })).stato, /rallentare/.test(r.json.error)], [429, true]);
    check('chiave scaduta: lo dice', [(r = await chiedi('anno=2026', { att: [], token: 401 })).stato, r.json.chiave], [502, true]);
    const mese = s => { fs.writeFileSync(scena, JSON.stringify(Object.assign({ daCapo: true }, s))); fs.writeFileSync(log, '');
      return new Promise((ok, ko) => { const q = http.request({ port: P, path: '/api/garmin/sync', method: 'POST', headers: { Authorization: 'Bearer t', 'Content-Type': 'application/json' } }, x => {
        let t = ''; x.on('data', c => { t += c; }); x.on('end', () => ok(Object.assign({ stato: x.statusCode, letture: fs.readFileSync(log, 'utf8').split('\n').filter(l => /^\/wellness/.test(l)).length }, JSON.parse(t)))); });
        q.on('error', ko); q.end(JSON.stringify({ from: '2026-01-01', to: '2026-01-31' })); }); };
    r = await mese({});
    check('sonno: un mese intero e completo', [r.stato, r.incompleto, r.conFc, r.conSonno, r.letture], [200, false, 31, 1, 31]);
    r = await mese({ vuoto: '2026-01-09' });
    check('un giorno senza orologio non e un rifiuto', [r.incompleto, r.conFc, r.senzaRisposta], [false, 30, []]);
    r = await mese({ quante: 14 });
    check('rifiutato a meta: si salva il resto, si smette di chiedere e si dice', [r.stato, r.incompleto, r.conFc + r.senzaRisposta.length, r.letture < 31], [200, true, 31, true]);
    r = await mese({ quante: -1, daCapo: false });
    check('rifiutato tutto: non e un mese vuoto, e non si insiste', [r.incompleto, r.giorniScritti, r.senzaRisposta.length, r.letture], [true, 0, 31, 0]);
    check('un anno senza senso non arriva a Garmin', [(r = await chiedi('anno=abc', { att: [] })).stato, r.rete], [400, []]);
  } finally { srv.removeAllListeners('exit'); srv.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
}

(async function () {
  console.log('\n— la pagina e il server —');
  let chromium = null;
  try { ({ chromium } = require('playwright')); } catch (e) { console.log('\n  --   Playwright non installato: la prova nel browser si salta.'); }
  const f = await Finto.servi(), browser = chromium && await chromium.launch();
  await Promise.all([browser && pagina(browser, f.address().port), serverVero()]);
  if (browser) await browser.close();
  f.close();
})().catch(e => { fail++; console.error('  FAIL ' + (e.stack || e)); }).then(() => {
  console.log('\n' + (fail === 0 ? `  Tutti i ${pass} controlli dell'anno superati.` : `  ${fail} FALLITI su ${pass + fail}.`));
  process.exit(fail === 0 ? 0 : 1);
});

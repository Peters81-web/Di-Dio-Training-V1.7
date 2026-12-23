/**
 * finto-supabase.js — un database finto per aprire le pagine VERE
 *
 * I test di geometria disegnavano pezzi di pagina estraendo una funzione
 * dal sorgente. Qui invece si apre la pagina con tutti i suoi script e,
 * al posto della libreria Supabase presa dalla rete, si risponde con
 * queste righe: si prova quello che vede l'utente, non una copia.
 *
 * Le schede sono quelle vere della settimana del 21 dicembre 2026.
 * L'orologio della pagina va fermato a ADESSO, altrimenti "oggi" cambia
 * ogni notte e con lui i risultati.
 */
'use strict';
const fs = require('fs'), path = require('path'), http = require('http');

const ADESSO = '2026-12-23T10:00:00+01:00';
const p = (id, giorno, altro) => Object.assign({
  id, user_id: 'u1', scheduled_date: giorno, activity_type: 'running', source: 'ai',
  status: 'da_fare', completed: false, created_at: '2026-12-20T17:00:00Z', difficulty: 'facile'
}, altro);

const fatta = [];
for (let i = 0; i < 180; i++) fatta.push([i * 10, 118 + Math.round(18 * Math.sin(i / 18) + i / 12)]);

const SCHEDE = [
  p('a21', '2026-12-21', { name: "21 Dicembre – Corsa facile Z2 con 6 allunghi (30')", total_duration: 30,
    completed: true, status: 'completato', completed_at: '2026-12-21T15:00:00Z', hr_series: fatta,
    warmup: "5' di camminata veloce o corsa molto lenta, FC sotto 125.",
    main_phase: "22' di corsa facile in Z2 (FC 133-145, tetto 145). Poi 6 allunghi da 20\" in progressione, recupero 1'." }),
  p('a22', '2026-12-22', { name: '22 Dicembre – Forza in casa: parte alta, core e trazioni (negative 3 x 4, gambe risparmiate)',
    activity_type: 'gym', total_duration: 45, difficulty: 'intermedio',
    main_phase: "BLOCCO A (serie, rec 2'):\n1) Scapular pull-up 3 x 6\n2) Tenuta in alto con elastico 3 x 6-8\"\n3) Negative 3 x 4" }),
  p('a23', '2026-12-23', { name: "23 Dicembre – Corsa qualità: soglia 3 x 6' (5:30-5:35/km, su strada)", total_duration: 48,
    difficulty: 'difficile', objective: 'Seduta chiave. Torna la soglia, che per la mezza è il lavoro più specifico.',
    warmup: "15' di corsa facile in Z2 (FC sotto 145) + 3 allunghi da 20\" + 2' di corsetta.",
    main_phase: "3 x 6' a soglia, passo 5:30-5:35/km, RPE 6-7/10, cadenza 165+. Recupero 2' di corsetta lenta. TETTO FC: 166.",
    cooldown: "10' di corsa facile Z1 + 5' di stretching polpacci e flessori dell'anca." }),
  p('a24', '2026-12-24', { name: "24 Dicembre – Corsa facile Z1 su tapis roulant (30') + polpacci, equilibrio e scapole", total_duration: 35,
    warmup: "5' di camminata sul tapis", main_phase: "25' di corsa in Z1 (FC sotto 133). Poi circuito 2 giri:\n- Calf raise" }),
  p('a25', '2026-12-25', { name: "25 Dicembre – Corsa facile Z1-Z2 (30', sacrificabile)", total_duration: 30,
    main_phase: "25' in Z1-Z2 (FC sotto 145)." }),
  p('a26', '2026-12-26', { name: '26 Dicembre – Riposo (mobilità leggera facoltativa)', activity_type: 'mobility',
    total_duration: 0, status: 'riposo', main_phase: 'Riposo.' }),
  p('a27', '2026-12-27', { name: "27 Dicembre – Corsa lunga Z1-Z2 (65', consolidamento)", total_duration: 70,
    warmup: "Primi 10' molto lenti in Z1", main_phase: "55' in Z2 (FC 133-145).", cooldown: "5' di camminata" })
];

const METRICHE = ['23', '22', '21', '19', '18', '17', '16', '15'].map((g, i) => ({
  user_id: 'u1', metric_date: '2026-12-' + g, hrv_rmssd: 47 - (i % 3), resting_hr: 53 + (i % 2), sleep_minutes: 488 - i * 5 }));

function dati(cambia) {
  const d = {
    workout_plans: SCHEDE.map(x => Object.assign({}, x)),
    completed_workouts: [{ user_id: 'u1', workout_id: 'a21', completed_at: '2026-12-21T15:00:00Z', actual_duration: 30,
      distance: 4.21, calories_burned: 1054, heart_rate_avg: 131,
      workout_plans: { name: 'Corsa facile', objective: '', main_phase: '', activity_type: 'running', hr_series: fatta } }],
    daily_metrics: METRICHE,
    specific_goals: [
      { user_id: 'u1', completed: false, target_date: '2027-02-14T00:00:00Z', description: 'Circonferenza vita sotto 97 cm, per la mezza' },
      { user_id: 'u1', completed: false, target_date: '2027-02-14T00:00:00Z', description: 'Mezza Maratona di Oristano (14/02/2027) - prima mezza' }],
    profiles: [{ id: 'u1', gender: 'male', birthdate: '1981-05-10', max_heart_rate: 182, resting_heart_rate: 53 }],
    body_measurements: [{ user_id: 'u1', weight: 84, height: 178, date: '2026-12-21' }]
  };
  if (cambia) cambia(d);
  return d;
}

/** Il sostituto della libreria: abbastanza PostgREST per queste pagine. */
function libreria(d) {
  return `window.supabase = { createClient: function () {
    var D = ${JSON.stringify(d)};
    window.__scritture = [];
    function q(tab) {
      var f = [], uno = false, scrive = null, o = {};
      ['select','order','limit','is','not','or','in','range','neq'].forEach(function (m) { o[m] = function () { return o; }; });
      ['insert','update','upsert','delete'].forEach(function (m) { o[m] = function (v) { scrive = m; window.__scritture.push([tab, m, v || null]); return o; }; });
      o.eq = function (c, v) { f.push(function (r) { return r[c] === undefined || r[c] === v; }); return o; };
      o.gte = function (c, v) { f.push(function (r) { return !r[c] || String(r[c]) >= String(v).slice(0, 10); }); return o; };
      o.lte = function (c, v) { f.push(function (r) { return !r[c] || String(r[c]).slice(0, 10) <= String(v).slice(0, 10); }); return o; };
      o.gt = o.gte; o.lt = o.lte;
      o.single = o.maybeSingle = function () { uno = true; return o; };
      o.then = function (ok, ko) {
        var r = scrive ? [] : (D[tab] || []).filter(function (x) { return f.every(function (g) { return g(x); }); });
        return Promise.resolve({ data: uno ? (r[0] || null) : r, error: null }).then(ok, ko);
      };
      return o;
    }
    var canale = { on: function () { return canale; }, subscribe: function () { return canale; }, unsubscribe: function () {} };
    return { from: q, channel: function () { return canale; }, removeChannel: function () {},
      auth: { getSession: function () { return Promise.resolve({ data: { session: { access_token: 't', user: { id: 'u1' } } }, error: null }); },
              signOut: function () { window.__uscite = (window.__uscite || 0) + 1; return new Promise(function () {}); },
              onAuthStateChange: function () { return { data: { subscription: { unsubscribe: function () {} } } }; } } };
  } };`;
}

const RADICE = path.join(__dirname, '..', 'public');
const TIPI = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

function servi() {
  return new Promise(resolve => {
    const s = http.createServer((req, res) => {
      const f = path.join(RADICE, decodeURIComponent(req.url.split('?')[0]));
      if (!f.startsWith(RADICE)) { res.writeHead(403).end(); return; }
      fs.readFile(f, (e, b) => {
        if (e) { res.writeHead(404).end(); return; }
        res.writeHead(200, { 'Content-Type': TIPI[path.extname(f)] || 'application/octet-stream' });
        res.end(b);
      });
    });
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
}

/** Apre /html/<nome> con i dati finti e l'orologio fermo. Raccoglie gli errori in page.errori. */
async function apri(browser, porta, nome, opz) {
  const o = opz || {};
  const page = await browser.newPage(Object.assign({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Rome',
    locale: 'it-IT', serviceWorkers: 'block' }, o.pagina));
  page.errori = [];
  page.on('pageerror', e => page.errori.push(e.message));
  await page.clock.setFixedTime(new Date(o.adesso || ADESSO));
  await page.route('**/*', r => {
    const u = r.request().url();
    if (u.indexOf('127.0.0.1') !== -1) return r.continue();
    if (/supabase-js/.test(u)) return r.fulfill({ contentType: 'text/javascript', body: libreria(dati(o.cambia)) });
    const f = o.rete && o.rete(u);   // facoltativo: un file locale al posto di un CDN
    return f ? r.fulfill({ path: f, headers: { 'access-control-allow-origin': '*' } }) : r.abort();
  });
  await page.goto('http://127.0.0.1:' + porta + '/html/' + nome, { waitUntil: 'load' });
  await page.waitForTimeout(350);
  return page;
}

module.exports = { ADESSO, dati, servi, apri };

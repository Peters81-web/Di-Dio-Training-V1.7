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

/**
 * Dicembre fino al 20, com'e' andato davvero: giorno e ora, tipo, minuti,
 * km, kcal, battito medio, battito massimo, tracciato si'/no, nome.
 */
const DICEMBRE = [
  ['01T18:35', 'gym', 42, null, 256, 100, 142, 1, '1 Dicembre – Forza in casa: parte alta, core e progressione'],
  ['02T18:24', 'running', 41, 6.2, 425, 131, 146, 1, "2 Dicembre – Corsa facile Z2 con 4 allunghi (35', post-gara)"],
  ['03T17:12', 'running', 38, 3.9, 287, 111, 138, 1, "3 Dicembre – Corsa facile Z1 su tapis roulant (25') + polpacci ed equilibrio"],
  ['04T18:55', 'running', 37, 5.7, 382, 128, 146, 1, "4 Dicembre – Corsa facile Z1-Z2 (35')"],
  ['06T18:00', 'running', 55, 8.2, 630, 135, 148, 1, "6 Dicembre – Corsa lunga Z1-Z2 (50', post-gara)"],
  ['07T18:07', 'running', 25, 4, 270, 129, 146, 0, "7 Dicembre – Corsa facile Z2 con 4 allunghi (25')"],
  ['07T18:42', 'gym', 45, null, 326, 109, 140, 0, '8 Dicembre – Forza in casa: parte alta, core e trazioni (si ripete la scheda)'],
  ['09T15:35', 'running', 15, 2.2, 178, 137, 151, 1, 'Oristano - Z1/Z2'],
  ['09T15:52', 'running', 20, 3, 258, 153, 175, 1, '9 Dicembre – Corsa qualità: 3 x 800 m VO2max (5:05-5:10/km, su strada)'],
  ['09T16:19', 'running', 10, 1.4, 118, 142, 155, 1, 'Oristano Corsa'],
  ['10T18:30', 'running', 35, 5.6, 356, 126, 136, 1, "10 Dicembre – Corsa facile Z1 su tapis roulant (30') + polpacci"],
  ['10T19:06', 'gym', 17, null, 138, 111, 131, 1, 'Pesi'],
  ['11T18:22', 'running', 30, 5.3, 352, 134, 151, 1, "11 Dicembre – Corsa facile Z1-Z2 (30')"],
  ['13T08:39', 'running', 60, 8.2, 675, 139, 153, 1, "13 Dicembre – Corsa lunga Z1-Z2 su strada (60')"],
  ['14T18:29', 'running', 30, 5.3, 363, 137, 153, 0, "14 Dicembre – Corsa facile Z2 con 4 allunghi (30')"],
  ['15T18:30', 'gym', 51, null, 267, 95, 130, 0, '15 Dicembre – Forza in casa: parte alta, core e trazioni'],
  ['16T16:06', 'running', 35, 5.3, 444, 150, 170, 0, '16 Dicembre – Corsa qualità: 30/30 di Billat 2 x 8 (5:00-5:10/km, su strada)'],
  ['17T17:34', 'running', 35, 5.6, 352, 126, 135, 0, "17 Dicembre – Corsa facile Z1 su tapis roulant (30') + polpacci"],
  ['18T18:41', 'running', 30, 4.3, 263, 118, 137, 0, "18 Dicembre – Corsa facile Z1-Z2 (30')"],
  ['20T08:44', 'running', 70, 11.6, 807, 137, 152, 0, "20 Dicembre – Corsa lunga Z1-Z2 su strada (65')"]
];

/** Da passare a "cambia": riempie l'archivio di dicembre. */
function archivioPieno(d) {
  // Le tre salite del 3 x 800, il resto intorno alla media.
  const batt = (fc, max, tre) => Array.from({ length: 200 }, (_, i) => [i * 6, tre
    ? Math.round(120 + (max - 122) * Math.max(0, Math.sin(i / 200 * Math.PI * 6)) ** .6)
    : Math.round(fc - 14 + Math.min(14, i / 4) + 7 * Math.sin(i / 14))]);
  const giro = Array.from({ length: 80 }, (_, i) => [39.9 + Math.sin(i / 12.7) * .006, 8.59 + Math.cos(i / 12.7) * .01]);
  d.completed_workouts = DICEMBRE.map((r, i) => {
    const tre = /3 x 800/.test(r[8]), bill = /Billat/.test(r[8]);
    return { id: 'c' + i, user_id: 'u1', workout_id: 'p' + i, completed_at: '2026-12-' + r[0] + ':00+01:00',
      actual_duration: r[2], distance: r[3], calories_burned: r[4], heart_rate_avg: r[5], rating: null,
      notes: tre ? 'Prima ripetuta prudente, le altre due in controllo.\nVento contro nel ritorno.' : null,
      workout_plans: { name: r[8], activity_type: r[1], total_duration: r[2], max_heart_rate: r[6],
        warmup: bill ? "15' facili in Z1-Z2" : null, cooldown: bill ? "4' di corsa facile in Z1" : null,
        main_phase: bill ? '2 serie da 8 x (30" veloce + 30" di corsetta lentissima). 4\' di corsetta tra le serie.' : 'corsa',
        hr_series: r[7] ? batt(r[5], r[6], tre) : null, gps_track: tre ? giro : null,
        temperature: tre ? 14 : null, weather: tre ? 'vento' : null, cadence_avg: r[3] ? 164 : null,
        garmin_zone_seconds: r[7] ? null : [null, 300, 1200, 400, 60, 0], garmin_training_load: r[7] ? null : 71 } };
  });
  d.workout_plans.push(
    p('r5', '2026-12-05', { name: '5 Dicembre – Riposo (mobilità leggera facoltativa)', activity_type: 'mobility', status: 'riposo' }),
    p('r12', '2026-12-12', { name: '12 Dicembre – Riposo completo', activity_type: 'mobility', status: 'riposo' }),
    p('s19', '2026-12-19', { name: '19 Dicembre – Corsa facile Z1-Z2', status: 'saltato', skip_reason: 'Maltempo' }));
}

/**
 * Le settimane vere da luglio a dicembre 2026: lunedi', poi per tipo il
 * numero di sedute, i minuti, i km e le kcal. Le singole sedute si
 * ricavano dividendo in parti uguali. Dicembre viene da DICEMBRE.
 */
const SETTIMANE = [
  ['2026-06-29', 'running', 2, 54, 9.3, 830], ['2026-07-06', 'running', 1, 34, 5.1, 432], ['2026-07-06', 'gym', 2, 150, 0, 766],
  ['2026-07-27', 'running', 4, 160, 24.2, 2108], ['2026-08-03', 'running', 5, 225, 33.8, 2919], ['2026-08-03', 'cycling', 1, 84, 12.9, 367],
  ['2026-08-10', 'running', 3, 185, 27, 2319], ['2026-08-10', 'cycling', 2, 128, 24.8, 676], ['2026-08-17', 'cycling', 2, 100, 14.7, 745],
  ['2026-08-24', 'gym', 4, 195, 0, 1459], ['2026-08-24', 'running', 1, 40, 5.1, 402], ['2026-08-31', 'running', 3, 196, 25.8, 2197],
  ['2026-09-07', 'running', 5, 209, 29.9, 2438], ['2026-09-07', 'gym', 2, 130, 0, 814], ['2026-09-14', 'running', 4, 183, 26.3, 2228],
  ['2026-09-14', 'walking', 1, 60, 4.3, 318], ['2026-09-21', 'running', 3, 123, 18.4, 1586], ['2026-09-28', 'running', 3, 78, 12.9, 939],
  ['2026-09-28', 'mobility', 1, 55, 0, 266], ['2026-10-05', 'running', 4, 158, 22.5, 1870], ['2026-10-12', 'running', 3, 135, 21.4, 1776],
  ['2026-10-12', 'gym', 1, 46, 0, 326], ['2026-10-19', 'running', 3, 129, 18.2, 1432], ['2026-10-26', 'running', 3, 143, 19.7, 1617],
  ['2026-10-26', 'gym', 1, 54, 0, 374], ['2026-11-02', 'running', 4, 182, 25.2, 1969], ['2026-11-09', 'running', 3, 156, 21.1, 1761],
  ['2026-11-09', 'gym', 1, 83, 0, 619], ['2026-11-16', 'running', 3, 155, 21.9, 1848], ['2026-11-23', 'running', 4, 175, 27.3, 2242]
];

/** Da passare a "cambia": cinque mesi di storia, schede del coach comprese. */
function storiaPiena(d) {
  archivioPieno(d);
  const lun = g => new Date(g + 'T18:00:00+01:00').getTime();
  SETTIMANE.forEach((r, k) => {
    for (let i = 0; i < r[2]; i++) {
      const fc = 128 + (k * 7 + i * 11) % 32, vecchia = r[0] < '2026-08-17';
      const quando = new Date(lun(r[0]) + (i * 2 + (r[1] === 'running' ? 0 : 1)) % 7 * 86400000).toISOString();
      d.completed_workouts.push({ id: 's' + k + '-' + i, user_id: 'u1', workout_id: null, completed_at: quando,
        actual_duration: Math.round(r[3] / r[2]), distance: r[4] ? Math.round(r[4] / r[2] * 10) / 10 : null,
        calories_burned: Math.round(r[5] / r[2]), heart_rate_avg: fc,
        workout_plans: { name: (r[1] === 'running' ? 'Corsa' : 'Seduta') + ' facile', activity_type: r[1], hr_series: vecchia ? null
          : Array.from({ length: 60 }, (_, j) => [j * 30, Math.round(fc - 12 + j / 4 + 8 * Math.sin(j / 5))]) } });
    }
  });
  d.completed_workouts.sort((a, b) => new Date(b.completed_at) - new Date(a.completed_at));
  // Il programma di dicembre: chi e' fatto ha spesso status rimasto da_fare.
  DICEMBRE.filter(r => /Dicembre/.test(r[8])).forEach((r, i) => d.workout_plans.push(p('p' + DICEMBRE.indexOf(r), '2026-12-' + r[0].slice(0, 2),
    { name: r[8], activity_type: r[1], total_duration: r[2] - r[2] % 5, completed: true, status: i % 2 ? 'da_fare' : 'completato', completed_at: '2026-12-' + r[0] + ':00+01:00' })));
}

/** Il sostituto della libreria: abbastanza PostgREST per queste pagine. */
function libreria(d) {
  return `window.supabase = { createClient: function () {
    var D = ${JSON.stringify(d)};
    window.__scritture = [];
    window.__D = D;
    // __auth: { fuori: nessuna sessione, signUp: { data, error }, ... } le risposte dell'accesso.
    var A = D.__auth || {};
    function chiama(nome, v) {
      window.__scritture.push(['auth', nome, v]);
      return Promise.resolve(Object.assign({ data: {}, error: null }, A[nome]));
    }
    function q(tab) {
      var f = [], uno = false, scrive = null, valore = null, campi = '', o = {};
      ['limit','is','not','or','neq'].forEach(function (m) { o[m] = function () { return o; }; });
      ['insert','update','upsert','delete'].forEach(function (m) { o[m] = function (v) { scrive = m; valore = v; campi = JSON.stringify(v || null); window.__scritture.push([tab, m, v || null]); return o; }; });
      // __manca: colonne che il database non ha ancora. __limite: quante righe
      // restituisce al massimo, e allora l'ordine chiesto conta davvero.
      var chieste = '', ordine = null;
      o.select = function (c) { chieste = String(c || ''); return o; };
      o.order = function (c, x) { ordine = ordine || [c, !x || x.ascending !== false]; return o; };
      // Come quello vero: mai piu' di mille righe, e non lo dice.
      var pagina = [0, 999];
      o.range = function (a, b) { pagina = [a, Math.min(b, a + 999)]; return o; };
      o.eq = function (c, v) { f.push(function (r) { return r[c] === undefined || r[c] === v; }); return o; };
      o.in = function (c, v) { f.push(function (r) { return v.indexOf(r[c]) !== -1; }); return o; };
      o.gte = function (c, v) { f.push(function (r) { return !r[c] || String(r[c]) >= String(v).slice(0, 10); }); return o; };
      o.lte = function (c, v) { f.push(function (r) { return !r[c] || String(r[c]).slice(0, 10) <= String(v).slice(0, 10); }); return o; };
      o.gt = o.gte; o.lt = o.lte;
      o.single = o.maybeSingle = function () { uno = true; return o; };
      o.then = function (ok, ko) {
        var r = scrive && scrive !== 'update' ? [] : (D[tab] || []).filter(function (x) { return f.every(function (g) { return g(x); }); });
        // __guasto: tabelle che non si riescono a leggere (permessi, rete).
        if ((D.__guasto || []).indexOf(tab) !== -1) return Promise.resolve({ data: null, error: { code: '42501', message: 'permission denied for table ' + tab } }).then(ok, ko);
        var manca = (D.__manca || []).filter(function (c) { return chieste.indexOf(c) !== -1 || campi.indexOf('"' + c + '"') !== -1; })[0];
        if (manca) return Promise.resolve({ data: null, error: { code: '42703', message: 'column ' + tab + '.' + manca + ' does not exist' } }).then(ok, ko);
        if (D.__limite) {
          if (ordine) r.sort(function (a, b) { return String(a[ordine[0]]).localeCompare(String(b[ordine[0]])) * (ordine[1] ? 1 : -1); });
          r = r.slice(0, D.__limite);
        }
        // __rifiuta: [tabella, n] la n-esima scrittura su quella tabella fallisce.
        if (scrive && D.__rifiuta && D.__rifiuta[0] === tab && !--D.__rifiuta[1]) return Promise.resolve({ data: null, error: { code: '23514', message: 'scrittura rifiutata' } }).then(ok, ko);
        // __vivo: le scritture restano, come in un database vero. __base: i
        // valori che il database mette da se' in una riga nuova, per tabella.
        if (scrive && D.__vivo) {
          D[tab] = D[tab] || [];
          if (scrive === 'insert') {
            r = [].concat(valore).map(function (x) { return Object.assign({ id: crypto.randomUUID(), created_at: new Date().toISOString() }, (D.__base || {})[tab], x); });
            D[tab] = D[tab].concat(r);
          } else if (scrive === 'update') r.forEach(function (x) { Object.assign(x, valore); });
          else if (scrive === 'delete') D[tab] = D[tab].filter(function (x) { return !f.every(function (g) { return g(x); }); });
        }
        // Copie, come dalla rete: chi legge non deve vedere le righe cambiare da sole.
        if (D.__vivo) r = JSON.parse(JSON.stringify(r));
        r = r.slice(pagina[0], pagina[1] + 1);
        return Promise.resolve({ data: uno ? (r[0] || null) : r, error: null }).then(ok, ko);
      };
      return o;
    }
    var canale = { on: function () { return canale; }, subscribe: function () { return canale; }, unsubscribe: function () {} };
    return { from: q, channel: function () { return canale; }, removeChannel: function () {},
      auth: { getSession: function () { return A.fuori ? Promise.resolve({ data: { session: null }, error: null }) : Promise.resolve({ data: { session: { access_token: 't', user: { id: 'u1', email: 'prova@example.com', created_at: '2026-05-10T08:00:00Z' } } }, error: null }); },
              updateUser: function (v) { return chiama('updateUser', v); },
              signInWithPassword: function (v) { return chiama('signInWithPassword', v); }, signUp: function (v) { return chiama('signUp', v); },
              resend: function (v) { return chiama('resend', v); }, resetPasswordForEmail: function (v, x) { return chiama('resetPasswordForEmail', [v, x]); },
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

module.exports = { ADESSO, dati, archivioPieno, storiaPiena, servi, apri };

#!/usr/bin/env node
/**
 * test-esporta.js — le sedute per Excel e la copia completa
 *
 * Il CSV si rilegge con un lettore scritto qui, non cercando pezzi di
 * testo: quello che conta e' cosa finisce in quale casella. Poi si scarica
 * davvero dalla pagina e si aprono i file.
 *
 * Uso:  node scripts/test-esporta.js
 */
'use strict';
process.env.TZ = 'Europe/Rome';
const fs = require('fs');
const E = require('../public/js/esporta.js');
const Finto = require('./finto-supabase.js');

let pass = 0, fail = 0;
function check(nome, avuto, atteso) {
  const a = JSON.stringify(avuto), e = JSON.stringify(atteso);
  if (a === e) { pass++; console.log('  ok   ' + nome); }
  else { fail++; console.error('  FAIL ' + nome + '\n       atteso ' + e + '\n       avuto  ' + a); }
}
/** Un lettore di CSV col punto e virgola, virgolette comprese. */
function leggi(t) {
  const out = [[]]; let v = '', dentro = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (dentro) { if (c === '"') { if (t[i + 1] === '"') { v += '"'; i++; } else dentro = false; } else v += c; }
    else if (c === '"') dentro = true;
    else if (c === ';') { out[out.length - 1].push(v); v = ''; }
    else if (c === '\r' && t[i + 1] === '\n') { out[out.length - 1].push(v); v = ''; out.push([]); i++; }
    else v += c;
  }
  out.pop();
  return out;
}

console.log('\n— le sedute per Excel —');
const c = (quando, scheda, altro) => Object.assign({ completed_at: quando, workout_plans: scheda }, altro);
const testo = E.csv([
  c('2026-12-20T07:44:00Z', { name: 'Corsa lunga; "piano"', activity_type: 'running', max_heart_rate: 152, temperature: 9.5 }, { actual_duration: 70, distance: 11.62, heart_rate_avg: 137, calories_burned: 807, perceived_difficulty: 'facile', notes: 'Prima riga\nseconda' }),
  c('2026-12-15T23:30:00Z', { name: 'Mobilità', activity_type: 'mobility' }, { actual_duration: 0, notes: '- anche\n- caviglie' }),
  c('2026-12-16T17:00:00Z', null, { distance: '5.3', notes: '=SOMMA(A1:A9)' })]);
const r = leggi(testo.slice(1));
check('comincia dicendo che e UTF-8, e una riga per seduta', [testo.charCodeAt(0), r.length, r.map(x => x.length)], [0xFEFF, 4, [13, 13, 13, 13]]);
check('dalla piu vecchia, con l ora di qui: le 23:30 di Greenwich sono il giorno dopo', r.slice(1).map(x => x[0] + ' ' + x[1]), ['16/12/2026 00:30', '16/12/2026 18:00', '20/12/2026 08:44']);
check('una riga intera, con la virgola nei decimali', r[3], ['20/12/2026', '08:44', 'Corsa', 'Corsa lunga; "piano"', '70', '11,62', '6:01', '137', '152', '807', 'facile', '9,5', 'Prima riga\nseconda']);
check('quello che manca resta vuoto, uno zero resta zero', [r[1][4], r[1][5], r[2][3], r[2][4]], ['0', '', '', '']);
check('un testo non diventa una formula', [r[1][12], r[2][12]], ["'- anche\n- caviglie", "'=SOMMA(A1:A9)"]);

(async function () {
  let chromium;
  try { ({ chromium } = require('playwright')); }
  catch (e) { console.log('\n  --   Playwright non installato: la prova nel browser si salta.'); return; }
  const server = await Finto.servi(), porta = server.address().port, browser = await chromium.launch();
  const apri = cambia => Finto.apri(browser, porta, 'profile.html', { cambia: d => { Finto.storiaPiena(d); if (cambia) cambia(d); } });
  const esito = q => q.locator('#esportaEsito').innerText();
  const prendi = async (q, id) => { const [f] = await Promise.all([q.waitForEvent('download', { timeout: 5000 }), q.click(id)]); return [f.suggestedFilename(), fs.readFileSync(await f.path(), 'utf8')]; };
  const d = Finto.dati(Finto.storiaPiena);

  console.log('\n— dalla pagina —');
  const p = await apri();
  const [nome, file] = await prendi(p, '#esportaCsv');
  check('si scarica col giorno nel nome', nome, 'vortex-stride-sedute-2026-12-23.csv');
  check('con dentro tutte le sedute', [leggi(file.slice(1)).length - 1, await esito(p)], [d.completed_workouts.length, 'Scaricate ' + d.completed_workouts.length + ' sedute.']);
  const [nomeJ, fileJ] = await prendi(p, '#esportaJson'), j = JSON.parse(fileJ);
  check('la copia completa si riapre, e ha tutto', [nomeJ, Object.keys(j.dati).filter(k => d[k]).map(k => k + ' ' + j.dati[k].length)],
    ['vortex-stride-copia-2026-12-23.json', ['profiles', 'workout_plans', 'completed_workouts', 'body_measurements', 'daily_metrics', 'specific_goals'].map(k => k + ' ' + d[k].length)]);
  check('tracciati compresi', j.dati.workout_plans.find(x => x.id === 'a21').hr_series.length, 180);
  check('nessuna chiave di accesso nel file', /access_token|refresh_token|password/i.test(fileJ), false);

  console.log('\n— quando non va —');
  const mille = d => { const una = d.completed_workouts[0]; d.completed_workouts = Array.from({ length: 2300 }, (_, i) => Object.assign({}, una, { id: 'n' + i })); };
  const [tante, rotta, vuota, senza] = await Promise.all([apri(mille), apri(), apri(d => { d.completed_workouts = []; }), apri()]);
  const [, grande] = await prendi(tante, '#esportaCsv');
  check('oltre mille righe non se ne perde nessuna', leggi(grande.slice(1)).length - 1, 2300);
  const guasta = (tab, err) => [`(() => { const c = window.supabaseClient, v = c.from.bind(c); c.from = t => { if (t !== '${tab}') return v(t); const o = v(t); o.then = (ok, ko) => Promise.resolve({ data: null, error: ${JSON.stringify(err)} }).then(ok, ko); return o; }; })()`][0];
  await rotta.evaluate(guasta('daily_metrics', { code: '42501', message: 'permission denied' }));
  let scaricato = 0; rotta.on('download', () => scaricato++);
  await rotta.click('#esportaJson'); await rotta.waitForTimeout(300);
  check('una lettura fallita: niente copia a meta, e si dice cosa', [scaricato, await esito(rotta), await rotta.isDisabled('#esportaJson')], [0, 'Non scaricato: non sono riuscito a leggere i dati del risveglio. Riprova.', false]);
  await senza.evaluate(guasta('exercise_sets', { code: 'PGRST205', message: "Could not find the table 'public.exercise_sets' in the schema cache" }));
  const [, f2] = await prendi(senza, '#esportaJson');
  check('una tabella mai creata non ferma la copia, e resta scritto', JSON.parse(f2).tabelleAssenti, ['exercise_sets']);
  await vuota.click('#esportaCsv'); await vuota.waitForTimeout(150);
  check('senza sedute lo si dice', await esito(vuota), 'Non ci sono ancora sedute da scaricare.');
  check('nessun errore', [p, tante, rotta, vuota, senza].flatMap(x => x.errori), []);

  await browser.close(); server.close();
})().catch(e => { fail++; console.error('  FAIL ' + e.stack); }).then(() => {
  console.log('\n' + (fail ? '  ' + fail + ' FALLITI su ' + (pass + fail) + '.' : '  Tutti i ' + pass + ' controlli dell esportazione superati.'));
  process.exit(fail ? 1 : 0);
});

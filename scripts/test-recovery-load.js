#!/usr/bin/env node
/**
 * test-recovery-load.js
 *
 * Test in Node del peso che una sessione ha sul recupero
 * (sessionLoad in fase3-features.js).
 *
 * PERCHÉ ESISTE
 * Questo coefficiente decide quante ore di recupero vengono mostrate. Un
 * errore non produce eccezioni: produce numeri credibili e sbagliati, e
 * l'utente si allena su quelli.
 *
 * Il caso che ha motivato il cambiamento è reale. Una corsa di 52 minuti
 * con 12% Z1, 38% Z2, 45% Z3 e 5% Z4 aveva FC media 141, che cade in Z2:
 * il calcolo sulla media le assegnava il coefficiente del fondo lento
 * (0,7) e stimava 54 ore di recupero per le gambe. Pesando sul tracciato
 * il coefficiente sale a 0,85 e le ore a 66. Dodici ore di differenza per
 * la stessa identica sessione.
 *
 * Uso:  node scripts/test-recovery-load.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const fakeEl = () => ({
  id: '', textContent: '', innerHTML: '', style: {}, appendChild() {},
  addEventListener() {}, querySelector() { return null; },
  querySelectorAll() { return []; }, remove() {}, classList: { add() {}, remove() {} }
});
global.document = {
  getElementById: () => null, createElement: fakeEl,
  head: { appendChild() {} }, body: { appendChild() {}, contains: () => false },
  addEventListener() {}, removeEventListener() {},
  querySelector: () => null, querySelectorAll: () => []
};
global.window = {};
// In Node 22 `navigator` è un global in sola lettura: si passa come
// parametro invece di assegnarlo. setInterval/setTimeout vengono
// neutralizzati perché fase3-features avvia il polling di supabaseClient
// al caricamento, e in un test terrebbe vivo il processo.
const fakeNavigator = { serviceWorker: undefined, onLine: true };
const noop = () => 0;

for (const f of ['hr-model.js', 'fase3-features.js']) {
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', f), 'utf8');
  new Function('window', 'document', 'navigator', 'setInterval', 'clearInterval', 'setTimeout', src)(
    global.window, global.document, fakeNavigator, noop, noop, noop);
}
const H = global.window.HrModel;
const R = global.window.RecoveryModel._internals;

const HR = { maxHr: 180, restHr: 53, maxIsMeasured: true };

let pass = 0, fail = 0;
function check(name, actual, expected) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.error('  FAIL ' + name + '\n       atteso ' + e + '\n       avuto  ' + a); }
}
function checkTrue(name, cond) { check(name, !!cond, true); }
function near(name, actual, expected, tol) {
  const ok = Math.abs(actual - expected) <= tol;
  if (ok) { pass++; console.log('  ok   ' + name + ' (' + Math.round(actual * 100) / 100 + ')'); }
  else { fail++; console.error('  FAIL ' + name + '\n       atteso ' + expected + ' ±' + tol + '\n       avuto  ' + actual); }
}

function seg(start, seconds, bpm) {
  const out = [];
  for (let i = 0; i < seconds; i++) out.push([start + i, bpm]);
  return out;
}

// La corsa reale: 52 minuti, distribuzione 12/38/45/5.
const realRun = [].concat(
  seg(0, 387, 120), seg(387, 1178, 136), seg(1565, 1402, 149), seg(2967, 170, 160));

console.log('\n— la sessione reale: media contro tracciato —');
const avgBpm = Math.round(realRun.reduce((s, p) => s + p[1], 0) / realRun.length);
check('la FC media cade in Z2', H.zoneOf(avgBpm, HR.maxHr, HR.restHr), 2);

const withAvg = R.sessionLoad(
  { heart_rate_avg: avgBpm, actual_duration: 52, workout_plans: {} }, HR);
const withSeries = R.sessionLoad(
  { heart_rate_avg: avgBpm, actual_duration: 52, workout_plans: { hr_series: realRun } }, HR);

check('senza tracciato usa la media',  withAvg.fromSeries, false);
check('con tracciato lo dichiara',     withSeries.fromSeries, true);
checkTrue('il tracciato pesa di più',  withSeries.factor > withAvg.factor);

// 72 ore di riferimento per le gambe.
const oreAvg = 72 * withAvg.factor;
const oreSer = 72 * withSeries.factor;
near('ore stimate con la media',     oreAvg, 54, 3);
near('ore stimate col tracciato',    oreSer, 66, 3);
checkTrue('la differenza supera le 10 ore', oreSer - oreAvg > 10);

console.log('\n— la zona mostrata è quella dominante, non quella della media —');
check('dominante = Z3', withSeries.zone, 3);
check('dalla media   = Z2', withAvg.zone, 2);

console.log('\n— coerenza dei coefficienti —');
// Una sessione tutta in una zona deve dare esattamente il coefficiente
// di quella zona: se così non fosse, la media pesata sarebbe sbagliata.
[1, 2, 3, 4, 5].forEach(z => {
  const b = H.bounds(HR.maxHr, HR.restHr)[z - 1];
  const bpm = Math.round((b.lo + b.hi) / 2);
  const pure = R.sessionLoad(
    { heart_rate_avg: bpm, actual_duration: 45,
      workout_plans: { hr_series: seg(0, 1800, bpm) } }, HR);
  // durata 45 min = fattore 1, quindi il fattore finale è quello di zona
  near('tutto in Z' + z + ' -> coefficiente ' + R.ZONE_LOAD[z], pure.factor, R.ZONE_LOAD[z], 0.02);
});

console.log('\n— un intervallato non è un fondo lento —');
// Stessa FC media, distribuzioni opposte: 30 min tutti a 141 contro
// 15 min in Z1 e 15 in Z4. La media non li distingue, il tracciato sì.
const steady   = seg(0, 1800, 141);
const interval = [].concat(seg(0, 900, 120), seg(900, 900, 162));
const mSteady   = Math.round(steady.reduce((s, p) => s + p[1], 0) / steady.length);
const mInterval = Math.round(interval.reduce((s, p) => s + p[1], 0) / interval.length);
check('le due medie sono quasi uguali', Math.abs(mSteady - mInterval) <= 2, true);

const lSteady = R.sessionLoad(
  { heart_rate_avg: mSteady, actual_duration: 30, workout_plans: { hr_series: steady } }, HR);
const lInterval = R.sessionLoad(
  { heart_rate_avg: mInterval, actual_duration: 30, workout_plans: { hr_series: interval } }, HR);
checkTrue('ma l intervallato pesa di più', lInterval.factor > lSteady.factor);

console.log('\n— ripieghi —');
const noHr = R.sessionLoad({ heart_rate_avg: null, actual_duration: 45, workout_plans: {} }, HR);
check('senza FC coefficiente neutro', noHr.factor, 1);
check('e lo dichiara',                noHr.hasHr, false);

const noProfile = R.sessionLoad(
  { heart_rate_avg: 150, actual_duration: 45, workout_plans: { hr_series: realRun } }, null);
check('senza profilo FC nessuna zona', noProfile.zone, null);
check('e nessun tracciato usato',      noProfile.fromSeries, false);

const badSeries = R.sessionLoad(
  { heart_rate_avg: 141, actual_duration: 45, workout_plans: { hr_series: [[0, 130]] } }, HR);
check('serie di un solo punto ignorata', badSeries.fromSeries, false);

console.log('\n— il fattore resta entro limiti sensati —');
const veryLong = R.sessionLoad(
  { heart_rate_avg: 175, actual_duration: 600,
    workout_plans: { hr_series: seg(0, 36000, 175) } }, HR);
checkTrue('mai oltre 2', veryLong.factor <= 2);
const veryShort = R.sessionLoad(
  { heart_rate_avg: 118, actual_duration: 5,
    workout_plans: { hr_series: seg(0, 300, 118) } }, HR);
checkTrue('mai sotto 0,4', veryShort.factor >= 0.4);

// ─── LA FATICA SI SOMMA ───────────────────────────────────────────────
//
// IL CASO VERO, del 9 dicembre 2026. Tre corse in quarantaquattro
// minuti: Z1/Z2 alle 14:35, 3×800 VO2max alle 14:52 (68% del tempo in
// Z4-Z5) e dieci minuti alle 15:19.
//
// Contando solo l'ultima sessione, la VO2max spariva dal calcolo — e
// siccome la corsetta finale pesa MENO, le ore di recupero previste
// scendevano da 68,7 a 53,7. A ventiquattr'ore il pannello mostrava 45%
// invece di 36%: l'allenamento in più ALZAVA il recupero.
//
// Il controllo che conta e' l'ultimo di questa sezione: aggiungere un
// allenamento non puo' MAI far salire il recupero.

function oreFa(h) { return new Date(Date.now() - h * 3600000).toISOString(); }
function corsa(oreFaIniziata, minuti, bpm) {
  return { completed_at: oreFa(oreFaIniziata), actual_duration: minuti,
           heart_rate_avg: bpm,
           workout_plans: { name: 'Corsa', objective: '', activity_type: 'running' } };
}
function gambe(lista) {
  return R.calcRecoveryStatus(lista, HR).find(r => r.id === 'gambe');
}

console.log('\n— le sessioni ravvicinate sono UNA uscita —');
// Con maxHr 180 e riposo 53 (Karvonen): <129 Z1, <142 Z2, <155 Z3,
// <167 Z4, oltre Z5.
const DURA   = corsa(24.45, 20, 160); // Z4 → 1,4, come la VO2max vera
const LEGGERA = corsa(24.00, 10, 135); // Z2 → 0,7, la corsetta dopo

const uscite = R.raggruppaUscite([
  { ts: Date.now() - 24.45 * 3600000, minuti: 20, zoneFactor: 1.4, zone: 4 },
  { ts: Date.now() - 24.00 * 3600000, minuti: 10, zoneFactor: 0.7, zone: 2 }
]);
check('due corse a sette minuti di distanza fanno una uscita', uscite.length, 1);
check('con la durata SOMMATA', uscite[0].minuti, 30);
near('e l intensita media pesata sulla durata',
     R.caricoUscita(uscite[0]).zoneFactor, (1.4 * 20 + 0.7 * 10) / 30, 0.001);
checkTrue('la durata si somma PRIMA della crescita sotto-lineare',
  R.caricoUscita(uscite[0]).factor > 1.4 * R.durationFactor(20) * 0.5);

const lontane = R.raggruppaUscite([
  { ts: Date.now() - 48 * 3600000, minuti: 30, zoneFactor: 1.0, zone: 3 },
  { ts: Date.now() - 24 * 3600000, minuti: 30, zoneFactor: 1.0, zone: 3 }
]);
check('a ventiquattro ore di distanza restano due uscite', lontane.length, 2);
check('la soglia e di un ora', R.BOUT_GAP_MIN, 60);

console.log('\n— il recupero e cento meno la fatica che resta —');
const solaDura = gambe([DURA]);
const entrambe = gambe([DURA, LEGGERA]);
const soloLeggera = gambe([LEGGERA]);

checkTrue('una sola uscita da ancora una percentuale sensata',
  solaDura.pct > 0 && solaDura.pct < 100);
checkTrue('e la formula di prima: ore trascorse su ore necessarie',
  Math.abs(solaDura.pct - Math.round(solaDura.hoursAgo / solaDura.hoursNeeded * 100)) <= 1);

// QUESTO E' IL CONTROLLO CHE PRIMA FALLIVA.
checkTrue('AGGIUNGERE un allenamento non alza MAI il recupero',
  entrambe.pct <= solaDura.pct,
  'prima la corsetta finale cancellava la VO2max e portava 36% a 45%');
checkTrue('e la VO2max continua a pesare, invece di sparire',
  entrambe.pct < soloLeggera.pct,
  'contava solo l ultima: la seduta piu dura della settimana era ignorata');
checkTrue('le due sessioni risultano una uscita sola',
  entrambe.uscite === 1 && entrambe.sessioni === 2,
  'sommarle come due stimoli distinti sarebbe l errore opposto');

console.log('\n— uscite di giorni diversi si sommano —');
const ieri   = corsa(24, 45, 150);
const avanti = corsa(60, 45, 150);
const unaSola = gambe([ieri]);
const dueGiorni = gambe([ieri, avanti]);
check('restano due uscite', dueGiorni.uscite, 2);
checkTrue('e la piu vecchia pesa ancora', dueGiorni.pct < unaSola.pct);
checkTrue('ma meno della recente',
  (unaSola.pct - dueGiorni.pct) < unaSola.pct,
  'il residuo si esaurisce col tempo, non resta intero');

console.log('\n— i limiti —');
const tante = gambe([corsa(1, 90, 165), corsa(30, 90, 165), corsa(50, 90, 165)]);
checkTrue('con molta fatica accumulata non si scende sotto zero', tante.pct >= 0);
check('e lo stato e "stanco"', tante.state, 'fatigued');
const maiAllenato = R.calcRecoveryStatus([corsa(10, 30, 140)], HR)
  .find(r => r.id === 'petto');
check('un muscolo mai allenato resta riposato', maiAllenato.state, 'rested');
check('e non mostra una percentuale', maiAllenato.hoursAgo, null);
// Il residuo non puo' andare SOTTO zero. Senza questo limite, un
// allenamento ormai smaltito non peserebbe zero: peserebbe in negativo,
// cioe' regalerebbe recupero agli altri, e piu' e' vecchio piu' ne
// regalerebbe. Allenarsi sette giorni fa ti farebbe risultare fresco
// oggi.
const vecchia = corsa(150, 10, 120);  // leggera e lontanissima: gia smaltita
const recente = corsa(6, 60, 160);    // dura e vicina
checkTrue('un allenamento gia smaltito non REGALA recupero',
  gambe([recente, vecchia]).pct <= gambe([recente]).pct,
  'un residuo negativo cancellerebbe la fatica di quelli recenti');

const futuro = gambe([corsa(-5, 45, 150)]);
checkTrue('un orario nel futuro non crea fatica inesistente',
  futuro.pct >= 0 && futuro.pct <= 100,
  'un residuo maggiore di uno sarebbe fatica che non e mai stata fatta');
const vuoto = R.calcRecoveryStatus([], HR);
check('senza allenamenti sono tutti riposati',
      vuoto.every(r => r.state === 'rested'), true);
check('e il conteggio resta a zero', vuoto.coverage.total, 0);

// ─── QUALI MUSCOLI, DAL TESTO DELLA SCHEDA ────────────────────────────
//
// IL CASO VERO, la seduta dell'8 dicembre 2026. Il vecchio confronto
// "la stringa contiene" produceva gambe, braccia, core:
//   gambe   perche' il titolo dice che le gambe erano RISPARMIATE;
//   braccia perche' "arm" sta dentro risp-ARM-iate;
//   schiena MAI, benche' la seduta fosse trazioni e rematore.
// Tre errori su una sessione sola.

const FORZA_8DIC = { workout_plans: {
  activity_type: 'gym',
  name: '8 Dicembre – Forza in casa: parte alta, core e trazioni ' +
        '(si ripete la scheda, gambe risparmiate)',
  objective: "Ripetere la scheda dell'1/12, come hai chiesto. Le tenute da 15\" " +
             'ci sono ma vanno pulite, gli scapular vanno migliorati e le ' +
             'negative calano da 5" a 4".',
  main_phase: 'BLOCCO A – TRAZIONI A SERIE (recupero 2\'). 1) Scapular pull-up ' +
              '3 x 6, tenuta 2" in basso con le spalle. Gomiti sempre tesi. ' +
              '2) Tenuta in alto 3 x 12-15". 3) Negative 3 x 3 in 5". ' +
              'BLOCCO B – circuito: rematore con manubrio 12-15 kg 10 per lato ' +
              '(schiena piatta, gomito verso il fianco); push-up 8-12 ' +
              '(corpo in linea); dip alle parallele 5-8 (spalle basse, ' +
              'gambe ferme).' } };

console.log('\n— i muscoli si leggono dagli esercizi, non dalle parole —');
const m8 = R.musclesFromWorkout(FORZA_8DIC).sort();
checkTrue('la SCHIENA c e: trazioni, scapular, rematore',
  m8.indexOf('schiena') !== -1,
  'prima mancava, ed era il muscolo principale della seduta');
checkTrue('il PETTO c e: push-up e dip',  m8.indexOf('petto') !== -1);
checkTrue('il CORE c e: lo dice il titolo', m8.indexOf('core') !== -1);
checkTrue('le GAMBE no: il titolo dice che erano risparmiate',
  m8.indexOf('gambe') === -1,
  'una scheda che dichiara di EVITARLE le registrava come allenate');

console.log('\n— le due trappole, una per verso —');
check('"arm" non si trova dentro "risparmiate"',
      R.normalizzaTesto('gambe risparmiate').indexOf(' arm'), -1);
// E il confronto deve cercarlo a INIZIO PAROLA: una seduta che nomina
// "risparmiate" ma non tocca le braccia non deve risultare di braccia.
// Un prefisso cercato in mezzo a una parola: "tirate" (alzate/tirate,
// spalle) sta dentro "ritirate", che in una scheda ci finisce davvero.
check('un prefisso non si fa trovare in mezzo a una parola',
      R.musclesFromWorkout({ workout_plans: { activity_type: 'gym',
        name: 'Core', objective: '',
        main_phase: 'plank 3 x 40" — le scapole non vanno ritirate' } }).sort(),
      ['core']);
check('una seduta con "risparmiate" e senza esercizi di braccia non le registra',
      R.musclesFromWorkout({ workout_plans: { activity_type: 'gym',
        name: 'Forza: gambe risparmiate', objective: '',
        main_phase: 'plank 3 x 40" e crunch 3 x 15' } }).sort(),
      ['core']);
checkTrue('e nemmeno "leg" dentro "leggera"',
  R.musclesFromWorkout({ workout_plans: { activity_type: 'gym',
    name: 'Seduta leggera', objective: '',
    main_phase: 'curl con manubri e plank' } }).indexOf('gambe') === -1,
  'e la ragione per cui le parole corte si cercano INTERE');
checkTrue('"gambe ferme" nel corpo della scheda e una indicazione tecnica',
  R.musclesFromWorkout({ workout_plans: { activity_type: 'gym',
    name: 'Trazioni', objective: '',
    main_phase: 'dip alle parallele (spalle basse, gambe ferme)' } })
    .indexOf('gambe') === -1,
  'nel corpo le parole anatomiche sono quasi sempre correzioni di postura');
checkTrue('ma "gambe" nel TITOLO e una dichiarazione, e vale',
  R.musclesFromWorkout({ workout_plans: { activity_type: 'gym',
    name: 'Forza gambe', objective: '', main_phase: 'tre blocchi' } })
    .indexOf('gambe') !== -1);

console.log('\n— le negazioni —');
checkTrue('"senza gambe" nega',   R.negata(R.normalizzaTesto('oggi senza gambe'), 'gambe'));
checkTrue('"niente braccia" nega', R.negata(R.normalizzaTesto('niente braccia'), 'braccia'));
checkTrue('"gambe risparmiate" nega',
  R.negata(R.normalizzaTesto('gambe risparmiate'), 'gambe'));
check('"forza gambe" NON nega', R.negata(R.normalizzaTesto('forza gambe'), 'gambe'), false);
check('e se compare due volte, una sola non negata basta',
      R.negata(R.normalizzaTesto('gambe risparmiate ma poi squat gambe pesanti'), 'gambe'),
      false);

console.log('\n— quello che gia funzionava non cambia —');
check('una corsa resta gambe e core',
      R.musclesFromWorkout({ workout_plans: { activity_type: 'running' } }).sort(),
      ['core', 'gambe']);
check('una seduta senza niente di riconoscibile resta completa',
      R.musclesFromWorkout({ workout_plans: { activity_type: 'gym',
        name: 'Allenamento', objective: '', main_phase: 'come da programma' } }).length,
      6);
check('lo yoga resta core e schiena',
      R.musclesFromWorkout({ workout_plans: { activity_type: 'yoga' } }).sort(),
      ['core', 'schiena']);
checkTrue('e il corpo della scheda viene chiesto al database',
  fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'fase3-features.js'), 'utf8')
    .indexOf('workout_plans(name, objective, main_phase, activity_type') !== -1,
  'senza, gli esercizi non arriverebbero mai al calcolo');

console.log('\n' + (fail === 0
  ? `  Tutti i ${pass} controlli del peso sul recupero superati.`
  : `  ${fail} FALLITI su ${pass + fail}.`));
process.exit(fail === 0 ? 0 : 1);

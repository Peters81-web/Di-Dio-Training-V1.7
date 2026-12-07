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
 * 5. SI DICE COSA NON ARRIVA. Da questa strada non viene la traccia GPS:
 *    tacerlo farebbe cercare una mappa che non ci sara'.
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
const CSS  = fs.readFileSync(p('public', 'css', 'dashboard-enhanced.css'), 'utf8');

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

const srv = new Function(
  bodyOf(SRC, 'garminKm') + bodyOf(SRC, 'garminDaAttivita') + bodyOf(SRC, 'garminIstante') +
  'return { garminKm, garminDaAttivita, garminIstante };')();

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
checkTrue('e se il secondo fallisce si torna indietro',
  /completed: false, completed_at: null,\s*\n?\s*garmin_activity_id: null/.test(COMPLETA),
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
  /manca la migrazione 010/.test(COMPLETA));

console.log('\n— si dichiara cosa NON arriva —');
// ATTENZIONE: qui il controllo ovvio NON basta.
//
// La prima versione cercava "traccia GPS" in tutto il file. L'ho rotta
// togliendo la frase dalla finestra ed e' rimasta VERDE: quelle parole
// compaiono anche nel commento in cima, che spiega perche' l'avviso
// serve — e un commento sopravvive proprio alla rimozione del codice che
// descrive. Si guarda il MARKUP, senza commenti.
const CLI_CODICE = senzaCommenti(CLI);
checkTrue('la finestra dice che la mappa non c e',
  /gc-avviso[\s\S]{0,400}?traccia GPS/.test(CLI_CODICE),
  'tacerlo farebbe cercare una mappa che non ci sara');
checkTrue('e indirizza a "Da file" per averla',
  /gc-avviso[\s\S]{0,500}?Da file/.test(CLI_CODICE));
checkTrue('e il riquadro delle zone pure', /serve ancora il file/.test(HR));
checkTrue('"Da file" non e stato toccato',
  /completeFromFile\('\$\{workout\.id\}'\)/.test(DASH),
  'resta la strada per le uscite di cui vuoi la mappa');

console.log('\n— scelta a mano, non indovinata —');
checkTrue('si chiede l elenco di UN giorno',
  /\/api\/garmin\/activities\?date=/.test(CLI));
checkTrue('filtrato sul giorno LOCALE',
  /inizioLocale \|\| ''\)\.slice\(0, 10\) === giorno/.test(ELENCO),
  'una corsa delle 00:30 appartiene alla notte di chi l ha fatta');
checkTrue('ed e l utente a scegliere quale',
  /data-id="/.test(CLI) && /completa\(b\.dataset\.id/.test(CLI),
  'un abbinamento sbagliato finisce nello storico e falsa tutto il resto');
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
checkTrue('il pulsante c e nella card e nel dettaglio',
  (DASH.match(/completeFromGarmin\('\$\{workout\.id\}'\)/g) || []).length === 2);
checkTrue('lo script e caricato DOPO dashboard.js',
  HTML.indexOf('/js/garmin-complete.js') > HTML.indexOf('/js/dashboard.js'),
  'usa window.findWorkout e window.dashboardRefresh, esposti da li');
checkTrue('che infatti li espone',
  /window\.findWorkout = function/.test(DASH) && /window\.dashboardRefresh = function/.test(DASH));
checkTrue('la finestra scorre con piu attivita',
  /\.gc-body \{[^}]*min-height: 0/.test(CSS),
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

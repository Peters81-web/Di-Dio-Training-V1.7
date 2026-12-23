#!/usr/bin/env node
/**
 * test-oggi.js — la pagina Oggi
 *
 * Prima le decisioni (oggi.js), sui nomi e sui testi veri delle schede.
 * Poi la pagina vera in un browser, con un database finto: si preme e si
 * guarda cosa succede. La seconda parte si salta dove manca Playwright.
 *
 * Uso:  node scripts/test-oggi.js
 */
'use strict';
globalThis.PlanDays = require('../public/js/plan-days.js');
const O = require('../public/js/oggi.js');
const S = require('../public/js/sagoma.js');
const Finto = require('./finto-supabase.js');

let pass = 0, fail = 0;
function check(nome, avuto, atteso) {
  const a = JSON.stringify(avuto), e = JSON.stringify(atteso);
  if (a === e) { pass++; console.log('  ok   ' + nome); }
  else { fail++; console.error('  FAIL ' + nome + '\n       atteso ' + e + '\n       avuto  ' + a); }
}
const piano = Finto.dati().workout_plans, di = id => piano.find(x => x.id === id);
const OGGI = '2026-12-23';
const nome = n => { const t = O.titolo({ name: n }); return (t.titolo + (t.sotto ? ' | ' + t.sotto : '')).replace(/\u00A0/g, ' '); };

console.log('\n— il titolo, dai nomi veri —');
[["23 Dicembre – Corsa qualità: soglia 3 x 6' (5:30-5:35/km, su strada)", 'Soglia 3 × 6′'],
 ['22 Dicembre – Forza in casa: parte alta, core e trazioni (negative 3 x 4, gambe risparmiate)', 'Forza in casa | Parte alta, core e trazioni'],
 ["24 Dicembre – Corsa facile Z1 su tapis roulant (30') + polpacci, equilibrio e scapole", 'Corsa facile Z1 su tapis roulant | Polpacci, equilibrio e scapole'],
 ['8 Settembre – Allenamento in casa – Forza total body', 'Forza total body'],
 ['29 Novembre – GARA: Sinis Run 10 km (Cabras–Torregrande–Cabras, ore 9:00)', 'Sinis Run 10 km | Gara'],
 ['Corsa — 9 ago 2026 · 06:15 (mattina)', 'Corsa | alle 06:15'],
 ['Pesi', 'Pesi'], ['', 'Allenamento']
].forEach(([n, a]) => check(a, nome(n), a));
check('«3 × 6′» non va a capo a meta', /3\u00A0×\u00A06′/.test(O.titolo({ name: "soglia 3 x 6'" }).titolo), true);

console.log('\n— i numeri della seduta —');
const voci = v => v.map(x => x.valore + ' ' + x.etichetta);
check('soglia: passo, durata, tetto', voci(O.dati(di('a23'))), ['5:30–5:35 passo al km', '48′ in tutto', '166 tetto, bpm']);
check('forza: gli esercizi si contano', voci(O.dati(di('a22'))), ['45′ in tutto', '3 esercizi']);
check('senza numeri non se ne inventano', voci(O.dati({ activity_type: 'running', main_phase: 'corri' })), []);
check('fatta: distanza, tempo, passo vero, battito',
  voci(O.datiFatti({ activity_type: 'running' }, { actual_duration: 50, distance: 8.13, heart_rate_avg: 151 })),
  ['8,13 chilometri', '50′ in tutto', '6:09 passo al km', '151 battiti in media']);
check('la didascalia sotto la sagoma', S.didascalia(S.daScheda(di('a23')).blocchi), { prima: '21′ facili', centro: '3 × 6′, recupero 2′', dopo: '10′ facili' });
const ai = (main, altro) => S.daScheda(Object.assign({ name: 'x', activity_type: 'running', total_duration: 40, main_phase: main }, altro));
check('il coach dell app scrive "min" e i pallini: stessa forma', ai('- **5 x 3 min** in Z4, recupero 90 s', { warmup: '- 10 min in Z1' }).blocchi.map(x => x.min),
  S.daScheda({ name: 'x', activity_type: 'running', total_duration: 40, warmup: "10' in Z1", main_phase: "5 x 3' in Z4, recupero 90\"" }).blocchi.map(x => x.min));
check('ma "5:00 min/km" e un passo, non una durata', [ai('6 x 800 m a 5:00 min/km, recupero 90 s').blocchi[0].min,
  O.dati({ activity_type: 'running', main_phase: '- 20 min a 5:00 min/km' })[0]], [4, { valore: '5:00', etichetta: 'passo al km' }]);
check('la durata detta e quella scritta', /^48 minuti/.test(S.descrivi(S.daScheda(di('a23')).blocchi, 48)), true);

console.log('\n— le date —');
// In un processo a parte: il fuso si decide all'avvio.
const fuso = require('child_process').execFileSync(process.execPath, ['-e',
  "console.log(require('./public/js/oggi.js').iso(new Date('2026-12-22T23:30:00Z')))"],
  { cwd: require('path').join(__dirname, '..'), env: Object.assign({}, process.env, { TZ: 'Europe/Rome' }) }).toString().trim();
check('a mezzanotte e mezza e gia domani', fuso, '2026-12-23');
check('domani, ieri, la settimana, piu in la',
  ['2026-12-24', '2026-12-22', '2026-12-27', '2027-01-02'].map(g => O.aParole(g, OGGI)),
  ['Domani', 'Ieri', 'Domenica 27', 'Sabato 2 gennaio']);

console.log('\n— ordine e settimana —');
const stati = o => O.settimana(piano, o).map(g => g.stato);
check('la settimana del 23', stati(OGGI), ['fatto', 'indietro', 'da_fare', 'da_fare', 'da_fare', 'riposo', 'da_fare']);
check('di domenica e ancora la stessa settimana', O.settimana(piano, '2026-12-27')[0].iso, '2026-12-21');
check('completed comanda su status', O.stato({ completed: true, status: 'da_fare' }), 'fatto');
check('due nello stesso giorno: prima quella da fare',
  O.diOggi([{ id: 1, scheduled_date: OGGI, completed: true }, { id: 2, scheduled_date: OGGI }], OGGI).map(x => x.id), [2, 1]);
const df = O.daFare(piano.filter(x => O.stato(x) === 'da_fare'), OGGI);
check('le prossime in ordine, le indietro a parte', [df.prossime.map(x => x.id), df.indietro.map(x => x.id)], [['a24', 'a25', 'a27'], ['a22']]);

console.log('\n— la gara —');
const gare = Finto.dati().specific_goals;
check('la mezza, non il girovita con la stessa scadenza', O.garaAParole(O.gara(gare, OGGI)), 'Mezza Maratona di Oristano fra 53 giorni');
check('il giorno prima', O.garaAParole(O.gara(gare, '2027-02-13')), 'Mezza Maratona di Oristano, domani');
check('dopo la gara la riga sparisce', O.garaAParole(O.gara(gare, '2027-02-15')), '');

(async function () {
  let chromium;
  try { ({ chromium } = require('playwright')); }
  catch (e) { console.log('\n  --   Playwright non installato: la prova nel browser si salta.'); return; }
  const server = await Finto.servi(), porta = server.address().port, browser = await chromium.launch();
  const apri = o => Finto.apri(browser, porta, 'dashboard.html', o);
  const testo = (p, s) => p.locator(s).first().innerText().then(t => t.replace(/[\s\u00A0]+/g, ' ').trim());

  console.log('\n— la pagina vera —');
  const p = await apri();
  check('titolo e data', [await testo(p, '#todayBody h1'), await testo(p, '#todayDate'), await testo(p, '#garaVicina')],
    ['Soglia 3 × 6′', 'Mercoledì 23 dicembre', 'Mezza Maratona di Oristano fra 53 giorni']);
  check('la sagoma ha tutti i blocchi', await p.locator('#todayBody .vs-sagoma__b').count(), 14);
  check('la seduta di oggi non e ripetuta sotto', await p.locator('#workout-list [data-id="a23"]').count(), 0);
  check('la prima da fare e domani', await testo(p, '#workout-list .vs-scheda__quando'), 'Domani');
  check('variabilita e sonno in cima', await p.locator('#metricheOggi .dm-chip').count() >= 3, true);
  check('la firma c e', /Realizzato da Di Dio Pietro/.test(await testo(p, '.vs-firma')), true);
  await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  check('e la barra non la copre', await p.evaluate(() =>
    document.querySelector('.vs-firma strong').getBoundingClientRect().bottom < document.querySelector('.vs-barra').getBoundingClientRect().top), true);

  console.log('\n— si preme —');
  await p.evaluate(() => window.scrollTo(0, 0));
  await p.click('#todayBody .vs-btn');
  check('il dettaglio ha tutti i comandi', await p.locator('#workoutDetailsModal .modal-actions button').allInnerTexts(),
    ['Prendi da Garmin', 'Completa da file', 'Completa a mano', 'Modifica', 'Riposo', 'Salta', 'Elimina', 'Chiudi']);
  await p.click('text=Completa a mano');
  check('a mano: il dettaglio si toglie di mezzo', [await p.locator('#workoutDetailsModal').count(), await p.locator('#completeWorkoutModal').isVisible()], [0, true]);
  await p.fill('#distance', '8.13');
  await p.click('#completeWorkoutForm [type=submit]');
  await p.click('.app-confirm-cancel');
  check('completata: la pagina lo dice subito, coi numeri', [await testo(p, '.og-fatto'), /8,13/.test(await testo(p, '#todayBody'))], ['Fatto', true]);
  check('e la settimana anche', await p.locator('.og-giorno--fatto').count(), 2);
  await p.click('#aggiungiBtn');
  check('il + apre le tre strade', await p.locator('#aggiungi .vs-voce').count(), 3);
  await p.click('#importFromFileBtn');
  check('Da file apre l import', await p.locator('.tcx-ov').isVisible(), true);
  await p.evaluate(() => { document.querySelector('.tcx-ov').remove(); });
  await p.click('#menuUtente summary');
  await p.click('#timerFab');
  check('il timer si apre dal menu, che si chiude', [await p.locator('#timerPanel').isVisible(), await p.locator('#menuUtente').getAttribute('open')], [true, null]);
  await p.click('#timerClose');
  await p.evaluate(() => window.viewWorkout('a24'));
  await p.locator('#workoutDetailsModal').getByText('Completa a mano').click();
  check('dal dettaglio a "Com e andata": una finestra lascia il posto all altra', [await p.locator('#workoutDetailsModal').count(), await p.locator('#completeWorkoutModal').isVisible()], [0, true]);
  await p.click('#completeWorkoutModal .modal-close');
  check('la X la chiude, e la pagina torna a scorrere', [await p.locator('#completeWorkoutModal').isVisible(), await p.evaluate(() => document.body.style.overflow)], [false, '']);
  await p.evaluate(() => window.viewWorkout('a24'));
  await p.locator('#workoutDetailsModal').getByText('Prendi da Garmin').click();
  check('e "Prendi da Garmin" toglie il dettaglio di mezzo', [await p.locator('#workoutDetailsModal').count(), await p.locator('.gc-ov').count()], [0, 1]);
  await p.evaluate(() => { document.querySelector('.gc-ov').remove(); document.body.style.overflow = ''; });
  await p.click('#menuUtente summary');
  await p.click('#logoutBtn');
  check('si esce una volta sola', await p.evaluate(() => window.__uscite), 1);
  check('nessun errore in pagina', p.errori, []);

  const r = await apri({ adesso: '2026-12-26T09:00:00+01:00' });
  check('giorno di riposo', await testo(r, '#todayBody h1'), 'Riposo');
  const v = await apri({ adesso: '2026-12-29T09:00:00+01:00' });
  check('niente in programma', await testo(v, '#todayBody h1'), 'Giornata libera');
  const n = await apri({ adesso: '2026-12-24T00:30:00+01:00' });
  check('a mezzanotte e mezza la pagina e gia al 24', await testo(n, '#todayDate'), 'Giovedì 24 dicembre');
  const x = await apri({ cambia: d => { d.workout_plans[2].name = '<img src=x onerror="window.__preso=1">'; d.specific_goals[1].description = 'Gara <img src=x onerror="window.__preso=1">'; } });
  check('un nome con markup resta testo', [await x.evaluate(() => window.__preso || 0), await x.locator('main img').count()], [0, 0]);
  await browser.close(); server.close();
})().catch(e => { fail++; console.error('  FAIL la prova nel browser si e interrotta\n       ' + e.message); })
  .then(() => {
    console.log('\n' + (fail === 0 ? `  Tutti i ${pass} controlli della pagina Oggi superati.` : `  ${fail} FALLITI su ${pass + fail}.`));
    process.exit(fail === 0 ? 0 : 1);
  });

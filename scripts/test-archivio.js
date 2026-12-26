#!/usr/bin/env node
/**
 * test-archivio.js — la pagina Archivio
 *
 * Prima la forma di una seduta FATTA (Sagoma.daCompletato): di dove viene,
 * e cosa si disegna quando il battito manca. Poi la pagina vera con le
 * sedute di dicembre 2026: si preme e si guarda cosa succede, e cosa
 * verrebbe scritto nel database.
 *
 * Uso:  node scripts/test-archivio.js
 */
'use strict';
const S = require('../public/js/sagoma.js');
const Finto = require('./finto-supabase.js');

let pass = 0, fail = 0;
function check(nome, avuto, atteso) {
  const a = JSON.stringify(avuto), e = JSON.stringify(atteso);
  if (a === e) { pass++; console.log('  ok   ' + nome); }
  else { fail++; console.error('  FAIL ' + nome + '\n       atteso ' + e + '\n       avuto  ' + a); }
}
const zona = b => (b < 130 ? 1 : b < 143 ? 2 : b < 156 ? 3 : b < 169 ? 4 : 5);
const minuti = v => Math.round(v.reduce((s, x) => s + x.min, 0));
const zone = v => [...new Set(v.map(x => x.zona))];

console.log('\n— la forma di una seduta fatta —');
const serie = [[0, 120], [299, 120], [300, 172], [600, 172]];
const conBattito = S.daCompletato({ actual_duration: 10 }, { activity_type: 'running', hr_series: serie, main_phase: "3 x 6' forte" }, zona);
check('col battito vale il battito, non la scheda', [minuti(conBattito), zone(conBattito)], [10, [1, 5]]);
check('anche se arriva come testo', zone(S.daCompletato({ actual_duration: 10 }, { activity_type: 'running', hr_series: JSON.stringify(serie) }, zona)), [1, 5]);
const senza = S.daCompletato({ actual_duration: 42, heart_rate_avg: 150 }, { activity_type: 'running', warmup: "15' facili in Z1-Z2",
  main_phase: '2 serie da 8 x (30" veloce + 30" di corsetta). 4\' di corsetta tra le serie.', name: '30/30 di Billat' }, zona);
check('senza, la scheda portata ai minuti veri', [minuti(senza), senza.filter(x => x.fase === 'ripetuta').length], [42, 16]);
check('senza nemmeno quella, un blocco alla zona della media',
  S.daCompletato({ actual_duration: 30, heart_rate_avg: 137 }, { activity_type: 'running', main_phase: 'corsa' }, zona), [{ min: 30, zona: 2, fase: 'centrale' }]);
check('la palestra resta palestra, anche col battito',
  S.daCompletato({ actual_duration: 42 }, { activity_type: 'gym', hr_series: serie }, zona), [{ min: 42, zona: 'forza', fase: 'centrale' }]);
check('senza durata ne dati non si disegna niente', S.daCompletato({}, { activity_type: 'gym' }, zona), []);

(async function () {
  let chromium;
  try { ({ chromium } = require('playwright')); }
  catch (e) { console.log('\n  --   Playwright non installato: la prova nel browser si salta.'); return; }
  const server = await Finto.servi(), porta = server.address().port, browser = await chromium.launch();
  const apri = o => Finto.apri(browser, porta, 'archivio.html', Object.assign({ cambia: Finto.archivioPieno }, o));
  const testo = (p, s) => p.locator(s).first().innerText().then(t => t.replace(/[\s\u00A0]+/g, ' ').trim());
  const p = await apri();
  const giorno = g => p.locator('#arcGrid button[aria-label*=" ' + g + ' dicembre:"]');
  const scritto = () => p.evaluate(() => window.__scritture.splice(0));

  console.log('\n— il mese —');
  check('mese e anno', [await testo(p, '#arcMonthLabel'), await testo(p, '.ar-dove')], ['Dicembre', 'Archivio 2026']);
  check('i conti', await testo(p, '#arcMonthSummary'),
    'sedute 20 di lavoro 12h 01′ chilometri 85,8 kcal 7147 16 giorni attivi, 3 riposi, 1 saltato');
  check('un giorno detto a parole', await giorno(9).getAttribute('aria-label'), 'Mercoledì 9 dicembre: 3 sedute, 45 minuti, 554 kcal');
  check('riposo e saltato si distinguono', [await giorno(12).getAttribute('aria-label'), await giorno(19).getAttribute('aria-label'),
    await p.locator('.ar-giorno--saltato').count()], ['Sabato 12 dicembre: riposo', 'Sabato 19 dicembre: saltato', 1]);
  const largo = g => giorno(g).locator('.ar-giorno__forma').evaluate(e => e.getBoundingClientRect().width);
  check('settanta minuti sono piu larghi di trenta', await largo(20) > await largo(18) * 1.8, true);
  check('il 30/30 e rosso anche senza tracciato', await giorno(16).locator('[data-z="5"]').count() > 0, true);
  check('e il giorno del 3 x 800 e forte, anche fra due corse facili', await giorno(9).locator('[data-z="4"], [data-z="5"]').count() > 0, true);
  check('l elenco parte dalla piu recente', [await p.locator('#arcElenco .vs-scheda').count(), await testo(p, '#arcElenco .workout-title')],
    [20, 'Corsa lunga Z1-Z2 su strada']);
  check('la firma c e', /Realizzato da Di Dio Pietro/.test(await testo(p, '.vs-firma')), true);

  console.log('\n— il giorno —');
  await giorno(9).click();
  check('le tre sedute in ordine di orario', await p.locator('#arcDetailBody h3').allInnerTexts().then(v => v.map(x => x.replace(/\u00A0/g, ' '))),
    ['Oristano - Z1/Z2', '3 × 800 m VO2max', 'Oristano Corsa']);
  check('la mappa solo dove c e la traccia', await p.locator('#arcDetailBody .arc-map').count(), 1);
  check('le note tengono gli a capo', await p.locator('.ar-note').innerText(), 'Prima ripetuta prudente, le altre due in controllo.\nVento contro nel ritorno.');
  check('le zone hanno i colori della sagoma', await p.evaluate(() => {
    const c = e => getComputedStyle(e).backgroundColor;
    return c(document.querySelector('.hrz-fill[data-z="5"]')) === c(document.querySelector('.vs-sagoma--battiti [data-z="5"]')); }), true);
  await p.keyboard.press('Escape');
  await p.locator('#arcElenco .vs-scheda', { hasText: '800 m' }).click();
  check('dall elenco si arriva alla seduta, col titolo in vista', await p.evaluate(() => {
    const t = [...document.querySelectorAll('#arcDetailBody h3')].find(x => /800/.test(x.textContent)).getBoundingClientRect();
    return t.top >= document.querySelector('#arcDetailCard .modal-header').getBoundingClientRect().bottom - 1 && t.bottom < innerHeight; }), true);

  console.log('\n— modificare ed eliminare —');
  const seduta = p.locator('#seduta-c8');
  await seduta.locator('text=Modifica').click();
  check('i valori sono quelli veri', [await p.inputValue('#ecmDate'), await p.inputValue('#ecmDistance'), await p.inputValue('#ecmWeather')], ['2026-12-09T15:52', '3', 'vento']);
  await p.keyboard.press('Escape');
  check('ESC chiude solo la finestra sopra', [await p.locator('#editCompletionModal').isVisible(), await p.locator('#arcDetailCard').isVisible()], [false, true]);
  await seduta.locator('text=Modifica').click();
  await p.fill('#ecmDistance', '');
  await p.fill('#ecmTemperature', '0');
  await scritto();
  await p.click('#ecmSaveBtn');
  await p.waitForTimeout(150);
  const mod = await scritto();
  check('campo vuotato = null, zero gradi = zero', [mod[0][0], mod[0][2].distance, mod[0][2].completed_at, mod[1][0], mod[1][2].temperature],
    ['completed_workouts', null, '2026-12-09T14:52:00.000Z', 'workout_plans', 0]);
  check('e il giorno resta aperto', await p.locator('#arcDetailCard').isVisible(), true);
  await seduta.locator('text=Elimina').click();
  await p.click('.app-confirm-cancel');
  check('annullando non si scrive niente', await scritto(), []);
  await p.waitForTimeout(250);
  await seduta.locator('text=Elimina').click();
  await p.click('.app-confirm-ok');
  await p.waitForTimeout(150);
  const via = await scritto();
  check('eliminando, la scheda torna da fare per intero', [via[0].slice(0, 2), via[1][2].completed, via[1][2].status], [['completed_workouts', 'delete'], false, 'da_fare']);
  // Finche' la conferma svanisce, Esc non e' per il giorno.
  await p.locator('.app-confirm-overlay').waitFor({ state: 'detached' });
  await p.keyboard.press('Escape');

  console.log('\n— cambiare mese —');
  check('nel mese corrente non serve tornare', await p.locator('#arcToday').isVisible(), false);
  await p.click('#arcNext');
  check('dopo dicembre viene gennaio', [await testo(p, '#arcMonthLabel'), await testo(p, '.ar-dove'), await testo(p, '#arcMonthSummary')],
    ['Gennaio', 'Archivio 2027', 'Niente in questo mese.']);
  await p.click('#arcToday');
  check('e si torna', await testo(p, '#arcMonthLabel'), 'Dicembre');
  check('nessun errore in pagina', p.errori, []);

  const x = await apri({ cambia: d => { Finto.archivioPieno(d); d.completed_workouts[8].workout_plans.name = '<img src=x onerror="window.__preso=1">';
    d.completed_workouts[8].notes = '<img src=x onerror="window.__preso=1">'; } });
  await x.evaluate(() => window.arcOpenDay('2026-12-09'));
  await x.waitForTimeout(100);
  check('nomi e note con markup restano testo', await x.evaluate(() => [window.__preso || 0, document.querySelectorAll('#arcDetailBody img, #arcElenco img').length]), [0, 0]);

  console.log('\n— battito e mappe mancanti —');
  check('se non manca niente il riquadro non c e', await p.locator('#arcRecupero').isVisible(), false);
  const manca = d => { Finto.archivioPieno(d); d.completed_workouts.forEach((c, i) => { c.workout_plans.garmin_activity_id = 100 + i; }); };
  const m = await apri({ cambia: manca });
  check('conta solo quelle senza tracciato', await testo(m, '#arcRecupero p'), 'A 8 sedute prese da Garmin mancano battito e mappa.');
  const vuote = await apri({ cambia: d => { manca(d); d.completed_workouts.forEach(c => { if (!c.workout_plans.hr_series) c.workout_plans.hr_series = []; }); } });
  check('di quelle senza battito nemmeno su Garmin non si chiede piu', [await vuote.locator('#arcRecupero').isVisible(), vuote.errori], [false, []]);
  const gruppi = [];
  await m.route('**/api/garmin/recupera', r => { const ids = r.request().postDataJSON().planIds; gruppi.push(ids.length);
    // Il primo giro ne lascia una indietro: va ripresa, non persa.
    const restano = gruppi.length === 1 ? ids.slice(3) : [];
    return r.fulfill({ json: { fatte: ids.filter(x => restano.indexOf(x) === -1).map(id => ({ id })), fallite: [], restano } }); });
  await m.click('#arcRecuperaBtn');
  await m.waitForTimeout(200);
  check('le chiede a gruppi e riprende quella rimasta', [gruppi, await testo(m, '.toast-message')], [[4, 4, 1], 'Recuperate 8 sedute.']);
  const k = await apri({ cambia: manca });
  let giri = 0;
  await k.route('**/api/garmin/recupera', r => { giri++; return r.fulfill({ json: { fatte: [], fallite: [{ motivo: 'dettaglio: 404; file: 401' }], restano: [], fermato: true } }); });
  await k.click('#arcRecuperaBtn');
  await k.waitForTimeout(200);
  check('se Garmin rifiuta si ferma e dice perche', [giri, /file: 401/.test(await testo(k, '.toast-message')), await k.locator('#arcRecuperaBtn').isEnabled()], [1, true, true]);
  // I secondi di pausa si accorciano: conta che riprenda, non che aspetti.
  const lenta = async quante => { const p = await apri({ cambia: manca }); const v = { giri: 0, p };
    await p.evaluate(() => { const t = window.setTimeout; window.setTimeout = (f, ms) => t(f, ms === 1000 ? 0 : ms); });
    await p.route('**/api/garmin/recupera', r => { const ids = r.request().postDataJSON().planIds; v.giri++;
      return r.fulfill(v.giri <= quante ? (v.giri % 2 ? { json: { fatte: [], fallite: [], restano: ids, rallenta: true } } : { status: 429, json: { error: 'x' } }) : { json: { fatte: ids.map(id => ({ id })), fallite: [], restano: [] } }); });
    await p.click('#arcRecuperaBtn'); await p.waitForSelector('.toast-message', { timeout: 15000 }); return v; };
  const [l1, l2] = await Promise.all([lenta(2), lenta(99)]);
  check('se Garmin rallenta aspetta e riprende, senza perderne', [l1.giri, await testo(l1.p, '.toast-message')], [4, 'Recuperate 8 sedute.']);
  check('ma non all infinito', [l2.giri, await testo(l2.p, '.toast-message')], [6, 'Garmin continua a rallentare: recuperate 0 su 8. Riprendi più tardi da qui.']);
  const z = await apri({ cambia: manca });
  await z.route('**/api/garmin/recupera', r => r.fulfill({ json: { fatte: [], fallite: [], restano: r.request().postDataJSON().planIds } }));
  await z.click('#arcRecuperaBtn');
  await z.waitForTimeout(200);
  check('zero recuperate non e un successo', [await z.locator('.toast.error').count(), await z.locator('.toast.success').count()], [1, 0]);
  check('nessun errore', [m.errori, k.errori], [[], []]);

  // Il "+" passa da Oggi, che ha gli script dell'import.
  await p.route('**/dashboard?*', r => r.fulfill({ status: 200, contentType: 'text/html', body: 'ok' }));
  await p.click('.vs-barra__piu');
  check('il + porta al foglio di Oggi', new URL(p.url()).pathname + new URL(p.url()).search, '/dashboard?aggiungi=1');
  const o = await Finto.apri(browser, porta, 'dashboard.html?aggiungi=1');
  check('che si apre da solo', await o.locator('#aggiungi').isVisible(), true);
  await browser.close(); server.close();
})().catch(e => { fail++; console.error('  FAIL la prova nel browser si e interrotta\n       ' + e.message); })
  .then(() => {
    console.log('\n' + (fail === 0 ? `  Tutti i ${pass} controlli dell Archivio superati.` : `  ${fail} FALLITI su ${pass + fail}.`));
    process.exit(fail === 0 ? 0 : 1);
  });

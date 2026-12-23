#!/usr/bin/env node
/**
 * test-statistiche.js — la pagina Statistiche
 *
 * Prima i conti (conti.js) su poche righe scritte a mano, dove il risultato
 * giusto si sa senza eseguire niente. Poi la pagina vera con cinque mesi di
 * storia: si preme e si confronta quello che dice.
 *
 * Uso:  node scripts/test-statistiche.js
 */
'use strict';
const fs = require('fs'), path = require('path');
const C = require('../public/js/conti.js');
global.window = {}; require('../public/js/hr-model.js');
const H = window.HrModel; delete global.window;
const Finto = require('./finto-supabase.js');

let pass = 0, fail = 0;
function check(nome, avuto, atteso) {
  const a = JSON.stringify(avuto), e = JSON.stringify(atteso);
  if (a === e) { pass++; console.log('  ok   ' + nome); }
  else { fail++; console.error('  FAIL ' + nome + '\n       atteso ' + e + '\n       avuto  ' + a); }
}
const OGGI = '2026-12-23', PROFILO = { maxHr: 182, restHr: 53 };
const s = (g, tipo, min, km, altro, piano) => Object.assign({ id: g + tipo, completed_at: g + 'T18:00:00', actual_duration: min, distance: km,
  calories_burned: 100, heart_rate_avg: null, workout_plans: Object.assign({ name: 'x', activity_type: tipo }, piano) }, altro);
const tondi = z => z && z.min.slice(1).map(Math.round);

console.log('\n— i chilometri e il confronto —');
const v = [s('2026-12-20', 'running', 60, 10), s('2026-12-20', 'gym', 40, null), s('2026-12-18', 'cycling', 60, 25), s('2026-12-12', 'running', 50, 8)];
check('la bici non entra nei km di corsa', C.totali(v).km, 18);
check('sedute, giorni attivi e minuti sono di tutto', [C.totali(v).n, C.totali(v).attivi, C.totali(v).min], [4, 3, 210]);
check('sette giorni comprendono oggi e altri sei', C.periodo([s('2026-12-17', 'running', 1, 1), s('2026-12-16', 'running', 1, 1)], 7, OGGI).ora.n, 1);
check('senza dati prima, nessun confronto', C.periodo(v, 7, OGGI).prima, null);
const coperto = C.periodo(v.concat(s('2026-12-01', 'running', 30, 5)), 7, OGGI);
check('coi dati prima, i sette giorni precedenti', [coperto.ora.km, coperto.prima.km, C.variazione(10, 8)], [10, 8, 25]);
check('da zero non si fa la percentuale', C.variazione(10, 0), null);

console.log('\n— il tempo in zona —');
// Cinque minuti piano e cinque forte, un punto ogni cinque secondi: la media e' 146, cioe' Z3.
const serie = Array.from({ length: 121 }, (_, i) => [i * 5, i < 60 ? 120 : 172]);
const forte = s('2026-12-20', 'running', 10, 2, { heart_rate_avg: 146 }, { hr_series: serie });
check('meta piano e meta forte non diventa tutto medio', tondi(C.zone(forte, PROFILO, H)), [5, 0, 0, 0, 5]);
check('anche se il tracciato arriva come testo',
  tondi(C.zone(s('2026-12-20', 'running', 10, 2, {}, { hr_series: JSON.stringify(serie) }), PROFILO, H)), [5, 0, 0, 0, 5]);
const g = C.zone(s('2026-12-20', 'running', 20, 2, { heart_rate_avg: 146 }, { garmin_zone_seconds: [null, 300, 300, 0, 0, 0] }), PROFILO, H);
check('senza tracciato, i secondi di Garmin portati ai minuti veri', [g.via, tondi(g)], ['garmin', [10, 10, 0, 0, 0]]);
const m = C.zone(s('2026-12-20', 'running', 20, 2, { heart_rate_avg: 146 }), PROFILO, H);
check('per ultima la media', [m.via, tondi(m)], ['media', [0, 0, 20, 0, 0]]);
check('la palestra no', C.zone(s('2026-12-20', 'gym', 40, null, { heart_rate_avg: 110 }, { hr_series: serie }), PROFILO, H), null);
const tot = C.zoneTotali([forte, s('2026-12-19', 'running', 10, 2, { heart_rate_avg: 135 }), s('2026-12-18', 'running', 9, 2)], PROFILO, H);
check('il totale dice quante hanno il battito vero', [tot.sedute, tot.vere, tot.facile], [2, 1, 75]);

console.log('\n— le colonne —');
const col = C.colonne(v, 30, OGGI, PROFILO, H);
check('settimane intere, da lunedi', [col[0].da, col[0].a, col.length], ['2026-11-23', '2026-11-29', 5]);
check('anche quelle vuote', col.map(k => k.n), [0, 0, 1, 3, 0]);
check('l ultima e in corso, le altre no', col.map(k => k.inCorso), [false, false, false, false, true]);
check('le parti fanno il totale', col.every(k => Math.abs(Object.values(k.parti).reduce((a, b) => a + b, 0) - k.min) < .01), true);
check('sette giorni: una per giorno', C.colonne(v, 7, OGGI, PROFILO, H).map(k => k.corta).join(' '), 'Gio Ven Sab Dom Lun Mar Mer');
const lunga = C.colonne(v.concat(s('2025-12-31', 'running', 30, 5)), 0, OGGI, PROFILO, H);
check('oltre ventisei settimane si passa ai mesi', [lunga.length, lunga[0].da, lunga[0].a, lunga[12].lunga], [13, '2025-12-01', '2025-12-31', 'dic 2026']);
check('tacche tonde', [C.tacche(33.8), C.tacche(251, true), C.tacche(0)], [[0, 10, 20, 30, 40], [0, 120, 240, 360], [0, 1]]);

console.log('\n— l aderenza —');
const pi = (g, status, completed, source) => ({ id: g, name: 'x', scheduled_date: g, status, completed, source: source || 'ai' });
const ad = C.aderenza([pi('2026-12-18', 'da_fare', true), pi('2026-12-19', 'saltato', false), pi('2026-12-20', 'completato', true),
  pi('2026-12-21', 'riposo', false), pi('2026-12-22', 'da_fare', false), pi('2026-12-23', 'da_fare', false), pi('2026-12-24', 'da_fare', false),
  pi('2026-12-20', 'completato', true, 'manual'), pi('2026-12-01', 'completato', true)], '2026-12-17', OGGI);
check('fatta con status rimasto da_fare = fatta; passata e mai svolta pesa', ad.conta, { fatto: 2, riposo: 1, saltato: 1, indietro: 1 });
check('oggi non ancora svolta, domani, a mano e fuori periodo non contano', [ad.voci.length, ad.pct], [5, 60]);
check('oggi gia svolta conta', C.aderenza([pi(OGGI, 'da_fare', true)], null, OGGI).pct, 100);
check('senza schede non e zero: e niente', C.aderenza([], null, OGGI).pct, null);

console.log('\n— corse e record —');
check('media mobile solo quando ce ne sono abbastanza', C.mediaMobile([1, 2, 3, 6], 3), [null, null, 2, 11 / 3]);
const r = C.record([s('2026-12-20', 'running', 60, 10), s('2026-12-15', 'running', 25, 5), s('2026-12-14', 'running', 4, 1.2), s('2026-12-13', 'cycling', 60, 30), s('2026-12-13', 'running', 9, 0.5)]);
check('la piu lunga e di corsa, la piu veloce ha almeno 5 km', [r.lunga.km, r.veloce.passo, r.settimana.km, r.settimana.da], [10, 300, 16.2, '2026-12-14']);
check('senza corse nessun record', C.record([s('2026-12-20', 'gym', 40, null)]), { lunga: null, veloce: null, settimana: null });

console.log('\n— i file condivisi da Android —');
const sw = fs.readFileSync(path.join(__dirname, '../public/sw.js'), 'utf8');
check('il service worker li porta su Oggi', /Response\.redirect\('\/dashboard\?shared=1', 303\)/.test(sw), true);
check('css e js della pagina ci sono anche offline', ['/css/statistiche.css', '/js/conti.js', '/js/statistiche.js'].every(f => sw.includes("'" + f + "'")), true);

(async function () {
  let chromium;
  try { ({ chromium } = require('playwright')); }
  catch (e) { console.log('\n  --   Playwright non installato: la prova nel browser si salta.'); return; }
  const server = await Finto.servi(), porta = server.address().port, browser = await chromium.launch();
  const apri = cambia => Finto.apri(browser, porta, 'stats.html', { cambia: d => { Finto.storiaPiena(d); if (cambia) cambia(d); } });
  const pulito = t => t.replace(/[\s\u00A0]+/g, ' ').trim();
  const testo = (p, q) => p.locator(q).first().innerText().then(pulito);
  const p = await apri();
  const premi = (gruppo, val) => p.click('#' + gruppo + ' [data-v="' + val + '"]');
  const d = Finto.dati(Finto.storiaPiena), righe = d.completed_workouts;

  console.log('\n— la pagina —');
  const km = n => String(C.periodo(righe, n, OGGI).ora.km).replace('.', ',');
  const letti = [];
  for (const n of [7, 30, 90, 0]) { await premi('periodo', n); letti.push(await testo(p, '#riepilogo .vs-titolo')); }
  check('il numero grande segue il periodo', letti, [7, 30, 90, 0].map(n => km(n) + ' km'));
  check('col Tutto si dice da quando', /^corsi dal 29 giugno\.$/.test(await testo(p, '#riepilogo .vs-testo')), true);
  await premi('periodo', 30);
  check('un solo periodo premuto', await p.locator('#periodo [aria-pressed="true"]').allInnerTexts(), ['30 giorni']);
  check('il confronto con i trenta giorni prima', /^corsi negli ultimi 30 giorni, il \d+% in (più|meno) dei 30 prima\.$/.test(await testo(p, '#riepilogo .vs-testo')), true);

  check('si apre sull ultima colonna non vuota', /km 21 dic|km 14 dic/.test(await testo(p, '#lettoColonne')), true);
  await p.locator('#colonne .st-colonna').nth(1).click();
  const k1 = C.colonne(righe, 30, OGGI, PROFILO, H)[1];
  check('toccando una colonna se ne legge il valore', await testo(p, '#lettoColonne'),
    String(k1.km).replace('.', ',') + ' km ' + k1.lunga + ', ' + k1.n + ' sedute');
  check('ed e lei quella segnata', await p.locator('#colonne .st-colonna').evaluateAll(v => v.map(x => x.classList.contains('st-scelta'))), [false, true, false, false, false]);
  check('coi km niente legenda', await p.locator('#legendaColonne').isVisible(), false);
  await premi('misura', 'min');
  check('col tempo la legenda nomina le zone', /^Z1 Z2 Z3/.test(await testo(p, '#legendaColonne')), true);
  const alta = await p.locator('#colonne .st-barra').evaluateAll(v => v.map(x => parseFloat(x.style.height)));
  const attese = C.colonne(righe, 30, OGGI, PROFILO, H).map(k => k.min), tac = C.tacche(Math.max(...attese), true).pop();
  check('le barre sono alte in proporzione', alta.map(Math.round), attese.map(x => Math.round(x / tac * 100)));
  await p.click('.st-tabella summary');
  check('i numeri ci sono anche in tabella', await p.locator('#tabellaColonne tbody tr').count(), attese.length);

  const pct = await p.locator('#zone .hrz-pct').allInnerTexts();
  check('le zone fanno cento', Math.abs(pct.reduce((a, x) => a + parseInt(x, 10), 0) - 100) <= 2, true);

  const ultima = await testo(p, '#lettoCorse');
  check('la corsa piu recente, letta', ultima, '137 bpm 20 dic, Corsa lunga Z1-Z2 su strada, 11,6 km');
  await p.focus('.st-piano');
  await p.keyboard.press('ArrowLeft');
  check('le frecce scorrono le corse', await testo(p, '#lettoCorse') !== ultima && /18 dic/.test(await testo(p, '#lettoCorse')), true);
  await p.keyboard.press('ArrowRight'); await p.keyboard.press('ArrowRight');
  check('e si fermano in fondo', await testo(p, '#lettoCorse'), ultima);
  const pt = await p.locator('.st-punto').first().boundingBox();
  await p.mouse.click(pt.x + pt.width / 2 + 9, pt.y + pt.height / 2);
  check('col dito basta andarci vicino', await p.locator('.st-punto').first().evaluate(e => e.classList.contains('st-scelta')), true);
  await premi('lente', 'passo');
  const passi = C.corse(righe).filter(x => x.giorno >= '2026-11-24'), y = await p.locator('.st-punto').evaluateAll(v => v.map(x => parseFloat(x.style.bottom)));
  const veloce = passi.reduce((b, x, i) => (x.passo < passi[b].passo ? i : b), 0);
  check('col passo, piu in alto e piu veloce', y[veloce] === Math.max(...y), true);

  const ade = C.aderenza(d.workout_plans, '2026-11-24', OGGI);
  check('l aderenza conta le stesse schede', [await testo(p, '#aderenza .st-frase'), await p.locator('.st-tacche i').count()],
    [ade.pct + '% delle ' + ade.voci.length + ' schede del coach rispettate', ade.voci.length]);
  check('la firma c e', /Realizzato da Di Dio Pietro/.test(await testo(p, '.vs-firma')), true);
  check('nessun errore nella pagina', p.errori, []);

  console.log('\n— quando qualcosa manca —');
  const [rotta, manca, tante, una] = await Promise.all([
    apri(x => { x.completed_workouts[0].workout_plans.name = '<img src=x onerror="window.__preso=1">'; x.workout_plans[0].name = '"><img src=x onerror="window.__preso=1">'; }),
    apri(x => { x.__manca = ['hr_series', 'garmin_zone_seconds', 'source']; x.workout_plans.forEach(w => { delete w.source; }); }),
    apri(x => { x.__limite = 60; x.completed_workouts.reverse(); }),
    apri(x => { x.completed_workouts = x.completed_workouts.slice(0, 1); })
  ]);
  check('una seduta sola: niente grafico delle corse, e si dice', [await una.locator('#corse').isVisible(), /servono almeno due/.test(await testo(una, '#notaCorse'))], [false, true]);
  check('i titoli non diventano codice', [await rotta.evaluate(() => window.__preso || 0), await rotta.locator('#mainContent img').count(), rotta.errori], [0, 0, []]);
  check('senza le colonne delle migrazioni la pagina si apre lo stesso', [await testo(manca, '#riepilogo > *'), manca.errori], [km(30) + ' km', []]);
  check('e le schede del coach non si inventano', await testo(manca, '#aderenza'), 'Nessuna scheda del coach in questo periodo.');
  check('se il database ne restituisce meno, restano le piu recenti', /^137 bpm 20 dic/.test(await testo(tante, '#lettoCorse')), true);
  const nuova = await Finto.apri(browser, porta, 'stats.html', { cambia: x => { x.completed_workouts = []; } });
  check('senza sedute lo si dice, e basta', [await testo(nuova, '#riepilogo .vs-titolo'), await nuova.locator('#corpo').isVisible(), nuova.errori], ['Ancora niente', false, []]);

  console.log('\n— un file condiviso —');
  await nuova.goto('http://127.0.0.1:' + porta + '/html/stats.html?shared=1').catch(() => {});
  await nuova.waitForURL(/\/dashboard\?shared=1$/, { timeout: 3000 }).catch(() => {});
  check('chi arriva ancora qui viene portato su Oggi', /\/dashboard\?shared=1$/.test(nuova.url()), true);
  await p.evaluate(async () => { const c = await caches.open('shared-file');
    await c.put('/__shared_activity', new Response('<?xml version="1.0"?><TrainingCenterDatabase><Activities><Activity Sport="Running"><Id>2026-12-23T07:00:00Z</Id>' +
      '<Lap StartTime="2026-12-23T07:00:00Z"><TotalTimeSeconds>1800</TotalTimeSeconds><DistanceMeters>5000</DistanceMeters><Calories>300</Calories></Lap></Activity></Activities></TrainingCenterDatabase>')); });
  await p.goto('http://127.0.0.1:' + porta + '/html/dashboard.html?shared=1');
  await p.waitForTimeout(700);
  const finestra = await p.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  check('e Oggi apre l anteprima del file', /5(,0+|\.0+)? ?km/i.test(finestra) && await p.evaluate(async () => !(await (await caches.open('shared-file')).match('/__shared_activity'))), true);

  await browser.close(); server.close();
})().catch(e => { fail++; console.error(e); }).then(() => {
  console.log('\n' + (fail ? '  ' + fail + ' FALLITI su ' + (pass + fail) + '.' : '  Tutti i ' + pass + ' controlli delle Statistiche superati.'));
  process.exit(fail ? 1 : 0);
});

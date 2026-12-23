#!/usr/bin/env node
/**
 * test-pianifica.js — la settimana e gli spostamenti
 *
 * Prima i conti (settimana.js) su schede scritte a mano, poi la pagina vera
 * con la settimana del 21 dicembre 2026 (oggi e' mercoledi' 23): si sposta,
 * si scambia, e si guarda cosa finirebbe nel database.
 *
 * Uso:  node scripts/test-pianifica.js
 */
'use strict';
require('../public/js/plan-days.js');
const S = require('../public/js/settimana.js'), Oggi = require('../public/js/oggi.js');
const Finto = require('./finto-supabase.js');

let pass = 0, fail = 0;
function check(nome, avuto, atteso) {
  const a = JSON.stringify(avuto), e = JSON.stringify(atteso);
  if (a === e) { pass++; console.log('  ok   ' + nome); }
  else { fail++; console.error('  FAIL ' + nome + '\n       atteso ' + e + '\n       avuto  ' + a); }
}
const OGGI = '2026-12-23', LUN = '2026-12-21';
const p = (id, g, altro) => Object.assign({ id, scheduled_date: g, name: 'x', activity_type: 'running', status: 'da_fare', completed: false, total_duration: 40, main_phase: "30' in Z2" }, altro);
const FORTE = { main_phase: "3 x 6' a soglia, recupero 2'" };

console.log('\n— i conti —');
check('la settimana comincia di lunedi, anche da domenica', ['2026-12-21', '2026-12-27', '2027-01-01'].map(S.lunedi), [LUN, LUN, '2026-12-28']);
check('l intervallo, anche a cavallo', [S.intervallo(LUN), S.intervallo('2026-12-28')], ['21–27 dicembre', '28 dicembre – 3 gennaio']);
const v = [p('a', '2026-12-21', { completed: true }), p('b', '2026-12-22'), p('c', OGGI, FORTE), p('d', '2026-12-24', FORTE), p('e', '2026-12-25', { status: 'riposo', total_duration: 0 }),
  p('f', '2026-12-26', { status: 'saltato' }), p('g', '2026-12-27', { main_phase: "20' in Z2 + 6 allunghi da 20\"" }), p('h', '2026-12-27', { activity_type: 'gym', total_duration: 30 })];
const gg = S.giorni(LUN, v, { a: { actual_duration: 52 } }, OGGI);
check('fatta: minuti veri; passata e non svolta, saltata, riposo: zero; due nello stesso giorno: si sommano', gg.map(g => g.min), [52, 0, 40, 40, 0, 0, 70]);
check('sedute, giorni forti, riposi', S.conti(gg), { min: 202, sedute: 5, forti: 2, riposi: 1 });
check('due giorni forti di fila si vedono; gli allunghi non contano', S.fortiDiFila(gg), [[OGGI, '2026-12-24']]);
// Come le scrive il coach: devono uscire forti solo le tre "qualita'".
const COACH = {
  '3 facile con circuito': "20' di corsa in Z1 (FC sotto 133), pendenza 1%. Nessun allungo.\nDopo la corsa, circuito breve (1 giro): calf raise lento su gradino 1 x 12 (3\" in discesa); balance board 2 x 40\"; side plank 25\" per lato.",
  '7 facile con allunghi': "13' in Z2 (FC 133-145, tetto 145), passo indicativo 6:50-7:30/km. Poi 4 allunghi da 20\" in progressione, recupero 1'30\" al trotto. Totale 25': fermati lì.",
  '9 3 x 800': "3 x 800 m, recupero 2'30\" di corsetta molto lenta.\n1ª: 5:10/km (4:08).\n2ª: 5:05/km (4:04).",
  '13 lungo': "50' in Z1-Z2 (60' totali), su strada.\nFino al 30' resta sotto 138, poi FC 133-145 con tetto 145. Dal 30' cammina 30\" ogni 10'.",
  '16 Billat': "2 serie da 8 x (30\" veloce + 30\" di corsetta lentissima, NON camminata). 4' di corsetta tra le serie.",
  '21 facile': "22' di corsa facile in Z2 (FC 133-145). Poi 6 allunghi da 20\" in progressione, recupero 1'-1'15\" camminando.",
  '23 soglia': "3 x 6' a soglia, passo 5:30-5:35/km, RPE 6-7/10. Recupero 2' di corsetta lenta. Se la seconda finisce sopra 168, la terza diventa 4'.",
  '24 facile con circuito': "25' di corsa in Z1 (FC sotto 133). Poi circuito 2 giri:\n- Calf raise lenti 2 x 12 (3\" in discesa), poi 2 x 8 su una gamba.\n- Balance board 2 x 45\".",
  '27 lungo': "55' in Z2 (FC 133-145). Camminate PROGRAMMATE di 30\" al 30' e al 45'. Deriva: FC >145 per più di 1' → 30\" di camminata extra.",
  'dodici allunghi restano allunghi': "20' in Z2 + 12 allunghi da 30\"" };
check('le forti del coach sono tre, e solo quelle', Object.keys(COACH).filter(k => S.forte(p('x', OGGI, { main_phase: COACH[k] }))), ['9 3 x 800', '16 Billat', '23 soglia']);
check('dove si puo andare', [S.mossa(v[2], [], OGGI).tipo, S.mossa(v[2], [v[3]], OGGI).tipo, S.mossa(v[2], [v[4]], OGGI).tipo, S.mossa(v[2], [v[6], v[7]], OGGI).tipo,
  S.mossa(v[3], [Object.assign({}, v[0], { scheduled_date: OGGI })], OGGI).tipo], ['libero', 'scambia', 'scambia', 'aggiungi', 'aggiungi']);
check('una rimasta indietro non manda l altra nel passato', S.mossa(v[1], [v[2]], OGGI).tipo, 'aggiungi');
check('la data nel titolo segue la scheda, le altre restano', [Oggi.nomeSpostato("23 Dicembre – Soglia 3 x 6'", OGGI, '2027-01-02'), Oggi.nomeSpostato('10 km facili', OGGI, '2026-12-24'), Oggi.nomeSpostato('22 Dicembre – x', OGGI, '2026-12-24')],
  ["2 Gennaio – Soglia 3 x 6'", '10 km facili', '22 Dicembre – x']);

(async function () {
  let chromium;
  try { ({ chromium } = require('playwright')); }
  catch (e) { console.log('\n  --   Playwright non installato: la prova nel browser si salta.'); return; }
  const server = await Finto.servi(), porta = server.address().port, browser = await chromium.launch();
  const apri = (coda, cambia, o) => Finto.apri(browser, porta, 'weekly_summary.html' + (coda || ''), Object.assign({ cambia: d => { Finto.storiaPiena(d); if (cambia) cambia(d); } }, o));
  const testo = (q, s) => q.locator(s).first().innerText().then(t => t.replace(/[\s\u00A0]+/g, ' ').trim());
  const scritto = q => q.evaluate(() => window.__scritture.splice(0));
  const attendi = q => q.waitForTimeout(150);
  const q = await apri();

  console.log('\n— la settimana —');
  check('quale, e quanto pesa rispetto alla precedente', [await testo(q, '#titolo'), await testo(q, '#riassunto')],
    ['21–27 dicembre', 'Questa settimana: 3h 33′ fra fatto e da fare, il 15% in meno della precedente. sedute 5 giorno forte 1 riposo 1']);
  check('sette giorni, oggi segnato', [await q.locator('.pi-giorno').count(), await testo(q, '.pi-giorno--oggi .pi-data')], [7, 'Mer 23']);
  check('quello che non e stato svolto si dice', /45′, non svolta/.test(await testo(q, '[data-scheda="a22"]')), true);
  check('la firma c e', /Realizzato da Di Dio Pietro/.test(await testo(q, '.vs-firma')), true);
  await q.click('#avanti'); await attendi(q);
  check('avanti: settimana vuota, da riempire', [await testo(q, '#titolo'), /La prossima settimana: niente in programma/.test(await testo(q, '#riassunto')), await q.locator('.pi-libero a').count(), /settimana=2026-12-28$/.test(q.url())], ['28 dicembre – 3 gennaio', true, 7, true]);
  check('"Aggiungi" porta al giorno giusto', await q.locator('.pi-libero a').nth(2).getAttribute('href'), '/workout?giorno=2026-12-30&settimana=2026-12-30');
  await q.locator('[data-riposo]').nth(1).click(); await attendi(q);
  check('un riposo si segna con un tocco', (await scritto(q)).map(x => [x[1], x[2][0].scheduled_date, x[2][0].status, x[2][0].name, x[2][0].source]), [['insert', '2026-12-29', 'riposo', 'Riposo', 'manual']]);
  await q.click('#tornaOggi'); await attendi(q);
  check('"Oggi" torna a questa', [await testo(q, '#titolo'), await q.isVisible('#tornaOggi')], ['21–27 dicembre', false]);
  await q.click('#indietro'); await attendi(q);
  check('nelle passate contano i minuti svolti', [/La settimana scorsa: 4h 11′ di lavoro/.test(await testo(q, '#riassunto')), await q.locator('.pi-libero a').count()], [true, 0]);
  await q.click('#tornaOggi'); await attendi(q);

  console.log('\n— spostare —');
  await q.click('[data-scheda="a23"]');
  check('il foglio dice cosa succede, giorno per giorno; niente giorni passati', await q.locator('#mete .vs-voce').allInnerTexts().then(v => v.map(x => x.replace(/\s+/g, ' '))),
    ['Giovedì 24 Scambia con: Corsa facile Z1 su tapis roulant', 'Venerdì 25 Scambia con: Corsa facile Z1-Z2', 'Sabato 26 Scambia con: Riposo', 'Domenica 27 Scambia con: Corsa lunga Z1-Z2']);
  await q.click('[data-meta="2026-12-25"]'); await attendi(q);
  check('lo scambio sposta tutte e due, titoli compresi', (await scritto(q)).map(x => [x[1], x[2].scheduled_date, x[2].name.slice(0, 27)]),
    [['update', '2026-12-25', '25 Dicembre – Corsa qualità'], ['update', '2026-12-23', '23 Dicembre – Corsa facile ']]);
  check('e lo dice', /Scambiate: mercoledì 23 e venerdì 25/.test(await testo(q, '.toast')), true);
  await q.click('[data-scheda="a22"]');
  check('una rimasta indietro puo andare anche a oggi, senza scambi', (await q.locator('#mete .vs-voce').first().innerText()).replace(/\s+/g, ' '), 'Oggi, mercoledì 23 Si aggiunge a: Soglia 3 × 6′');
  await q.fill('#altraData', '2026-12-20');
  check('nel passato no', await testo(q, '#altraMeta'), 'Quel giorno è già passato.');
  await q.fill('#altraData', '2026-12-30'); await attendi(q);
  check('fuori dalla settimana: prima si vede com e quel giorno', await testo(q, '#altraMeta'), 'Sposta a mercoledì 30 dicembre Libero');
  await q.click('#altraMeta [data-meta]'); await attendi(q);
  check('e si sposta quella sola', (await scritto(q)).map(x => [x[2].scheduled_date, x[2].name.slice(0, 11), Object.keys(x[2]).length]), [['2026-12-30', '30 Dicembre', 2]]);
  await q.click('[data-scheda="a21"]');
  check('una gia fatta non si sposta', [await q.isVisible('#sposta'), await q.isVisible('#modificaScheda'), await q.getAttribute('#apriScheda', 'href')], [false, false, '/dashboard?scheda=a21']);
  await q.click('#foglioChiudi');
  await q.click('[data-scheda="a26"]');
  check('il riposo del coach si scambia ma non si toglie', [await q.isVisible('#sposta'), await q.isVisible('#togliRiposo')], [true, false]);
  await q.click('#foglioChiudi');
  check('modificando si torna qui', await q.click('[data-scheda="a24"]').then(() => q.getAttribute('#modificaScheda', 'href')), '/workout?id=a24&settimana=2026-12-24');

  console.log('\n— quando va storto —');
  const guasta2 = () => { const c = window.supabaseClient, vero = c.from.bind(c); let n = 0;   // il secondo update fallisce
    c.from = t => { const o = vero(t), u = o.update; o.update = v => { u(v); return ++n === 2 ? o.eq('id', 'nessuna') : o; }; return o; }; };
  const [meta, guasto, manca, mio, dura] = await Promise.all([apri(), apri('', d => { d.__guasto = ['workout_plans']; }), apri('', d => { d.__manca = ['hr_series', 'source']; }),
    apri('?settimana=2026-12-30', d => { d.workout_plans.push({ id: 'r1', user_id: 'u1', source: 'manual', name: 'Riposo', activity_type: 'mobility', status: 'riposo', completed: false, total_duration: 0, main_phase: 'Riposo.', scheduled_date: '2026-12-31' }); }),
    apri('?settimana=ieri', d => { Object.assign(d.workout_plans.find(x => x.id === 'a24'), { main_phase: "5 x 3' forte, recupero 2'", name: '<img src=x onerror="window.__preso=1">' }); })]);
  await meta.evaluate(guasta2);
  await meta.click('[data-scheda="a23"]'); await meta.click('[data-meta="2026-12-25"]'); await attendi(meta);
  const w = await scritto(meta);
  check('se la seconda meta fallisce, la prima torna indietro', [w.length, w[2] && w[2][2].scheduled_date, w[2] && w[2][2].name.slice(0, 11), /Non riuscito/.test(await testo(meta, '.toast'))], [3, '2026-12-23', '23 Dicembre', true]);
  check('lettura fallita: non sembra una settimana libera', [/Non sono riuscito a leggere/.test(await testo(guasto, '#riassunto')), await guasto.locator('.pi-libero').count()], [true, 0]);
  check('senza le colonne delle migrazioni si apre lo stesso', [await manca.locator('.pi-giorno').count(), manca.errori], [7, []]);
  await mio.click('[data-scheda="r1"]'); await mio.click('#togliRiposo'); await attendi(mio);
  check('un riposo messo da qui si toglie', (await scritto(mio)).map(x => x.slice(0, 2)), [['workout_plans', 'delete']]);
  check('indirizzo sbagliato: questa settimana; due giorni forti di fila, avvisa', [await testo(dura, '#titolo'), await testo(dura, '#avviso')], ['21–27 dicembre', 'Due giorni forti di fila: mercoledì 23 e giovedì 24.']);
  await dura.click('[data-scheda="a24"]');
  check('i titoli non diventano codice', [await dura.evaluate(() => window.__preso || 0), dura.errori, q.errori, meta.errori], [0, [], [], []]);

  console.log('\n— da qui alle altre pagine —');
  const oggi = await Finto.apri(browser, porta, 'dashboard.html?scheda=a24', { cambia: Finto.storiaPiena });
  await oggi.waitForTimeout(250);
  check('"Apri la scheda" la apre su Oggi', [await oggi.locator('#workoutDetailsModal').isVisible(), new URL(oggi.url()).search], [true, '']);
  const nuova = await Finto.apri(browser, porta, 'workout.html?giorno=2026-12-30&settimana=2026-12-30');
  check('la scheda nuova nasce quel giorno', await nuova.inputValue('#scheduledDate'), '2026-12-30');
  await nuova.fill('#mainPhase', "30' in Z2"); await nuova.click('#saveWorkoutBtn');
  await nuova.waitForURL(/weekly_summary/, { timeout: 2500 }).catch(() => {});
  check('e salvandola si torna alla sua settimana', /\/weekly_summary\?settimana=2026-12-30$/.test(nuova.url()), true);

  console.log('\n— sul telefono —');
  await Promise.all([320, 360, 414].map(async larga => {
    const t = await apri('', null, { pagina: { viewport: { width: larga, height: 800 } } });
    const misura = () => t.evaluate(() => { const d = document.documentElement; return [d.scrollWidth - d.clientWidth, document.getElementById('riassunto').offsetTop]; });
    const a = await misura(); await t.click('#indietro'); await t.click('#indietro'); await attendi(t); const b = await misura();
    check(larga + 'px: niente esce, e cambiando settimana non salta', [a[0], b[0], b[1] - a[1]], [0, 0, 0]);
  }));

  await browser.close(); server.close();
})().catch(e => { fail++; console.error('  FAIL ' + e.stack); }).then(() => {
  console.log('\n' + (fail ? '  ' + fail + ' FALLITI su ' + (pass + fail) + '.' : '  Tutti i ' + pass + ' controlli di Pianifica superati.'));
  process.exit(fail ? 1 : 0);
});

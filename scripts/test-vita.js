#!/usr/bin/env node
/**
 * test-vita.js — il promemoria del girovita su Oggi
 *
 * Quando tocca (Corpo.toccaVita), poi la pagina vera: si scrive, si salta,
 * si sbaglia.
 *
 * Uso:  node scripts/test-vita.js
 */
'use strict';
const C = require('../public/js/corpo.js'), Finto = require('./finto-supabase.js');

let pass = 0, fail = 0;
function check(nome, avuto, atteso) {
  const a = JSON.stringify(avuto), e = JSON.stringify(atteso);
  if (a === e) { pass++; console.log('  ok   ' + nome); }
  else { fail++; console.error('  FAIL ' + nome + '\n       atteso ' + e + '\n       avuto  ' + a); }
}
const META = { cm: 97, entro: '2027-02-14' }, il = g => [{ date: g + 'T00:00:00+00:00', waist: 101.5 }];
const tocca = (ultima, oggi, meta) => C.toccaVita(ultima ? il(ultima) : [], meta === undefined ? META : meta, oggi);

console.log('\n— quando tocca —');
check('misurato la settimana scorsa: da lunedi si chiede', ['2026-12-21', '2026-12-24', '2026-12-27'].map(o => tocca('2026-12-15', o)), Array(3).fill('2026-12-21'));
check('fatto lunedi: a posto fino a domenica, poi si richiede', ['2026-12-21', '2026-12-27', '2026-12-28'].map(o => tocca('2026-12-21', o)), [null, null, '2026-12-28']);
check('fatto da venerdi in poi vale anche per la settimana dopo', ['2026-12-17', '2026-12-18', '2026-12-20'].map(g => tocca(g, '2026-12-21')), ['2026-12-21', null, null]);
check('mai misurato: si chiede', tocca(null, '2026-12-23'), '2026-12-21');
check('una riga col solo peso non e un girovita', C.toccaVita([{ date: '2026-12-23', weight: 90, waist: null }], META, '2026-12-23'), '2026-12-21');
check('senza obiettivo, o scaduto, no', [tocca(null, '2026-12-23', null), tocca(null, '2027-02-15')], [null, null]);
check('l ultimo giorno ancora si, e senza scadenza sempre', [tocca(null, '2027-02-14'), tocca(null, '2027-06-07', { cm: 97, entro: null })], ['2027-02-08', '2027-06-07']);
check('anche a cavallo dell anno', tocca('2026-12-20', '2027-01-01'), '2026-12-28');

(async function () {
  let chromium;
  try { ({ chromium } = require('playwright')); }
  catch (e) { console.log('\n  --   Playwright non installato: la prova nel browser si salta.'); return; }
  console.log('\n— sulla pagina —');
  const server = await Finto.servi(), porta = server.address().port, browser = await chromium.launch();
  const apri = (misure, altro) => Finto.apri(browser, porta, 'dashboard.html', { cambia: d => {
    d.body_measurements = misure.map(m => Object.assign({ user_id: 'u1' }, m)); if (altro) altro(d); } });
  const vede = p => p.locator('#vitaOggi').isVisible();
  const testo = (p, q) => p.locator(q).first().innerText().then(t => t.replace(/\s+/g, ' ').trim());
  const scritte = p => p.evaluate(() => window.__scritture.filter(x => x[0] === 'body_measurements'));
  const segna = async (p, v) => { await p.fill('#vitaCm', v); await p.click('.og-vita button'); await p.waitForTimeout(150); };
  const VECCHIA = [{ date: '2026-12-15T00:00:00+00:00', waist: 101.5, weight: 91 }];

  await Promise.all([
    (async () => {
      const p = await apri(VECCHIA);
      check('dice l ultimo e dove si vuole arrivare', await testo(p, '#vitaOggi .vs-testo'), 'L’ultimo è 101,5 cm, martedì 15 dicembre. L’obiettivo è scendere sotto 97 cm.');
      for (const v of ['', 'boh', '10', '1008']) await segna(p, v);
      check('un numero che non e un girovita non si salva', [(await scritte(p)).length, await testo(p, '#vitaCome')], [0, 'Scrivi i centimetri, per esempio 98,5.']);
      await segna(p, '100,8');
      check('si salva con la data di oggi, senza toccare il peso', await scritte(p), [['body_measurements', 'upsert', { user_id: 'u1', date: '2026-12-23', waist: 100.8 }]]);
      check('e si vede il cambio', await testo(p, '#vitaOggi'), 'Girovita: 100,8 cm 0,7 cm in meno dell’ultima volta. All’obiettivo mancano 3,8 cm. Vedi l’andamento');
      check('nessun errore nella pagina', p.errori, []);
    })(),
    (async () => {
      const p = await apri(VECCHIA);
      await p.click('#vitaSalta');
      check('saltare lo toglie, e non scrive', [await vede(p), (await scritte(p)).length], [false, 0]);
      await p.reload(); await p.waitForTimeout(350);
      check('e per questa settimana non torna', await vede(p), false);
      await p.clock.setFixedTime(new Date('2026-12-28T08:00:00+01:00')); await p.reload(); await p.waitForTimeout(350);
      check('lunedi si', await vede(p), true);
    })(),
    (async () => {
      const p = await apri([], d => { d.__rifiuta = ['body_measurements', 1]; });
      await segna(p, '96.5');
      check('se non si salva lo dice e il numero resta', [await testo(p, '#vitaCome'), await p.inputValue('#vitaCm'), await p.isEnabled('.og-vita button')], ['Non salvato. Riprova.', '96.5', true]);
      await p.click('.og-vita button'); await p.waitForTimeout(150);
      check('la prima misura, gia sotto', await testo(p, '#vitaOggi .vs-testo'), 'La prima misura è segnata. Sei sotto l’obiettivo. Vedi l’andamento');
    })(),
    (async () => {
      const casi = [['gia misurato', await apri([{ date: '2026-12-21', waist: 101 }])], ['senza obiettivo', await apri(VECCHIA, d => { d.specific_goals = []; })],
        ['senza la migrazione 011', await apri(VECCHIA, d => { d.__manca = ['waist']; })], ['se non si legge', await apri(VECCHIA, d => { d.__guasto = ['body_measurements']; })]];
      for (const [n, p] of casi) check(n + ' non c e, e Oggi si apre lo stesso', [await vede(p), /Soglia/.test(await testo(p, '#todayBody')), p.errori], [false, true, []]);
    })()
  ]);
  await browser.close(); server.close();
})().catch(e => { fail++; console.error('  FAIL ' + e.stack); }).then(() => {
  console.log('\n' + (fail === 0 ? `  Tutti i ${pass} controlli del girovita superati.` : `  ${fail} FALLITI su ${pass + fail}.`));
  process.exit(fail === 0 ? 0 : 1);
});

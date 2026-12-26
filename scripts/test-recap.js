#!/usr/bin/env node
/**
 * test-recap.js — "Il tuo 2026"
 *
 * Prima i conti (recap-conti.js), con casi piccoli di cui si sa la
 * risposta; poi la pagina vera, compresa l'immagine da condividere.
 *
 * Uso:  node scripts/test-recap.js
 */
'use strict';
process.env.TZ = 'Europe/Rome';
globalThis.PlanDays = require('../public/js/plan-days.js');
const R = require('../public/js/recap-conti.js'), Conti = require('../public/js/conti.js'), Finto = require('./finto-supabase.js');
const H = { zoneOf: b => (b < 133 ? 1 : b < 146 ? 2 : b < 158 ? 3 : b < 170 ? 4 : 5), timeInZones: () => null }, P = { maxHr: 182, restHr: 53 };

let pass = 0, fail = 0;
function check(nome, avuto, atteso) {
  const a = JSON.stringify(avuto), e = JSON.stringify(atteso);
  if (a === e) { pass++; console.log('  ok   ' + nome); }
  else { fail++; console.error('  FAIL ' + nome + '\n       atteso ' + e + '\n       avuto  ' + a); }
}
const s = (quando, min, km, fc, nome, tipo, altro) => ({ id: quando, completed_at: quando, actual_duration: min, distance: km, heart_rate_avg: fc,
  workout_plans: Object.assign({ name: nome || 'Corsa', activity_type: tipo || 'running' }, altro) });
const g = (n, mese) => '2026-' + String(mese || 3).padStart(2, '0') + '-' + String(n).padStart(2, '0') + 'T07:00:00Z';
const fai = (v, m, oggi) => R.fai(v, m || [], 2026, oggi || '2026-12-23', P, H);

console.log('\n— quale anno, e cosa ci sta dentro —');
check('a gennaio si guarda ancora l anno finito', ['2026-12-31', '2027-01-01', '2027-01-31', '2027-02-01'].map(R.annoDaMostrare), [2026, 2026, 2026, 2027]);
check('conta il giorno di chi corre: Capodanno a mezzanotte e mezza', fai([s('2025-12-31T23:30:00Z', 10, 1), s('2026-12-31T23:30:00Z', 10, 1)]).totali.n, 1);
const misto = [s(g(1), 60, 10, 140), s(g(1, 5), 30, 5, 140), s(g(2, 5), 45, 20, 100, 'Bici', 'cycling')];
check('i chilometri sono di corsa, le ore di tutto: come in Statistiche', [fai(misto).totali.km, fai(misto).totali.min, Conti.totali(misto).km], [15, 135, 15]);
check('dodici mesi, e quelli che devono arrivare si sanno', [fai(misto, [], '2026-10-05').mesi.length, fai(misto, [], '2026-10-05').mesi.filter(m => m.futuro).map(m => m.mese), fai(misto).mesi[4].km], [12, [10, 11], 5]);
check('un anno cominciato a meta si dichiara', [fai(misto).comincia, fai([s(g(20, 1), 30, 5)]).comincia], ['2026-03-01', null]);

console.log('\n— la trama —');
const giorno = v => Object.values(fai(v).giorni)[0];
check('due sedute nello stesso giorno: i minuti si sommano', giorno([s(g(1), 30, 5, 140), s('2026-03-01T17:00:00Z', 20, null, 100, 'Pesi', 'gym')]).min, 50);
check('il colore e della parte forte, se dura almeno un quinto', [giorno([s(g(1), 50, 8, 140, 'x', 'running', { garmin_zone_seconds: [null, 600, 1700, 0, 700, 0] })]).z, giorno([s(g(1), 50, 8, 140, 'x', 'running', { garmin_zone_seconds: [null, 600, 2300, 0, 100, 0] })]).z], [4, 2]);
check('solo palestra, e senza battito', [giorno([s(g(1), 40, null, 120, 'Pesi', 'gym')]).z, giorno([s(g(1), 40, 5, null)]).z], ['forza', 1]);

console.log('\n— serie, gare, motore —');
const fila = [1, 2, 3, 5, 6, 7, 8, 20].map(n => s(g(n), 30, 5));
check('la serie piu lunga', fai(fila).serie, { n: 4, da: '2026-03-05', a: '2026-03-08' });
check('a cavallo di due mesi e dell ora legale', fai([s('2026-03-28T07:00:00Z', 30, 5), s('2026-03-29T07:00:00Z', 30, 5), s('2026-03-30T07:00:00Z', 30, 5), s('2026-03-31T07:00:00Z', 30, 5), s('2026-04-01T07:00:00Z', 30, 5)]).serie.n, 5);
check('due giorni di fila non sono una serie', fai(fila.slice(0, 2)).serie, null);
const nomi = ['27 Settembre – Gara 10K Alghero', '18 Ottobre – Gara 10K Assemini (B-race)', '29 Novembre – GARA: Sinis Run 10 km (Cabras, ore 9:00)', "13 Ottobre – Corsa qualità: 3 x 6' a ritmo gara (Z4)", '16 Settembre – Test 5K a ritmo gara', "6 Dicembre – Corsa lunga Z1-Z2 (50', post-gara)", 'Oristano - Mezza Maratona del Giudicato (10 km)', 'Oristano - Prep. mezza maratona'];
check('le gare, e non le corse che le nominano', fai(nomi.map((n, i) => s(g(i + 1), 55, 10, 165, n))).gare.map(x => x.titolo.replace(/\u00A0/g, ' ')), ['10K Alghero', '10K Assemini', 'Sinis Run 10 km', 'Mezza Maratona del Giudicato']);
const facili = (n, da, passo, fc) => Array.from({ length: n }, (_, i) => s(new Date(Date.UTC(2026, 0, da + i * 2, 7)).toISOString(), passo * 6, 6, fc));
check('il passo a parita di battito, prima e dopo', (m => [m.prima.passo, m.dopo.passo, m.prima.fc, m.dopo.n])(fai(facili(10, 1, 7, 140).concat(facili(10, 200, 6.5, 141))).motore), [420, 390, 140, 10]);
check('le corse forti non c entrano', fai(facili(10, 1, 7, 140).concat(facili(10, 200, 6.5, 141), facili(10, 300, 5, 165))).motore.dopo.passo, 390);
check('troppo poche, o troppo vicine: non si dice niente', [fai(facili(4, 1, 7, 140).concat(facili(4, 200, 6, 140))).motore, fai(facili(20, 1, 7, 140)).motore], [null, null]);
const notte = (m, n, v) => Array.from({ length: n }, (_, i) => ({ metric_date: '2026-' + m + '-' + String(i + 1).padStart(2, '0'), resting_hr: v, sleep_minutes: null, hrv_rmssd: null }));
check('le notti: media, primo e ultimo mese pieno', fai([], notte('01', 20, 56).concat(notte('11', 20, 52), notte('12', 5, 90))).notti.riposo, { n: 45, media: (20 * 56 + 5 * 90 + 20 * 52) / 45, prima: { mese: 0, v: 56 }, dopo: { mese: 10, v: 52 } });
check('con poche notti si tace', fai([], notte('01', 20, 56)).notti, { sonno: null, riposo: null, variabilita: null });

// ── La pagina ────────────────────────────────────────────────────

(async function () {
  let chromium;
  try { ({ chromium } = require('playwright')); }
  catch (e) { console.log('\n  --   Playwright non installato: la prova nel browser si salta.'); return; }
  console.log('\n— la pagina —');
  const server = await Finto.servi(), porta = server.address().port, browser = await chromium.launch();
  const apri = async (cambia, o) => { const p = await Finto.apri(browser, porta, 'recap.html', Object.assign({ cambia }, o)); p.setDefaultTimeout(6000); return p; };
  const testo = (p, q) => p.locator(q).first().innerText().then(t => t.replace(/[\s\u00A0]+/g, ' ').trim());
  const gare = d => { Finto.storiaPiena(d); d.completed_workouts.push(s('2026-09-27T07:32:00Z', 58, 10.1, 172, nomi[0]), s('2026-11-29T08:01:00Z', 55, 10, 169, nomi[2])); };
  await Promise.all([
    (async () => {
      const p = await apri(gare);
      const atteso = Conti.totali(Finto.dati(gare).completed_workouts);
      check('lo stesso totale delle Statistiche', [await testo(p, '#grande'), await testo(p, '#totali')], [Math.round(atteso.km) + ' km', 'sedute ' + atteso.n + ' ore ' + Math.round(atteso.min / 60) + ' giorni attivi ' + atteso.attivi]);
      check('la firma c e', /Realizzato da Di Dio Pietro/.test(await testo(p, '.vs-firma')), true);
      check('un tratto per ogni giorno dell anno', [await p.locator('#trama i').count(), await p.locator('#trama i[data-z]').count()], [365, atteso.attivi]);
      check('si dice da quando cominciano i dati, e che l anno non e finito', await testo(p, '#avviso'), 'Nell’app il tuo 2026 comincia il 29 giugno. Se ti sei allenato prima, cerca le sedute su Garmin dall’Archivio. L’anno non è finito: i numeri si aggiornano fino al 31 dicembre.');
      check('le gare e il confronto', [await testo(p, '#titoloGare'), await testo(p, '#fraseGare')], ['Le 2 gare', 'Dalla prima all’ultima, 15 secondi al chilometro in meno.']);
      const [d] = await Promise.all([p.waitForEvent('download'), p.click('#condividi')]);
      const b = require('fs').readFileSync(await d.path());
      check('l immagine e un PNG 1080 x 1350', [d.suggestedFilename(), b.readUInt32BE(16), b.readUInt32BE(20)], ['il-mio-2026.png', 1080, 1350]);
      check('nessun errore', p.errori, []);
    })(),
    (async () => {
      const p = await apri(gare);
      await p.evaluate(() => { window.__mandati = []; navigator.canShare = () => true; navigator.share = x => { window.__mandati.push(x.files[0].name + ' ' + x.files[0].type); return Promise.resolve(); }; });
      await p.click('#condividi'); await p.waitForFunction(() => window.__mandati.length);
      check('sul telefono si apre la condivisione', await p.evaluate(() => window.__mandati), ['il-mio-2026.png image/png']);
      await p.evaluate(() => { navigator.share = () => Promise.reject(Object.assign(new Error('no'), { name: 'AbortError' })); });
      let scaricato = 0; p.on('download', () => { scaricato++; });
      await p.click('#condividi'); await p.waitForFunction(() => !document.getElementById('condividi').disabled); await p.waitForTimeout(150);
      check('se ci si ripensa non succede niente', [scaricato, await p.textContent('#condivisa')], [0, '']);
    })(),
    (async () => {
      const v = await apri(d => { d.completed_workouts = []; });
      check('un anno vuoto spiega cosa fare', [await testo(v, '#avviso'), await v.locator('#corpo').isVisible()], ['Nell’app non ci sono sedute del 2026. Puoi cercarle su Garmin dall’Archivio.', false]);
      const m = await apri(d => { gare(d); d.__manca = ['hr_series', 'garmin_zone_seconds']; d.__guasto = ['daily_metrics']; });
      check('senza le migrazioni e senza le notti il recap si fa lo stesso', [await m.locator('#corpo').isVisible(), m.errori], [true, []]);
      const g = await apri(d => { d.__guasto = ['completed_workouts']; });
      check('se non si legge lo dice', await testo(g, '#avviso'), 'Non sono riuscito a leggere gli allenamenti. Ricarica la pagina.');
      const solo = await apri(d => { d.completed_workouts = [s(g0, 90, null, 110, 'Pesi', 'gym')]; });
      check('senza corse valgono le ore, e i pezzi vuoti non si mostrano', [await testo(solo, '#grande'), await solo.locator('#sezGare').isVisible(), solo.errori], ['2 ore', false, []]);
      const st = await Finto.apri(browser, porta, 'stats.html', { cambia: gare });
      check('da Statistiche ci si arriva', [await testo(st, '#vaiAnno strong'), await st.getAttribute('#vaiAnno', 'href')], ['Il tuo 2026', '/recap']);
    })()
  ]);
  await browser.close(); server.close();
})().catch(e => { fail++; console.error('  FAIL ' + (e.stack || e)); }).then(() => {
  console.log('\n' + (fail === 0 ? `  Tutti i ${pass} controlli del recap superati.` : `  ${fail} FALLITI su ${pass + fail}.`));
  process.exit(fail === 0 ? 0 : 1);
});
const g0 = '2026-03-01T07:00:00Z';

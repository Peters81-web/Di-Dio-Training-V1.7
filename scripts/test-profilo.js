#!/usr/bin/env node
/**
 * test-profilo.js — la pagina Profilo
 *
 * Prima i conti (corpo.js), poi la pagina vera: si modifica, si salva, e si
 * guarda cosa finirebbe nel database. Conta soprattutto quello che NON ci
 * deve finire: misure mai prese, e un profilo vuoto sopra quello vero.
 *
 * Uso:  node scripts/test-profilo.js
 */
'use strict';
const C = require('../public/js/corpo.js');
const Finto = require('./finto-supabase.js');

let pass = 0, fail = 0;
function check(nome, avuto, atteso) {
  const a = JSON.stringify(avuto), e = JSON.stringify(atteso);
  if (a === e) { pass++; console.log('  ok   ' + nome); }
  else { fail++; console.error('  FAIL ' + nome + '\n       atteso ' + e + '\n       avuto  ' + a); }
}
const m = (g, weight, altro) => Object.assign({ id: 'm' + g, user_id: 'u1', date: g + 'T00:00:00+00:00', weight: weight || null,
  height: null, body_fat: null, muscle_mass: null, notes: null }, altro);
const MISURE = [m('2026-12-21', 86.4, { notes: 'a digiuno <b>x</b>' }), m('2026-12-20', 86.9), m('2026-11-30', 87.9), m('2026-07-06', 90.4, { height: 182 })];

console.log('\n— i conti —');
check('ogni misura si cerca per conto suo', [C.ultimo(MISURE, 'weight'), C.ultimo(MISURE, 'height'), C.ultimo(MISURE, 'body_fat')],
  [{ valore: 86.4, giorno: '2026-12-21' }, { valore: 182, giorno: '2026-07-06' }, null]);
check('si confronta con almeno una settimana prima, e si dice quando', C.variazione(MISURE, 'weight'), { di: -1.5, da: '2026-11-30' });
check('se non c e, con la piu vecchia che c e', C.variazione(MISURE.slice(0, 2), 'weight'), { di: -0.5, da: '2026-12-20' });
check('con una sola misura nessuna variazione', C.variazione(MISURE.slice(0, 1), 'weight'), null);
const vita = (...v) => v.map(([g, cm]) => m(g, null, { waist: cm }));
const LUNEDI = vita(['2026-12-15', 101.5], ['2026-12-28', 100.4], ['2027-01-04', 99.8], ['2027-01-11', 99.2]);
check('girovita: la media e delle ultime due settimane, non di tutto', C.media2Settimane(LUNEDI, 'waist'), 99.5);
check('una misura sola non fa media', [C.media2Settimane(LUNEDI.slice(0, 2), 'waist') === 101, C.media2Settimane(vita(['2026-12-15', 101.5], ['2026-12-29', 100]), 'waist')], [true, null]);
const OB = 'Circonferenza vita sotto 97 cm (partenza 101,5 cm il 15/12/2026, all\'ombelico). Misura ogni lunedì.';
check('l obiettivo si legge da come e scritto', C.obiettivoVita([{ description: 'Mezza Maratona, vita di squadra 21 km' }, { description: OB, target_date: '2027-02-14T00:00:00+00:00' }]), { cm: 97, entro: '2027-02-14' });
check('anche detto in altro modo, e senza data', C.obiettivoVita([{ description: 'Girovita: 96,5 cm' }]), { cm: 96.5, entro: null });
check('raggiunto o senza numero, niente', C.obiettivoVita([{ description: OB, completed: true }, { description: 'Ridurre il girovita' }]), null);
check('gli anni si compiono il giorno giusto', ['2026-05-09', '2026-05-10', '2027-05-09'].map(o => C.eta('1981-05-10', o)), [44, 45, 45]);
check('senza data di nascita niente eta', C.eta(null, '2026-05-10'), null);
check('BMI', [C.bmi(89, 182), C.bmi(89, null)], [26.9, null]);
check('i confini delle zone', ['118, 133 146;159,171', '', '118, 133, 146, 159', '118, 133, 133, 159, 171', '118, 133, x, 159, 171'].map(C.confini),
  [{ ok: true, valori: [118, 133, 146, 159, 171] }, { ok: true, valori: null }, { ok: false, valori: null }, { ok: false, valori: null }, { ok: false, valori: null }]);

(async function () {
  let chromium;
  try { ({ chromium } = require('playwright')); }
  catch (e) { console.log('\n  --   Playwright non installato: la prova nel browser si salta.'); return; }
  const server = await Finto.servi(), porta = server.address().port, browser = await chromium.launch();
  const pieno = d => {
    Object.assign(d.profiles[0], { full_name: 'Prova Di Prova', gender: 'maschio', hr_zone_lowers: [118, 133, 146, 159, 171],
      fitness_goals: { level: 'intermedio', duration: '45', equipment: 'casa_base', frequency: '5+', primary_goal: 'resistenza', target_weight: 80, altro: 'resta' } });
    d.body_measurements = MISURE;
  };
  const apri = (cambia, o) => Finto.apri(browser, porta, 'profile.html', Object.assign({ cambia: d => { pieno(d); if (cambia) cambia(d); } }, o));
  const testo = (p, q) => p.locator(q).first().innerText().then(t => t.replace(/[\s\u00A0]+/g, ' ').trim());
  const scritto = p => p.evaluate(() => window.__scritture.splice(0));
  const salva = async (p, f) => { await p.click(f + ' [type="submit"]'); await p.waitForTimeout(150); };
  const p = await apri();

  console.log('\n— la pagina —');
  check('chi sei', await testo(p, '#chi'), 'Prova Di Prova anni 45 cm 182 kg 86,4 BMI 26,1 Modifica il profilo');
  check('il peso, col confronto e l obiettivo', await testo(p, '#pesoOra'), '86,4 kg il 21 dicembre, 1,5 kg in meno del 30 novembre Mancano 6,4 kg all’obiettivo di 80.');
  check('le zone sono quelle copiate da Garmin', [await p.locator('.pr-zone strong').allInnerTexts(), /copiati da Garmin/.test(await testo(p, '#zone .vs-nota'))],
    [['118–132', '133–145', '146–158', '159–170', 'da 171'], true]);
  check('come ti alleni', await testo(p, '#abitudini'), 'Obiettivo Più resistenza Livello Intermedio Sedute a settimana 5 o più Durata 45 minuti Attrezzatura Attrezzi base a casa');
  check('l account', await testo(p, '#account'), 'Email prova@example.com Iscrizione 10 maggio');
  check('la firma c e', /Realizzato da Di Dio Pietro/.test(await testo(p, '.vs-firma')), true);
  check('un punto per misura, e la linea dell obiettivo', [await p.locator('.st-punto').count(), await testo(p, '.st-traguardo')], [4, 'obiettivo 80']);
  await p.focus('.st-piano'); await p.keyboard.press('ArrowLeft');
  check('le frecce leggono le altre', await testo(p, '#lettoPeso'), '86,9 kg 20 dicembre');
  await p.click('#periodoPeso [data-v="30"]');
  check('il periodo stringe', await p.locator('.st-punto').count(), 3);
  await p.click('#storico summary');
  check('le misure, dalla piu recente, e le note restano testo', [await p.locator('#wtHistoryList li').allInnerTexts().then(v => v[0].replace(/\s+/g, ' ')), await p.locator('#wtHistoryList b').count()],
    ['86,4 kg 21 dicembre, a digiuno <b>x</b> Elimina', 0]);

  console.log('\n— modificare il profilo —');
  await p.click('#chi [data-modifica]');
  await salva(p, '#editProfileForm');
  const w = await scritto(p);
  check('salvando senza toccare niente non nasce nessuna misura', w.map(x => x[0] + ' ' + x[1]), ['profiles upsert']);
  const v = w[0][2];
  check('e il profilo resta quello', [v.id, v.full_name, v.birthdate, v.gender, v.max_heart_rate, v.resting_heart_rate, v.hr_zone_lowers],
    ['u1', 'Prova Di Prova', '1981-05-10', 'maschio', 182, 53, [118, 133, 146, 159, 171]]);
  check('comprese le preferenze che la pagina non mostra', v.fitness_goals,
    { level: 'intermedio', duration: '45', equipment: 'casa_base', frequency: '5+', primary_goal: 'resistenza', target_weight: 80, altro: 'resta' });
  check('la finestra si chiude e lo dice', [await p.locator('#editProfileModal').isVisible(), /Profilo salvato/.test(await testo(p, '.toast'))], [false, true]);
  await p.click('#sezZone [data-modifica]');
  check('da "Le tue zone" si arriva al campo giusto', await p.evaluate(() => document.activeElement.id), 'editMaxHr');
  await p.fill('#editZoneLowers', '118, 133, 120, 159, 171'); await salva(p, '#editProfileForm');
  check('zone scritte male: si resta li e si spiega', [await p.locator('#editProfileModal').isVisible(), /5 numeri crescenti/.test(await testo(p, '#editProfileModal [data-errore]')), await scritto(p)], [true, true, []]);
  await p.fill('#editZoneLowers', ''); await p.fill('#editMaxHr', '100'); await p.fill('#editRestHr', '70'); await salva(p, '#editProfileForm');
  check('massima troppo vicina al riposo: detto prima del database', [/oltre 40/.test(await testo(p, '#editProfileModal [data-errore]')), await scritto(p)], [true, []]);
  await p.fill('#editMaxHr', '185'); await p.fill('#editRestHr', '50'); await p.fill('#editHeight', '181'); await salva(p, '#editProfileForm');
  const w2 = await scritto(p);
  check('l altezza cambiata si scrive da sola, senza peso', [w2[0][2].hr_zone_lowers, w2[0][2].max_heart_rate, w2[1]],
    [null, 185, ['body_measurements', 'upsert', { user_id: 'u1', date: '2026-12-23', height: 181 }]]);

  console.log('\n— le misure —');
  await p.click('#nuovaMisura');
  check('parte da oggi', await p.inputValue('#wtDate'), '2026-12-23');
  await salva(p, '#misuraForm');
  check('vuota non si salva', [/almeno una misura/.test(await testo(p, '#misuraModal [data-errore]')), await scritto(p)], [true, []]);
  await p.fill('#wtDate', '2026-12-25'); await p.fill('#wtWeight', '86.1'); await salva(p, '#misuraForm');
  check('ne nel futuro', [/futuro/.test(await testo(p, '#misuraModal [data-errore]')), await scritto(p)], [true, []]);
  await p.fill('#wtDate', '2026-12-22');
  await p.evaluate(() => { const b = document.querySelector('#misuraForm [type="submit"]'); b.click(); b.click(); }); await p.waitForTimeout(150);
  check('solo i campi scritti, cosi gli altri restano; e una volta sola', await scritto(p), [['body_measurements', 'upsert', { user_id: 'u1', date: '2026-12-22', weight: 86.1 }]]);
  await p.locator('[data-elimina]').first().click(); await p.click('.app-confirm-cancel'); await p.waitForTimeout(250);
  check('annullando non si elimina', await scritto(p), []);
  await p.locator('[data-elimina]').first().click(); await p.click('.app-confirm-ok'); await p.waitForTimeout(250);
  check('confermando si', (await scritto(p)).map(x => x.slice(0, 2)), [['body_measurements', 'delete']]);

  console.log('\n— il girovita —');
  const conVita = righe => d => { d.body_measurements = righe.concat(MISURE.map(x => Object.assign({}, x, { waist: null }))); d.specific_goals = [{ user_id: 'u1', description: OB, target_date: '2027-02-14T00:00:00Z', completed: false }]; };
  const gen = { adesso: '2027-01-11T08:00:00+01:00' };
  const [c1, c0, sotto, pari, senza] = await Promise.all([apri(conVita(LUNEDI), gen), apri(conVita([])), apri(conVita(vita(['2027-01-04', 97.2], ['2027-01-11', 96.4])), gen),
    apri(conVita(vita(['2027-01-11', 97])), gen), apri(d => { conVita([])(d); d.body_measurements.forEach(x => { delete x.waist; }); d.__manca = ['waist']; })]);
  check('ultima misura, confronto, media e quanto manca', await testo(c1, '#vitaOra'),
    '99,2 cm oggi, 0,6 cm in meno del 4 gennaio Media di 2 settimane: 99,5 cm. Mancano 2,5 cm all’obiettivo di 97, entro il 14 febbraio.');
  check('il grafico, con la linea dei 97', [await c1.locator('#graficoGirovita .st-punto').count(), await testo(c1, '#graficoGirovita .st-traguardo')], [4, 'obiettivo 97']);
  check('il peso non si mescola', await c1.locator('#graficoPeso .st-punto').count(), 4);
  check('prima della prima misura si dice dove si va', await testo(c0, '#vitaOra'), 'Nessuna misura. L’obiettivo è scendere sotto 97 cm entro il 14 febbraio 2027.');
  check('conta la media: 96,8 e sotto', /Media di 2 settimane: 96,8 cm\. Sei sotto i 97 cm/.test(await testo(sotto, '#vitaOra')), true);
  check('a 97 tondi non ci si e ancora', /scendere sotto 97/.test(await testo(pari, '#vitaOra')), true);
  await c0.click('#nuovaVita');
  check('il pulsante porta al suo campo', await c0.evaluate(() => document.activeElement.id), 'wtWaist');
  await c0.fill('#wtWaist', '101.5'); await c0.fill('#wtDate', '2026-12-15'); await salva(c0, '#misuraForm');
  check('si salva da solo, col suo giorno', await scritto(c0), [['body_measurements', 'upsert', { user_id: 'u1', date: '2026-12-15', waist: 101.5 }]]);
  await c1.click('#storico summary');
  check('e sta nell elenco', await c1.locator('#wtHistoryList strong').first().innerText().then(x => /^Girovita \d/.test(x)) || (await c1.locator('#wtHistoryList').innerText()).includes('Girovita 99,2 cm'), true);
  check('senza la migrazione il resto funziona e lo si dice', [/migrazione 011/.test(await testo(senza, '#vitaOra')), await senza.locator('#nuovaVita').isVisible(), /^86,4 kg/.test(await testo(senza, '#pesoOra'))], [true, false, true]);
  await senza.click('#nuovaMisura');
  check('e il campo non promette niente', await senza.locator('#wtWaist').isVisible(), false);
  check('nessun errore', [c1, c0, sotto, pari, senza].flatMap(x => x.errori), []);

  console.log('\n— account —');
  await p.click('#changePasswordBtn'); await p.fill('#newPassword', 'abcdef'); await p.fill('#confirmPassword', 'abcdeg'); await salva(p, '#changePasswordForm');
  check('password diverse: no', [/non coincidono/.test(await testo(p, '#changePasswordModal [data-errore]')), await scritto(p)], [true, []]);
  await p.fill('#confirmPassword', 'abcdef'); await salva(p, '#changePasswordForm');
  check('uguali: si', await scritto(p), [['auth', 'updateUser', { password: 'abcdef' }]]);
  await p.click('#dzOpen');
  check('eliminare tutto chiede la parola', await p.isDisabled('#dzConfirm'), true);
  await p.fill('#dzInput', 'elimina'); check('quella esatta', await p.isDisabled('#dzConfirm'), true);
  await p.keyboard.press('Escape');
  check('ed Esc annulla senza toccare niente', [await p.locator('#dzModal').count(), await scritto(p)], [0, []]);
  await p.click('#dzOpen'); await p.fill('#dzInput', 'ELIMINA'); await p.click('#dzConfirm'); await p.waitForTimeout(150);
  check('confermando, le tabelle dichiarate e non altre', (await scritto(p)).map(x => x[1] + ' ' + x[0]),
    ['delete workout_plans', 'delete completed_workouts', 'delete weekly_summaries', 'delete body_measurements', 'delete user_preferences', 'delete coach_messages']);
  check('nessun errore nella pagina', p.errori, []);

  console.log('\n— Garmin —');
  const g = await apri(); let lascia, chieste = 0;
  await g.route('**/api/garmin/sync', async r => { chieste++; await new Promise(k => { lascia = k; }); await r.fulfill({ status: 500, json: { error: 'Garmin non risponde.' } }); });
  await g.click('#garminRecentBtn'); await g.waitForTimeout(100); await g.click('.pr-periodo summary');
  check('mentre scarica sono spenti tutti e due i pulsanti', [await g.isDisabled('#garminRecentBtn'), await g.isDisabled('#garminSyncBtn')], [true, true]);
  lascia(); await g.waitForTimeout(200);
  check('l errore si legge, e si puo riprovare', [await testo(g, '#garminResult'), await g.isDisabled('#garminRecentBtn'), chieste], ['Garmin non risponde.', false, 1]);

  console.log('\n— quando manca qualcosa —');
  const [guasto, vuoto, manca] = await Promise.all([
    apri(d => { d.__guasto = ['profiles']; }), apri(d => { d.profiles = []; d.body_measurements = []; }), apri(d => { d.__manca = ['hr_zone_lowers']; delete d.profiles[0].hr_zone_lowers; })]);
  check('lettura fallita: niente finestra vuota da salvare sopra il profilo vero', [await testo(guasto, '#chi'), await guasto.locator('[data-modifica]:visible').count()],
    ['Non sono riuscito a leggere il profilo. Ricarica la pagina.', 0]);
  check('profilo mai scritto: si puo cominciare', [await testo(vuoto, '#chi .vs-titolo'), await testo(vuoto, '#pesoOra'), await vuoto.locator('#graficoPeso').isVisible(), vuoto.errori], ['Il tuo profilo', 'Nessun peso registrato.', false, []]);
  await manca.click('#chi [data-modifica]'); await manca.fill('#editMaxHr', '186'); await salva(manca, '#editProfileForm');
  const wm = (await scritto(manca)).pop()[2];
  check('una colonna che manca non porta via le altre', [wm.max_heart_rate, 'hr_zone_lowers' in wm, /Profilo salvato\./.test(await testo(manca, '.toast'))], [186, false, true]);

  console.log('\n— sul telefono —');
  await Promise.all([320, 360, 414].map(async larga => {
    const t = await apri(null, { pagina: { viewport: { width: larga, height: 800 } } });
    const guai = await t.evaluate(() => {
      const d = document.documentElement, v = d.scrollWidth > d.clientWidth ? ['pagina +' + (d.scrollWidth - d.clientWidth)] : [];
      const z = [...document.querySelectorAll('.pr-zone strong')].map(x => { const r = document.createRange(); r.selectNodeContents(x); return r.getBoundingClientRect(); });
      z.forEach((r, i) => { if (i && r.left < z[i - 1].right + 1) v.push('zone sovrapposte ' + i); if (i && Math.abs(r.top - z[0].top) > 1) v.push('zone disallineate ' + i); });
      const k = [...document.querySelectorAll('#chi dd')].map(x => x.getBoundingClientRect().top);
      if (new Set(k.map(Math.round)).size > 1) v.push('i numeri vanno a capo');
      return v;
    });
    await t.click('#chi [data-modifica]');
    if (await t.evaluate(() => { const c = document.querySelector('#editProfileModal .modal-content'); return c.scrollWidth > c.clientWidth; })) guai.push('la finestra scorre di lato');
    check(larga + 'px', guai, []);
  }));

  await browser.close(); server.close();
})().catch(e => { fail++; console.error('  FAIL ' + e.stack); }).then(() => {
  console.log('\n' + (fail ? '  ' + fail + ' FALLITI su ' + (pass + fail) + '.' : '  Tutti i ' + pass + ' controlli del Profilo superati.'));
  process.exit(fail ? 1 : 0);
});

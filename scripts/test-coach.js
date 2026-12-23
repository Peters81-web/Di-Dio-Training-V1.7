#!/usr/bin/env node
/**
 * test-coach.js — la pagina Coach
 *
 * La pagina vera con lo storico di dicembre 2026 e una risposta dell'AI
 * scritta come la scrive il modello: si genera, si legge, si salva, e si
 * guarda cosa finirebbe nel database. Poi tutto quello che puo' andare
 * storto. La lettura del testo, riga per riga, e' in test-plan-days.js.
 *
 * Uso:  node scripts/test-coach.js
 */
'use strict';
const Finto = require('./finto-supabase.js');

let pass = 0, fail = 0;
function check(nome, avuto, atteso) {
  const a = JSON.stringify(avuto), e = JSON.stringify(atteso);
  if (a === e) { pass++; console.log('  ok   ' + nome); }
  else { fail++; console.error('  FAIL ' + nome + '\n       atteso ' + e + '\n       avuto  ' + a); }
}

const PIANO = `Hai corso a **137 bpm** di media: la qualità resta una volta sola.

### Giorno 1 — 24/12/2026: Corsa facile Z2
#### Riscaldamento (10 minuti)
- 10 min di corsa lenta in Z1
#### Fase Principale (25 minuti)
- 25 min di corsa in Z2
#### Defaticamento (5 minuti)
- 5 min di camminata

### Giorno 2 — 25/12/2026: Riposo attivo
Camminata tranquilla.

### Giorno 3 — 26/12/2026: Palestra – Parte alta e core
#### Riscaldamento (5-10 minuti)
- Mobilità di spalle
#### Fase Principale (30 minuti)
| Esercizio | Serie |
|---|---|
| Trazioni negative | 3 |

### Giorno 4 — 27/12/2026: Corsa a intervalli: 5 x 3 minuti
#### Riscaldamento (15 minuti)
- 15 min di corsa facile in Z1
#### Fase Principale (25 minuti)
- 5 x 3 min in Z4 a 5:20/km, recupero 2 min di corsetta
#### Defaticamento (10 minuti)
- 10 min di corsa lenta in Z1
#### Note e Consigli
Attento <img src=x onerror="window.__preso=1"> al fondo.
`;

(async function () {
  let chromium;
  try { ({ chromium } = require('playwright')); }
  catch (e) { console.log('\n  --   Playwright non installato: la prova nel browser si salta.'); return; }
  const server = await Finto.servi(), porta = server.address().port, browser = await chromium.launch();
  /** risposte: una per richiesta, l'ultima si ripete. Le richieste arrivate stanno in p.chieste. */
  const apri = async (risposte, o) => {
    const p = await Finto.apri(browser, porta, 'ai-trainer.html', Object.assign({ cambia: Finto.storiaPiena }, o));
    p.chieste = [];
    await p.route('**/api/generate-plan', async r => {
      p.chieste.push(r.request().postDataJSON());
      const x = risposte[Math.min(p.chieste.length, risposte.length) - 1];
      if (x.dopo) await x.dopo;
      await (x.cade ? r.abort() : r.fulfill(x));
    });
    return p;
  };
  const buona = { json: { text: PIANO } };
  const testo = (p, q) => p.locator(q).first().innerText().then(t => t.replace(/[\s\u00A0]+/g, ' ').trim());
  const acceso = (p, g) => p.locator('[data-target="' + g + '"] [aria-pressed="true"]').allInnerTexts();
  const genera = async (p, t) => { await p.fill('#aiPrompt', t || 'Mezza a febbraio'); await p.click('#generatePlanBtn'); await p.waitForTimeout(250); };
  const vede = (p, q) => p.locator(q).isVisible();

  console.log('\n— prima di chiedere —');
  let lascia; const p = await apri([{ dopo: new Promise(r => { lascia = r; }), json: { text: PIANO } }]);
  check('parte dall attivita che si fa di piu', [await acceso(p, 'activityType'), await p.inputValue('#activityType')], [['Corsa'], 'running']);
  check('la gara e il primo spunto', await testo(p, '#quickPrompts button'), 'Preparami alla gara: Mezza Maratona di Oristano');
  check('tre giorni fermi non sono una pausa', /pausa/.test(await testo(p, '#quickPrompts')), false);
  await p.locator('#quickPrompts button').first().click();
  check('lo spunto scrive data e giorni che mancano', /Mezza Maratona di Oristano, il 14 febbraio, fra 53 giorni/.test(await p.inputValue('#aiPrompt')), true);
  check('e il conto dei caratteri lo segue', await testo(p, '#charCount'), String((await p.inputValue('#aiPrompt')).length));
  await p.locator('#quickPrompts button', { hasText: 'Bilancia' }).click();
  check('l attivita dello spunto si accende davvero', [await acceso(p, 'activityType'), await p.inputValue('#activityType')], [['Mobilità'], 'mobility']);
  await p.click('[data-target="activityType"] [data-value="running"]');
  await p.click('[data-target="planType"] [data-value="monthly"]');
  await p.click('[data-target="fitnessLevel"] [data-value="advanced"]');
  await p.click('.co-extra summary');
  await p.fill('#aiUserData', 'VO2max 48');
  check('la firma c e', /Realizzato da Di Dio Pietro/.test(await testo(p, '.vs-firma')), true);

  console.log('\n— mentre scrive —');
  await genera(p, 'Mezza a febbraio');
  check('si vede che lavora, e non si puo chiedere due volte', [await vede(p, '#aiLoadingOverlay'), await p.isDisabled('#generatePlanBtn')], [true, true]);
  lascia(); await p.waitForTimeout(300);
  check('finito, si rimette a posto', [await vede(p, '#aiLoadingOverlay'), await p.isDisabled('#generatePlanBtn')], [false, false]);
  const c = p.chieste[0];
  check('ha chiesto quello che era scelto', [c.prompt, c.planType, c.fitnessLevel, c.activityType], ['Mezza a febbraio', 'monthly', 'advanced', 'running']);
  check('con lo storico e i dati scritti a mano', [c.workoutContext.totalCompleted > 20, c.workoutContext.userNotes, c.workoutContext.sessionNotes.length], [true, 'VO2max 48', 1]);
  check('riposi e salti gia passati, non quelli della settimana prossima', [c.workoutContext.restCount, c.workoutContext.skipCount], [2, 1]);

  console.log('\n— il piano —');
  check('quante schede e da quando', await testo(p, '#riassuntoPiano'), '3 schede e un giorno di riposo, da giovedì 24 dicembre. Tocca un giorno per leggerlo.');
  check('l introduzione, senza ripetere i giorni', await testo(p, '#aiResponse'), 'Hai corso a 137 bpm di media: la qualità resta una volta sola.');
  check('ogni giorno col suo tipo e la sua durata', await p.locator('.co-giorno summary').allInnerTexts().then(v => v.map(x => x.replace(/[\s\u00A0]+/g, ' ').trim())),
    ['Giorno 1, giovedì 24 dicembre Corsa facile Z2 Corsa, 40′', 'Giorno 3, sabato 26 dicembre Parte alta e core Palestra, 38′',
     'Giorno 4, domenica 27 dicembre Corsa a intervalli Corsa, 50′, 5 × 3 minuti']);
  check('le ripetute si vedono nella sagoma', [await p.locator('.co-giorno').nth(2).locator('[data-z="4"]').count() > 2,
    await p.locator('.co-giorno').nth(0).locator('[data-z="4"]').count(), await p.locator('.co-giorno').nth(1).locator('[data-z="forza"]').count()], [true, 0, 8]);
  await p.locator('.co-giorno summary').nth(1).click();
  check('aprendo si legge, tabella compresa', await p.locator('.co-giorno').nth(1).locator('td').allInnerTexts(), ['Trazioni negative', '3']);
  check('quello che scrive l AI non diventa codice', [await p.evaluate(() => window.__preso || 0), await p.locator('#mainContent img').count()], [0, 0]);

  console.log('\n— il salvataggio —');
  check('il pulsante dice quante', await testo(p, '#confirmSaveBtn'), 'Salva 3 schede');
  await p.evaluate(() => { const b = document.getElementById('confirmSaveBtn'); b.click(); b.disabled = false; b.click(); });
  await p.waitForTimeout(200);
  const scritte = (await p.evaluate(() => window.__scritture)).filter(x => x[0] === 'workout_plans');
  check('due tocchi, un salvataggio solo', scritte.map(x => [x[1], x[2].length]), [['insert', 3]]);
  check('date, tipi e durate vere', scritte[0][2].map(x => [x.scheduled_date, x.activity_type, x.total_duration, x.source, x.user_id]),
    [['2026-12-24', 'running', 40, 'ai', 'u1'], ['2026-12-26', 'gym', 38, 'ai', 'u1'], ['2026-12-27', 'running', 50, 'ai', 'u1']]);
  check('lo dice, e porta su Oggi', [/3 schede salvate/.test(await testo(p, '.toast')), await p.getAttribute('.toast-action', 'href')], [true, '/dashboard']);
  check('e si riparte da capo', [await vede(p, '#aiResponseContainer'), await p.inputValue('#aiPrompt'), p.errori], [false, '', []]);

  console.log('\n— quando va storto —');
  const [quota, cade, prosa, vuota, rotta, vecchia] = await Promise.all([
    apri([buona, { status: 429, json: { error: 'Limite di Groq raggiunto. Riprova fra 2 secondi.', retryAfter: 2 } }]),
    apri([buona, { cade: true }]),
    apri([{ json: { text: 'Corri tre volte a settimana, con calma.' } }]),
    apri([buona], { cambia: d => { d.completed_workouts = []; } }),
    apri([buona], { cambia: d => { d.__guasto = ['completed_workouts']; } }),
    apri([buona], { cambia: d => { Finto.storiaPiena(d); d.completed_workouts = d.completed_workouts.filter(x => x.completed_at < '2026-12-15'); } })
  ]);
  await genera(quota); await quota.click('#regenerateBtn'); await quota.waitForTimeout(250);
  check('la quota si aspetta: entrambi i pulsanti spenti', [/Limite di Groq/.test(await testo(quota, '#aiNotice')), /Riprova fra \ds/.test(await testo(quota, '#generatePlanBtn')),
    await quota.isDisabled('#generatePlanBtn'), await quota.isDisabled('#regenerateBtn')], [true, true, true, true]);
  await quota.click('#confirmSaveBtn', { timeout: 1500 }).catch(() => {});
  await quota.waitForTimeout(150);
  check('e il piano di prima si puo ancora salvare', (await quota.evaluate(() => window.__scritture)).map(x => [x[0], x[2].length]), [['workout_plans', 3]]);
  await quota.waitForTimeout(3200);
  check('poi si riaccendono da soli', [await testo(quota, '#generatePlanBtn'), await quota.isDisabled('#generatePlanBtn'), await quota.isDisabled('#regenerateBtn')], ['Genera il piano', false, false]);
  await genera(cade); await cade.click('#regenerateBtn'); await cade.waitForTimeout(250);
  check('caduta la rete lo dice, e il piano resta', [/^Errore:/.test(await testo(cade, '#aiNotice')), await cade.locator('.co-giorno:visible').count(), await cade.isDisabled('#generatePlanBtn')], [true, 3, false]);
  await genera(prosa);
  check('un testo senza giorni si legge ma non si salva', [await testo(prosa, '#aiResponse'), /non si può salvare/.test(await testo(prosa, '#aiNotice')), await vede(prosa, '#confirmSaveBtn')],
    ['Corri tre volte a settimana, con calma.', true, false]);
  check('senza storico lo si dice', [/Nessun allenamento completato/.test(await testo(vuota, '#contextStats')), await vede(vuota, '#contextSuggestions')], [true, false]);
  check('una lettura fallita e un altra cosa', /^Storico non letto\..*permission denied/.test(await testo(rotta, '#contextStats')), true);
  await genera(rotta);
  check('e il piano parte senza storico, dichiarandolo', [rotta.chieste[0].workoutContext, /Storico non disponibile/.test(await testo(rotta, '.toast'))], [null, true]);
  check('dopo piu di una settimana la pausa si propone', /Riparti dopo una pausa/.test(await testo(vecchia, '#quickPrompts')), true);
  await vuota.fill('#aiPrompt', '  '); await vuota.click('#generatePlanBtn');
  check('senza obiettivo non si chiede niente', vuota.chieste.length, 0);

  console.log('\n— sul telefono —');
  await Promise.all([320, 360, 414].map(async w => {
    const t = await apri([buona], { pagina: { viewport: { width: w, height: 800 } } });
    await genera(t);
    await t.locator('.co-giorno summary').nth(1).click();
    const guai = await t.evaluate(() => {
      const d = document.documentElement, v = d.scrollWidth > d.clientWidth ? ['pagina +' + (d.scrollWidth - d.clientWidth)] : [];
      document.querySelectorAll('.vs-scelta button').forEach(b => {
        if (b.scrollWidth > b.clientWidth + 1 || b.getBoundingClientRect().right > b.parentNode.getBoundingClientRect().right + 1) v.push('tagliato ' + b.textContent); });
      return v;
    });
    check(w + 'px: niente esce e niente si taglia', guai, []);
  }));

  await browser.close(); server.close();
})().catch(e => { fail++; console.error('  FAIL ' + e.stack); }).then(() => {
  console.log('\n' + (fail ? '  ' + fail + ' FALLITI su ' + (pass + fail) + '.' : '  Tutti i ' + pass + ' controlli del Coach superati.'));
  process.exit(fail ? 1 : 0);
});

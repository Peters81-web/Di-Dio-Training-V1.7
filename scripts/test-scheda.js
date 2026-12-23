#!/usr/bin/env node
/**
 * test-scheda.js — "Nuovo allenamento" e la modifica di una scheda
 *
 * La pagina vera: si scrive, si guarda la sagoma, si salva, e si controlla
 * cosa finirebbe nel database. La prova che conta di piu' e' quella che
 * mancava: aprire "Modifica" e salvare senza toccare niente.
 *
 * Uso:  node scripts/test-scheda.js
 */
'use strict';
const Finto = require('./finto-supabase.js');

let pass = 0, fail = 0;
function check(nome, avuto, atteso) {
  const a = JSON.stringify(avuto), e = JSON.stringify(atteso);
  if (a === e) { pass++; console.log('  ok   ' + nome); }
  else { fail++; console.error('  FAIL ' + nome + '\n       atteso ' + e + '\n       avuto  ' + a); }
}

(async function () {
  let chromium;
  try { ({ chromium } = require('playwright')); }
  catch (e) { console.log('\n  --   Playwright non installato: la prova nel browser si salta.'); return; }
  const server = await Finto.servi(), porta = server.address().port, browser = await chromium.launch();
  const apri = (coda, o) => Finto.apri(browser, porta, 'workout.html' + (coda || ''), o);
  const testo = (p, q) => p.locator(q).first().innerText().then(t => t.replace(/[\s\u00A0]+/g, ' ').trim());
  const scritto = p => p.evaluate(() => window.__scritture.splice(0));
  const premuto = (p, g) => p.locator('#' + g + ' [aria-pressed="true"]').allInnerTexts();
  const salva = async p => { await p.click('#saveWorkoutBtn'); await p.waitForTimeout(120); };
  const forti = p => p.locator('#forma [data-z="4"]').count();

  console.log('\n— una scheda nuova —');
  const p = await apri();
  check('parte da oggi, e dalla corsa', [await premuto(p, 'quando'), await premuto(p, 'attivita')], [['Oggi'], ['Corsa']]);
  check('la firma c e', /Realizzato da Di Dio Pietro/.test(await testo(p, '.vs-firma')), true);
  check('ogni attivita offerta e una che il database accetta', await p.locator('#attivita button').evaluateAll(v => v.map(b => b.dataset.v).sort()),
    ['cycling', 'gym', 'mobility', 'running', 'walking', 'yoga']);
  await salva(p);
  check('vuota non si salva, e si va al campo che manca', [await testo(p, '#errore'), await p.evaluate(() => document.activeElement.id), await scritto(p)], ['Scrivi cosa c’è da fare.', 'mainPhase', []]);
  await p.fill('#mainPhase', 'Corsa libera'); await salva(p);
  check('senza minuti nemmeno', [await testo(p, '#errore'), await scritto(p)], ['Scrivi quanti minuti dura.', []]);

  await p.fill('#workoutName', "Soglia 3 x 6'");
  check('il titolo in alto segue il nome', await testo(p, '#titolo'), 'Soglia 3 × 6′');
  await p.fill('#mainPhase', "3 x 6' a soglia, recupero 2' di corsetta");
  check('la sagoma si disegna scrivendo', [await forti(p), await testo(p, '.sc-didascalia')], [3, '3 × 6′, recupero 2′']);
  await p.fill('#warmup', "15' in Z1"); await p.fill('#cooldown', "10' in Z1");
  check('con quello che c e prima e dopo', await testo(p, '.sc-didascalia'), '15′ facili 3 × 6′, recupero 2′ 10′ facili');
  check('e i minuti si contano da soli', await p.getAttribute('#duration', 'placeholder'), '47, dal testo');
  await p.click('#quando [data-v="domani"]');
  check('uscire con un testo non salvato chiede conferma', await p.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; }), true);
  await p.evaluate(() => { const b = document.getElementById('saveWorkoutBtn'); b.click(); b.click(); }); await p.waitForTimeout(120);
  check('si salva una volta, per domani, coi suoi minuti', await scritto(p), [['workout_plans', 'insert', [{ user_id: 'u1', source: 'manual', activity_type: 'running',
    name: "Soglia 3 x 6'", objective: '', warmup: "15' in Z1", main_phase: "3 x 6' a soglia, recupero 2' di corsetta", cooldown: "10' in Z1", notes: '', total_duration: 47, scheduled_date: '2026-12-24' }]]]);
  check('lo dice, e poi non chiede piu conferma', [/salvata per domani/.test(await testo(p, '.toast')), await p.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; })], [true, false]);
  await p.waitForURL(/\/dashboard$/, { timeout: 2500 }).catch(() => {});
  check('e torna su Oggi', /\/dashboard$/.test(p.url()), true);

  const f = await apri();
  await f.click('#attivita [data-v="gym"]'); await f.click('#quando [data-v="altro"]'); await f.fill('#scheduledDate', '');
  await f.fill('#mainPhase', '- Trazioni 3 x 5\n- Plank 40"'); await f.fill('#duration', '40'); await salva(f);
  check('un altro giorno, ma quale?', [await testo(f, '#errore'), await scritto(f)], ['Scegli il giorno.', []]);
  await f.fill('#scheduledDate', '2026-12-30');
  check('la forza ha il suo colore', await f.locator('#forma [data-z="forza"]').count() > 0, true);
  await f.click('#altro summary'); await f.click('#difficolta [data-v="difficile"]'); await salva(f);
  const w = (await scritto(f))[0][2][0];
  check('senza nome prende quello dell attivita', [w.name, w.activity_type, w.scheduled_date, w.total_duration, w.difficulty, w.main_phase], ['Forza', 'gym', '2026-12-30', 40, 'difficile', '- Trazioni 3 x 5\n- Plank 40"']);

  console.log('\n— modificarne una —');
  const vera = Finto.dati().workout_plans.find(x => x.id === 'a23');
  const m = await apri('?id=a23');
  check('si apre con dentro la scheda, non vuota', [await m.inputValue('#workoutName'), await m.inputValue('#mainPhase'), await m.inputValue('#warmup'), await m.inputValue('#cooldown'), await m.inputValue('#duration'), await m.inputValue('#scheduledDate')],
    [vera.name, vera.main_phase, vera.warmup, vera.cooldown, '48', '2026-12-23']);
  check('scelte comprese', [await premuto(m, 'attivita'), await premuto(m, 'quando'), await premuto(m, 'difficolta'), await m.isVisible('#objective')], [['Corsa'], ['Oggi'], ['Difficile'], true]);
  check('lo dice dove sei, e l import non si offre', [await testo(m, '#dove'), await testo(m, '#saveWorkoutBtn'), await m.isVisible('#workoutImportHint')], ['Modifica scheda', 'Salva le modifiche', false]);
  await salva(m);
  const u = await scritto(m);
  check('salvata senza toccare niente resta identica', u.map(x => [x[0], x[1], Object.keys(x[2]).filter(k => (x[2][k] || '') !== (vera[k] || ''))]), [['workout_plans', 'update', []]]);
  check('e di chi l ha scritta, e a che punto sta, non si tocca', ['source', 'status', 'completed', 'user_id', 'activity_id', 'created_at'].filter(k => k in u[0][2]), []);

  const s = await apri('?id=a24');
  await s.click('#quando [data-v="altro"]'); await s.fill('#scheduledDate', '2027-01-02'); await salva(s);
  const sp = (await scritto(s))[0][2];
  check('spostandola si sposta anche la data nel titolo', [sp.scheduled_date, sp.name.slice(0, 26)], ['2027-01-02', '2 Gennaio – Corsa facile Z']);

  console.log('\n— quando qualcosa manca —');
  const html = d => { Object.assign(d.workout_plans[0], { id: 'h1', source: 'manual', scheduled_date: null, difficulty: 'principiante', notes: '', objective: '',
    main_phase: '<b>Tre giri</b><br>di <i>corsa</i><ul><li>piano</li><li>forte</li></ul><img src=x onerror="window.__preso=1">' }); };
  const [nessuna, guasta, antica, manca, sparita] = await Promise.all([apri('?id=zzz'), apri('?id=a23', { cambia: d => { d.__guasto = ['workout_plans']; } }),
    apri('?id=h1', { cambia: html }), apri('', { cambia: d => { d.__manca = ['source']; } }), apri('?id=a23')]);
  check('una scheda che non c e: niente modulo da salvarci sopra', [await testo(nessuna, '#forma'), await nessuna.isVisible('#workoutForm')], ['Questa scheda non esiste più.', false]);
  check('lettura fallita: idem, e si dice un altra cosa', [/Non sono riuscito a leggere/.test(await testo(guasta, '#forma')), await guasta.isVisible('#workoutForm')], [true, false]);
  check('le schede vecchie in HTML tornano testo', [await antica.inputValue('#mainPhase'), await antica.evaluate(() => window.__preso || 0)], ['Tre giri\ndi corsa\n- piano\n- forte', 0]);
  await salva(antica);
  const an = (await scritto(antica))[0][2];
  check('senza data e con una difficolta di prima si salva lo stesso', [an.scheduled_date, 'difficulty' in an], [null, false]);
  await manca.fill('#mainPhase', "30' in Z2"); await salva(manca);
  const mm = await scritto(manca);
  check('senza la migrazione 004 si riprova senza quel campo', [mm.length, 'source' in mm[1][2][0], /salvata per oggi/.test(await testo(manca, '.toast'))], [2, false, true]);
  await sparita.route('**/x', r => r.abort());
  await sparita.evaluate(() => { const c = window.supabaseClient, vero = c.from.bind(c);
    c.from = t => { const o = vero(t), u = o.update; o.update = v => { u(v); return o.eq('id', 'nessuna'); }; return o; }; });
  await salva(sparita);
  check('zero righe modificate non e un salvataggio riuscito', [/^Non salvata/.test(await testo(sparita, '#errore')), await sparita.isDisabled('#saveWorkoutBtn')], [true, false]);
  const imp = await apri();
  await imp.click('#workoutImportBtn'); await imp.waitForTimeout(200);
  check('l import si apre qui, senza cambiare pagina', [/workout\.html$/.test(imp.url()), await imp.locator('.tcx-dlg').isVisible()], [true, true]);
  check('nessun errore in nessuna pagina', [f, m, s, nessuna, guasta, antica, manca, sparita, imp].flatMap(x => x.errori), []);

  console.log('\n— sul telefono —');
  await Promise.all([320, 360, 414].map(async larga => {
    const t = await apri('?id=a23', { pagina: { viewport: { width: larga, height: 800 } } });
    const guai = await t.evaluate(() => {
      const d = document.documentElement, v = d.scrollWidth > d.clientWidth ? ['pagina +' + (d.scrollWidth - d.clientWidth)] : [];
      document.querySelectorAll('.vs-scelta button').forEach(b => {
        if (b.scrollWidth > b.clientWidth + 1 || b.getBoundingClientRect().right > b.parentNode.getBoundingClientRect().right + 1) v.push('tagliato ' + b.textContent); });
      return v;
    });
    const alto = () => t.evaluate(() => document.getElementById('workoutForm').offsetTop), prima = await alto();
    await t.fill('#mainPhase', ''); await t.fill('#duration', '');
    if (await alto() !== prima) guai.push('scrivendo il modulo salta');
    check(larga + 'px', guai, []);
  }));

  await browser.close(); server.close();
})().catch(e => { fail++; console.error('  FAIL ' + e.stack); }).then(() => {
  console.log('\n' + (fail ? '  ' + fail + ' FALLITI su ' + (pass + fail) + '.' : '  Tutti i ' + pass + ' controlli della scheda superati.'));
  process.exit(fail ? 1 : 0);
});

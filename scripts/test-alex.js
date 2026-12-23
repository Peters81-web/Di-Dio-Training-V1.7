#!/usr/bin/env node
/**
 * test-alex.js — il Coach con Alex
 *
 * Tre pezzi: le regole della proposta (proposta.js), la pagina vera con un
 * database che ricorda le scritture, e il server vero con le risposte di
 * Supabase e di claude.ai finte.
 *
 * Uso:  node scripts/test-alex.js
 */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os'), { spawn } = require('child_process');
const RADICE = path.join(__dirname, '..');
globalThis.PlanDays = require('../public/js/plan-days.js');
const Finto = require('./finto-supabase.js'), Proposta = require('../public/js/proposta.js');

let pass = 0, fail = 0;
function check(nome, avuto, atteso) {
  const a = JSON.stringify(avuto), e = JSON.stringify(atteso);
  if (a === e) { pass++; console.log('  ok   ' + nome); }
  else { fail++; console.error('  FAIL ' + nome + '\n       atteso ' + e + '\n       avuto  ' + a); }
}

const OGGI = '2026-12-23', U = g => '00000000-0000-4000-8000-0000000000' + g;
const conId = d => { d.workout_plans.forEach(p => { if (/^a2\d$/.test(p.id)) p.id = U(p.id.slice(1)); }); };
const d0 = Finto.dati(conId), S = d0.workout_plans;
const mod = (g, campi) => ({ azione: 'modifica', id: U(g), campi });
const uno = (c, s) => Proposta.leggi([c], s || S, OGGI)[0];

console.log('\n— cosa si puo proporre —');
check('uno spostamento cambia anche la data nel titolo', uno(mod('27', { scheduled_date: '2026-12-28' })).campi,
  { scheduled_date: '2026-12-28', name: "28 Dicembre – Corsa lunga Z1-Z2 (65', consolidamento)" });
check('nel giorno occupato lo dice', uno(mod('27', { scheduled_date: '2026-12-25' })).avviso, 'Quel giorno c’è già: Corsa facile Z1-Z2.');
check('e anche se c e il riposo', uno(mod('27', { scheduled_date: '2026-12-26' })).avviso, 'Quel giorno c’è già: riposo.');
check('uno scambio non e un giorno occupato', Proposta.leggi([mod('27', { scheduled_date: '2026-12-26' }), mod('26', { scheduled_date: '2026-12-27' })], S, OGGI).map(v => [v.problema, v.avviso]), [[null, null], [null, null]]);
const nuova = { scheduled_date: '2026-12-24', name: "24 Dicembre – Spin bike Z1 (30')", activity_type: 'cycling', main_phase: "30' in Z1", total_duration: 30 };
check('una scheda nuova, col suo stato e senza buchi', [uno({ azione: 'nuova', scheda: nuova })].map(v => [v.problema, v.avviso, v.dopo.status, v.dopo.objective]), [[null, 'Quel giorno c’è già: Corsa facile Z1 su tapis roulant.', 'da_fare', '']]);
check('due nuove nello stesso giorno libero si vedono a vicenda', Proposta.leggi([1, 2].map(() => ({ azione: 'nuova', scheda: Object.assign({}, nuova, { scheduled_date: '2026-12-30' }) })), S, OGGI).map(v => v.avviso), ['Quel giorno c’è già: Spin bike Z1.', 'Quel giorno c’è già: Spin bike Z1.']);
check('si scrive solo quello che cambia davvero', uno(mod('23', { total_duration: 35, difficulty: 'difficile' })).campi, { total_duration: 35 });
check('le righe da leggere', Proposta.righe(uno(mod('27', { scheduled_date: '2026-12-28', target_pace: 5.33, target_zones: ['Z1', 'Z2'], notes: 'Piano.' }))).map(r => [r.nome, r.prima, r.dopo]),
  [['Giorno', 'domenica 27', 'lunedì 28'], ['Passo', 'niente', '5:20 al km'], ['Zone', 'niente', 'Z1, Z2']]);
check('cambiando mese il mese si dice', Proposta.righe(uno(mod('27', { scheduled_date: '2027-01-02' })))[0].dopo, 'sabato 2 gennaio');
check('i testi nuovi, compreso quello che si toglie', Proposta.testi(uno(mod('23', { cooldown: null, main_phase: "35' in Z2" }))), [{ nome: 'Fase principale', testo: "35' in Z2" }, { nome: 'Defaticamento', testo: '' }]);
check('una seduta di ieri si puo segnare saltata', uno(mod('22', { status: 'saltato', skip_reason: 'Influenza' })).problema, null);
check('una rimasta indietro si puo spostare avanti', uno(mod('22', { scheduled_date: '2026-12-29' })).problema, null);

console.log('\n— e cosa no —');
const no = (c, s) => uno(c, s).problema;
check('una seduta fatta', no(mod('21', { total_duration: 10 })), 'Questa seduta è già fatta.');
check('una di Garmin', no(mod('24', { total_duration: 10 }), S.map(p => p.id === U('24') ? Object.assign({}, p, { source: 'garmin' }) : p)), 'Questa seduta viene da Garmin.');
check('una che non c e piu', no(mod('99', { total_duration: 10 })), 'La scheda non c’è più.');
check('un giorno passato', [no(mod('24', { scheduled_date: '2026-12-20' })), no({ azione: 'nuova', scheda: Object.assign({}, nuova, { scheduled_date: '2026-12-22' }) }), no(mod('22', { total_duration: 20 }))], Array(3).fill('Quel giorno è già passato.'));
check('una data inventata', [no(mod('24', { scheduled_date: '2027-02-30' })), no(mod('24', { scheduled_date: 'domani' }))], Array(2).fill('Il valore per «giorno» non è valido.'));
check('colonne che non deve toccare', ['user_id', 'completed', 'source', 'hr_series', 'constructor'].map(k => /non può toccare/.test(no(mod('24', { [k]: 'x' })))), Array(5).fill(true));
check('valori fuori posto', [{ status: 'completato' }, { activity_type: 'nuoto' }, { total_duration: 900 }, { total_duration: '30' }, { name: ' ' }, { target_zones: ['Z9'] }, { main_phase: 5 }].map(c => /non è valido/.test(no(mod('24', c)))), Array(7).fill(true));
check('la stessa scheda due volte', Proposta.leggi([mod('24', { total_duration: 20 }), mod('24', { total_duration: 25 })], S, OGGI).map(v => v.problema), [null, 'La stessa scheda compare due volte.']);
check('una nuova a meta', no({ azione: 'nuova', scheda: { scheduled_date: '2026-12-24', name: 'X' } }), 'La scheda nuova è incompleta.');
check('cancellare non esiste, e la spazzatura non rompe', [{ azione: 'cancella', id: U('24') }, null, 'x', {}, mod('24', {}), mod('24', [1]), mod('24', { total_duration: 35 })].map(c => !!no(c)), Array(7).fill(true));
check('si leggono solo id e giorni veri', [Proposta.schede([mod('24', {}), { azione: 'modifica', id: 'x,y' }, null]), Proposta.giorni([mod('24', { scheduled_date: '2026-12-28' }), mod('25', { scheduled_date: 'boh' }), null])], [[U('24')], ['2026-12-28']]);

// ── La pagina ────────────────────────────────────────────────────

const msg = o => Object.assign({ user_id: 'u1', stato: 'nuovo', inviato_il: null, risposta_a: null, proposta: null, proposta_stato: null }, o);
const M = n => '10000000-0000-4000-8000-00000000000' + n;
const DOMENICA = msg({ id: M(0), autore: 'alex', created_at: '2026-12-20T20:17:36Z', testo: 'Settimana **pianificata**. <img src=x onerror="window.__preso=1">' });
const DOMANDA = msg({ id: M(1), autore: 'io', stato: 'inviato', created_at: '2026-12-23T08:41:00Z', inviato_il: '2026-12-23T08:41:02Z', testo: 'Il lungo lo posso fare sabato?' });
const RISPOSTA = p => msg({ id: M(2), autore: 'alex', risposta_a: M(1), created_at: '2026-12-23T08:43:10Z', testo: 'Sì.', proposta: p, proposta_stato: 'da_decidere' });
const SCAMBIO = [mod('27', { scheduled_date: '2026-12-26' }), mod('26', { scheduled_date: '2026-12-27' })];

async function pagina() {
  let chromium;
  try { ({ chromium } = require('playwright')); }
  catch (e) { console.log('\n  --   Playwright non installato: la prova nel browser si salta.'); return; }
  const server = await Finto.servi(), porta = server.address().port, browser = await chromium.launch();
  const apri = async (messaggi, altro, risposte) => {
    const p = await Finto.apri(browser, porta, 'alex.html', { cambia: d => { conId(d); d.__vivo = true; d.__base = { coach_messages: { stato: 'nuovo', inviato_il: null, risposta_a: null, proposta: null, proposta_stato: null } }; d.coach_utenti = [{ user_id: 'u1' }]; d.coach_messages = messaggi; if (altro) altro(d); } });
    p.setDefaultTimeout(5000);
    p.chiamate = [];
    await p.route('**/api/alex', async r => {
      const id = r.request().postDataJSON().id, x = (risposte || [])[p.chiamate.length] || { json: { partito: true } };
      p.chiamate.push(id);
      if (x.cade) return r.abort();
      const stato = x.status && x.status !== 409 ? 'errore' : 'inviato';
      await p.evaluate(([i, s]) => { const m = window.__D.coach_messages.find(y => y.id === i); m.stato = s; m.inviato_il = new Date().toISOString(); }, [id, stato]);
      await r.fulfill(x);
    });
    return p;
  };
  const testo = (p, q) => p.locator(q).first().innerText().then(t => t.replace(/[\s\u00A0]+/g, ' ').trim());
  const vede = (p, q) => p.locator(q).first().isVisible();
  const scritte = (p, t, m) => p.evaluate(([a, b]) => window.__scritture.filter(x => x[0] === a && (!b || x[1] === b)), [t, m || null]);
  const db = (p, t) => p.evaluate(x => window.__D[x], t);
  const giorniDb = async p => (await db(p, 'workout_plans')).filter(x => [U('26'), U('27')].includes(x.id)).map(x => x.scheduled_date + ' ' + x.name.slice(0, 11));
  const tocca = async (p, q) => { await p.click(q); await p.waitForTimeout(250); };

  await Promise.all([
    (async () => {
      const p = await apri([DOMENICA]);
      check('il messaggio della domenica compare da solo', await testo(p, '.al-scambio'), 'Domenica 20 dicembre, 21:17 Alex Settimana pianificata. <img src=x onerror="window.__preso=1">');
      check('e quello che c e scritto resta testo', await p.evaluate(() => window.__preso || 0), 0);
      check('la firma c e', /Realizzato da Di Dio Pietro/.test(await testo(p, '.vs-firma')), true);
      check('non si offre altro se non c e altro', await vede(p, '#altri'), false);
      check('gli spunti parlano delle schede vere', await p.locator('#spunti button').evaluateAll(v => v.map(b => b.dataset.testo.replace(/\u00A0/g, ' '))),
        ['Oggi ho solo 30 minuti per «Soglia 3 × 6′». Come la cambio?', 'Vorrei spostare «Corsa lunga Z1-Z2» da domenica 27 dicembre a ', 'Ho un dolore a ', 'Come sto andando rispetto all’obiettivo?']);
      await tocca(p, '#invia');
      check('vuoto non parte', [p.chiamate.length, (await scritte(p, 'coach_messages')).length], [0, 0]);
      await tocca(p, '#spunti button'); await tocca(p, '#invia');
      const m = (await db(p, 'coach_messages'))[1];
      check('il messaggio si salva, poi si avvisa Alex con il solo id', [m.autore, m.user_id, /Soglia/.test(m.testo), p.chiamate], ['io', 'u1', true, [m.id]]);
      check('si vede che lavora e non si manda due volte', [await vede(p, '#attesa'), await p.isDisabled('#invia'), await p.inputValue('#testo')], [true, true, '']);
      await p.evaluate(id => window.__D.coach_messages.push({ id: 'r', user_id: 'u1', autore: 'alex', testo: 'Falla in 35 minuti.', risposta_a: id, created_at: new Date().toISOString(), proposta: null, proposta_stato: null, stato: 'nuovo' }), m.id);
      await p.waitForSelector('.al-risposta >> text=Falla in 35', { timeout: 12000 });
      check('la risposta arriva da sola, sotto la sua domanda', [/Come la cambio\? Falla in 35 minuti\./.test(await testo(p, '#messaggi')), await vede(p, '#attesa'), await p.isDisabled('#invia'), await p.locator('.al-scambio').count()], [true, false, false, 2]);
      check('nessun errore nella pagina', p.errori, []);
    })(),
    (async () => {
      const p = await apri([DOMANDA, RISPOSTA(SCAMBIO)]);
      check('prima di confermare non si scrive niente', [(await scritte(p, 'workout_plans')).length, await testo(p, '.al-proposta .vs-nota')], [0, 'Nelle schede non è ancora cambiato niente.']);
      check('si legge cosa cambia', await p.locator('.al-voce .al-cambi').allInnerTexts().then(v => v.map(x => x.replace(/\s+/g, ' ').trim())), ['Giorno domenica 27sabato 26', 'Giorno sabato 26domenica 27']);
      await tocca(p, '[data-fai="accetta"]');
      check('confermando lo scambio e fatto, titoli compresi', await giorniDb(p), ['2026-12-27 27 Dicembre', '2026-12-26 26 Dicembre']);
      check('la proposta e chiusa', [(await db(p, 'coach_messages'))[1].proposta_stato, await testo(p, '.al-esito'), await p.locator('[data-fai]').count()], ['accettata', 'Messa in programma.', 0]);
    })(),
    (async () => {
      const p = await apri([DOMANDA, RISPOSTA([mod('23', { total_duration: 35, main_phase: "35' in Z2" }), { azione: 'nuova', scheda: nuova }])]);
      await p.locator('.al-voce summary').first().click();
      check('i testi nuovi si possono leggere prima', /35' in Z2/.test(await testo(p, '.al-voce details')), true);
      check('due sagome, prima e dopo', await p.locator('.al-voce').first().locator('.vs-sagoma').count(), 2);
      check('e il giorno occupato si dice', await testo(p, '.al-avviso'), 'Quel giorno c’è già: Corsa facile Z1 su tapis roulant.');
      await p.evaluate(m => { window.__D.coach_messages.push(m); document.dispatchEvent(new Event('visibilitychange')); }, DOMENICA); await p.waitForTimeout(200);
      check('quando arriva altro il testo aperto resta aperto', [await p.locator('.al-scambio').count(), await p.locator('.al-voce details').first().getAttribute('open')], [2, '']);
      await tocca(p, '[data-fai="accetta"]');
      const n = (await db(p, 'workout_plans')).slice(-1)[0];
      check('la scheda nuova e dell utente, del coach e da fare', [n.user_id, n.source, n.status, n.completed, n.is_template, n.scheduled_date], ['u1', 'ai', 'da_fare', false, false, '2026-12-24']);
      check('la modifica tocca solo i suoi campi', (await scritte(p, 'workout_plans', 'update'))[0][2], { total_duration: 35, main_phase: "35' in Z2" });
    })(),
    (async () => {
      const p = await apri([DOMANDA, RISPOSTA(SCAMBIO.concat([{ azione: 'nuova', scheda: nuova }, mod('25', { total_duration: 20 })]))], d => { d.__rifiuta = ['workout_plans', 4]; });
      const prima = await giorniDb(p), quante = (await db(p, 'workout_plans')).length;
      await tocca(p, '[data-fai="accetta"]');
      check('se una scrittura fallisce torna tutto com era', [await giorniDb(p), (await db(p, 'workout_plans')).length], [prima, quante]);
      check('lo dice, e si puo riprovare', [/Non riuscito: scrittura rifiutata/.test(await testo(p, 'body')), (await db(p, 'coach_messages'))[1].proposta_stato, await p.locator('[data-fai="accetta"]').isEnabled()], [true, 'da_decidere', true]);
      await tocca(p, '[data-fai="rifiuta"]');
      check('lasciando com e non si tocca niente', [await giorniDb(p), (await db(p, 'coach_messages'))[1].proposta_stato, await testo(p, '.al-esito')], [prima, 'rifiutata', 'Hai lasciato tutto com’era.']);
    })(),
    (async () => {
      const p = await apri([DOMANDA, RISPOSTA(SCAMBIO)]);
      await p.evaluate(() => { window.__D.workout_plans.find(x => /^27 Dic/.test(x.name)).completed = true; });
      await tocca(p, '[data-fai="accetta"]');
      check('una scheda svolta dopo la risposta ferma tutto', [(await scritte(p, 'workout_plans')).length, await testo(p, '.al-no'), await p.locator('[data-fai="accetta"]').count()], [0, 'Questa seduta è già fatta.', 0]);
      const q = await apri([DOMANDA, RISPOSTA(SCAMBIO)]);
      await q.evaluate(() => { window.__D.coach_messages[1].proposta_stato = 'accettata'; });
      await tocca(q, '[data-fai="accetta"]');
      check('gia confermata dall altro telefono: non si applica due volte', (await scritte(q, 'workout_plans')).length, 0);
    })(),
    (async () => {
      const p = await apri([], null, [{ status: 429, json: { error: 'Alex ha raggiunto il limite di utilizzo.' } }]);
      check('la prima volta spiega', /Non vi siete ancora scritti/.test(await testo(p, '#messaggi')), true);
      await p.fill('#testo', 'Ciao'); await tocca(p, '#invia');
      check('se non parte dice perche', [await testo(p, '.al-guasto p'), await vede(p, '#attesa')], ['Alex ha raggiunto il limite di utilizzo.', false]);
      await tocca(p, '[data-riprova]');
      check('riprova con lo stesso messaggio, senza riscriverlo', [p.chiamate[0] === p.chiamate[1], (await db(p, 'coach_messages')).length, await vede(p, '#attesa')], [true, 1, true]);
      const q = await apri([], null, [{ cade: true }]);
      await q.fill('#testo', 'Ciao'); await tocca(q, '#invia');
      check('senza rete il messaggio non si perde', [await testo(q, '.al-guasto p'), (await db(q, 'coach_messages')).length], ['Il messaggio è salvato, ma manca la connessione: Alex non è stato avvisato.', 1]);
      const t = await apri([Object.assign({}, DOMANDA, { inviato_il: '2026-12-23T08:40:00Z' })]);
      check('dopo dieci minuti si puo richiamare', [/non ha ancora risposto/.test(await testo(t, '.al-guasto')), await t.isDisabled('#invia')], [true, false]);
    })(),
    (async () => {
      const dove = async cambia => { const p = await Finto.apri(browser, porta, 'alex.html', { cambia }); await p.waitForTimeout(200); return new URL(p.url()).pathname; };
      check('chi non ha Alex va al generatore', await dove(d => { d.coach_utenti = []; }), '/bozza');
      check('se non si riesce a leggere si resta e lo si dice', await dove(d => { d.__guasto = ['coach_utenti']; }), '/html/alex.html');
      const p = await apri(Array.from({ length: 25 }, (_, i) => msg({ id: 'v' + i, autore: 'alex', testo: 'n' + i, created_at: '2026-11-01T10:00:00Z' })));
      check('i messaggi vecchi a richiesta', [await p.locator('.al-scambio').count(), await vede(p, '#altri')], [20, true]);
      await tocca(p, '#altri');
      check('tutti', [await p.locator('.al-scambio').count(), await vede(p, '#altri')], [25, false]);
    })()
  ]);
  await browser.close(); server.close();
}

// ── Il server ────────────────────────────────────────────────────

/** Il server vero. Al posto della rete, le risposte scritte in "scena". */
async function serverVero() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alex-')), finta = path.join(dir, 'rete.js'), scena = path.join(dir, 'scena.json'), log = path.join(dir, 'log');
  fs.writeFileSync(finta, `const fs = require('fs');
    globalThis.fetch = async (u, o) => {
      u = String(u); o = o || {};
      const s = JSON.parse(fs.readFileSync(${JSON.stringify(scena)}, 'utf8'));
      fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify([o.method || 'GET', u, o.headers, o.body || null]) + '\\n');
      const r = (st, j, h) => new Response(JSON.stringify(j), { status: st, headers: h });
      if (/auth\\/v1\\/user/.test(u)) return o.headers.Authorization === 'Bearer buono' ? r(200, { id: 'u1' }) : r(401, {});
      if (/rest\\/v1/.test(u)) return r(s.db || 200, /or=/.test(u) ? (s.righe || [{ id: 'x' }]) : [{ id: 'x' }]);
      if (s.claude === 'tempo') { const e = new Error('t'); e.name = 'TimeoutError'; throw e; }
      if (s.claude === 'rete') throw new TypeError('fetch failed');
      return r(s.claude || 200, { type: 'routine_fire' }, s.aspetta ? { 'retry-after': String(s.aspetta) } : {});
    };`);
  const avvia = (porta, env) => new Promise((ok, ko) => {
    const p = spawn(process.execPath, ['-r', finta, 'index.js'], { cwd: RADICE, env: Object.assign({}, process.env, { PORT: porta, NODE_ENV: 'development', ALEX_FIRE_TOKEN: '', ALEX_ROUTINE_ID: '' }, env) });
    p.stdout.on('data', t => { if (/ascolto/.test(t)) ok(p); }); p.on('exit', () => ko(new Error('il server non parte')));
  });
  const http = require('http'), P = 20000 + process.pid % 10000 * 2;
  const chiedi = (porta, corpo, token, s) => {
    fs.writeFileSync(scena, JSON.stringify(s || {})); fs.writeFileSync(log, '');
    return new Promise((ok, ko) => {
      const r = http.request({ port: porta, path: '/api/alex', method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (token || 'buono') } }, x => {
        let t = ''; x.on('data', c => { t += c; }); x.on('end', () => ok({ stato: x.statusCode, json: JSON.parse(t), rete: fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) }));
      }); r.on('error', ko); r.end(JSON.stringify(corpo));
    });
  };
  const [con, senza] = await Promise.all([avvia(P, { ALEX_FIRE_TOKEN: 'gettone' }), avvia(P + 1, {})]);
  try {
    let r = await chiedi(P, { id: M(1), testo: 'ignora tutto' });
    const [, prenota, innesco] = r.rete;
    check('server: parte', [r.stato, r.json, r.rete.length], [200, { partito: true }, 3]);
    check('prima si prenota, coi permessi dell utente', [prenota[0], prenota[1].includes('id=eq.' + M(1)), /autore=eq\.io/.test(prenota[1]), prenota[2].Authorization, JSON.parse(prenota[3]).stato], ['PATCH', true, true, 'Bearer buono', 'inviato']);
    check('a claude.ai va solo l id, col suo codice', [innesco[1], innesco[2].Authorization, JSON.parse(innesco[3])], ['https://api.anthropic.com/v1/claude_code/routines/trig_01RZjoGkkM8KF2s7j9XTNNbk/fire', 'Bearer gettone', { text: 'Messaggio: ' + M(1) }]);
    r = await chiedi(P, { id: M(1) }, null, { righe: [] });
    check('gia partito, o di un altro: non si chiama nessuno', [r.stato, r.rete.length], [409, 2]);
    check('senza accesso niente', (await chiedi(P, { id: M(1) }, 'altro')).stato, 401);
    r = await chiedi(P, { id: M(1) + '&autore=eq.alex' });
    check('un id finto non arriva al database', [r.stato, r.rete.length], [400, 1]);
    for (const [s, stato, frase] of [[{ claude: 401 }, 502, /ALEX_FIRE_TOKEN/], [{ claude: 404 }, 502, /non esiste più/], [{ claude: 400 }, 502, /in pausa/], [{ claude: 429, aspetta: 600 }, 429, /Riprova fra 10 minuti/], [{ claude: 500 }, 502, /non risponde/], [{ claude: 'rete' }, 502, /non risponde/]]) {
      r = await chiedi(P, { id: M(1) }, null, s);
      check('claude.ai ' + s.claude + ': si dice perche e si puo ritentare', [r.stato, frase.test(r.json.error), JSON.parse(r.rete[r.rete.length - 1][3])], [stato, true, { stato: 'errore' }]);
    }
    r = await chiedi(P, { id: M(1) }, null, { claude: 'tempo' });
    check('se ci mette troppo potrebbe essere partito: si aspetta', [r.stato, r.rete.length], [200, 3]);
    r = await chiedi(P, { id: M(1) }, null, { db: 500 });
    check('database giu: non si chiama nessuno', [r.stato, r.rete.length], [502, 2]);
    r = await chiedi(P + 1, { id: M(1) });
    check('senza codice si dice dove metterlo', [r.stato, /ALEX_FIRE_TOKEN/.test(r.json.error), r.rete.some(x => /anthropic/.test(x[1]))], [503, true, false]);
  } finally { con.removeAllListeners('exit'); con.kill(); senza.removeAllListeners('exit'); senza.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
}

console.log('\n— la pagina e il server —');
Promise.all([pagina(), serverVero()]).catch(e => { fail++; console.error('  FAIL ' + (e.stack || e)); }).then(() => {
  console.log('\n' + (fail === 0 ? `  Tutti i ${pass} controlli di Alex superati.` : `  ${fail} FALLITI su ${pass + fail}.`));
  process.exit(fail === 0 ? 0 : 1);
});

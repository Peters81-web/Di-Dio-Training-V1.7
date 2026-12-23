#!/usr/bin/env node
/**
 * test-accesso.js — entrare, registrarsi, recuperare la password, offline
 *
 * Le pagine vere con un accesso finto: si provano le risposte che Supabase
 * da' davvero, comprese quelle ambigue. Gli indirizzi si controllano sul
 * server vero (index.js), perche' il guasto era li': /reset-password non
 * esisteva e nessuno se n'era accorto.
 *
 * Uso:  node scripts/test-accesso.js
 */
'use strict';
const fs = require('fs'), path = require('path');
const Finto = require('./finto-supabase.js');
const p = (...a) => path.join(__dirname, '..', ...a);

let pass = 0, fail = 0;
function check(nome, avuto, atteso) {
  const a = JSON.stringify(avuto), e = JSON.stringify(atteso);
  if (a === e) { pass++; console.log('  ok   ' + nome); }
  else { fail++; console.error('  FAIL ' + nome + '\n       atteso ' + e + '\n       avuto  ' + a); }
}

console.log('\n— gli indirizzi —');
const srv = fs.readFileSync(p('index.js'), 'utf8'), auth = fs.readFileSync(p('public', 'js', 'auth.js'), 'utf8');
const meta = /redirectTo: window\.location\.origin \+ '([^']+)'/.exec(auth);
const rotta = meta && new RegExp("app\\.get\\('" + meta[1] + "',\\s*\\(req, res\\) => sendHtmlFile\\(res, '([^']+)'\\)").exec(srv);
check('il link di recupero porta a una pagina che il server conosce', [meta && meta[1], rotta && rotta[1]], ['/reset-password', 'reset-password.html']);
check('e quella pagina esiste', rotta && srv.includes("'" + rotta[1] + "': path.join(HTML_DIR") && fs.existsSync(p('public', 'html', rotta[1])), true);

(async function () {
  let chromium;
  try { ({ chromium } = require('playwright')); }
  catch (e) { console.log('\n  --   Playwright non installato: la prova nel browser si salta.'); return; }
  const server = await Finto.servi(), porta = server.address().port, browser = await chromium.launch();
  const apri = (pagina, a, o) => Finto.apri(browser, porta, pagina, Object.assign({ cambia: d => { d.__auth = Object.assign({ fuori: true }, a); } }, o));
  const LOGIN = '../index.html', REG = 'register.html', NUOVA = 'reset-password.html';
  const testo = (q, s) => q.locator(s).first().innerText().then(t => t.replace(/[\s\u00A0]+/g, ' ').trim());
  const scritto = q => q.evaluate(() => window.__scritture.splice(0));
  const attendi = (q, ms) => q.waitForTimeout(ms || 120);
  const doveE = q => new URL(q.url()).pathname;
  const entra = async (q, pw) => { await q.fill('#email', ' prova@example.com '); await q.fill('#password', pw || 'giusta123'); await q.click('.ac-invia'); await attendi(q); };

  console.log('\n— entrare —');
  const dentro = await apri(LOGIN, { fuori: false }); await attendi(dentro);
  check('chi e gia entrato va dritto a Oggi', doveE(dentro), '/dashboard');
  const l = await apri(LOGIN);
  check('chi non lo e vede il modulo, con la firma', [await l.isVisible('#loginForm'), /Realizzato da Di Dio Pietro/.test(await testo(l, '.vs-firma'))], [true, true]);
  await l.fill('#password', 'segreta'); await l.click('[data-mostra]');
  check('la password si puo leggere, e nascondere', [await l.getAttribute('#password', 'type'), await testo(l, '[data-mostra]')], ['text', 'Nascondi']);
  await l.click('[data-mostra]');
  check('i gestori di password riconoscono i campi', [await l.getAttribute('#email', 'autocomplete'), await l.getAttribute('#password', 'autocomplete'), await l.getAttribute('#password', 'type')], ['username', 'current-password', 'password']);
  await entra(l);
  check('entra, e arriva a Oggi', doveE(l), '/dashboard');

  const [sbagliata, senza, ignoto, conferma] = await Promise.all([apri(LOGIN, { signInWithPassword: { error: { message: 'Invalid login credentials' } } }),
    apri(LOGIN, { signInWithPassword: { error: { message: 'Failed to fetch' } } }), apri(LOGIN, { signInWithPassword: { error: { message: 'Boom <b>x</b>' } } }),
    apri(LOGIN, { signInWithPassword: { error: { message: 'Email not confirmed' } } })]);
  await Promise.all([entra(sbagliata), entra(senza), entra(ignoto), entra(conferma)]);
  check('gli errori sono in italiano, e restano li', [await testo(sbagliata, '#errore'), await testo(senza, '#errore'), await testo(ignoto, '#errore')],
    ['Email o password sbagliata.', 'Non riesco a collegarmi. Controlla la connessione e riprova.', 'Non riuscito: Boom <b>x</b>']);
  check('e si puo riprovare senza riscrivere', [await sbagliata.isDisabled('.ac-invia'), await sbagliata.inputValue('#password'), (await scritto(sbagliata))[0][2].email], [false, 'giusta123', 'prova@example.com']);
  await conferma.click('#rimanda'); await attendi(conferma);
  check('email non confermata: ci si fa rimandare il link', [(await scritto(conferma)).pop(), /Email rimandata/.test(await testo(conferma, '#errore'))], [['auth', 'resend', { type: 'signup', email: 'prova@example.com' }], true]);

  console.log('\n— password dimenticata —');
  await sbagliata.click('#forgotPasswordLink');
  check('l email gia scritta non si riscrive', await sbagliata.inputValue('#resetEmail'), 'prova@example.com');
  await sbagliata.click('#passwordResetForm [type="submit"]'); await attendi(sbagliata);
  const r = (await scritto(sbagliata)).pop();
  check('parte la richiesta, col ritorno giusto', [r[1], r[2][0], new URL(r[2][1].redirectTo).pathname], ['resetPasswordForEmail', 'prova@example.com', '/reset-password']);
  check('senza rivelare se l account esiste', /Se l’indirizzo ha un account/.test(await testo(sbagliata, '#recuperoEsito')), true);
  const n = await apri(NUOVA, { fuori: false });
  await n.fill('#password', 'corta'); await n.evaluate(() => { document.getElementById('password').removeAttribute('minlength'); }); await n.click('.ac-invia'); await attendi(n);
  check('troppo corta: no', [/almeno 8 caratteri/.test(await testo(n, '#errore')), await scritto(n)], [true, []]);
  await n.fill('#password', 'unaNuova8'); await n.click('.ac-invia'); await attendi(n);
  check('quella nuova si salva', [await scritto(n), await testo(n, '#titolo')], [[['auth', 'updateUser', { password: 'unaNuova8' }]], 'Fatto']);
  await n.waitForURL(/\/dashboard$/, { timeout: 2500 }).catch(() => {});
  check('e si e gia dentro', doveE(n), '/dashboard');
  const scaduto = await apri(NUOVA);
  check('link scaduto: lo dice, senza un modulo che non puo funzionare', [await testo(scaduto, '#titolo'), await scaduto.isVisible('#nuovaForm')], ['Link scaduto', false]);
  const errato = await apri(NUOVA + '#error=access_denied&error_code=otp_expired', { fuori: false });
  check('anche se si era gia dentro', [await testo(errato, '#titolo'), await errato.isVisible('#nuovaForm')], ['Link scaduto', false]);
  const rec = await browser.newPage(); let arrivo = '';
  await rec.route('**/reset-password', x => x.fulfill({ contentType: 'text/html', body: 'ok' }));
  await rec.route(/^https:/, x => x.abort());
  await rec.goto('http://127.0.0.1:' + porta + '/index.html#access_token=abc&type=recovery').catch(() => {}); await rec.waitForURL(/reset-password/, { timeout: 2500 }).catch(() => {});
  arrivo = rec.url().replace(/^.*?:\d+/, '');
  check('se il recupero atterra sull accesso, viene portato alla sua pagina col suo codice', arrivo, '/reset-password#access_token=abc&type=recovery');

  console.log('\n— registrarsi —');
  const iscrivi = async (q, pw) => { await q.fill('#username', 'Prova'); await q.fill('#email', 'nuova@example.com'); await q.fill('#password', pw || 'unaNuova8'); await q.click('.ac-invia'); await attendi(q); };
  const [ok, doppia, subito] = await Promise.all([apri(REG, { signUp: { data: { user: { id: 'x', identities: [{}] }, session: null } } }), apri(REG, { signUp: { data: { user: { id: 'x', identities: [] }, session: null } } }),
    apri(REG, { signUp: { data: { user: { id: 'x', identities: [{}] }, session: { a: 1 } } } })]);
  await Promise.all([iscrivi(ok), iscrivi(doppia), iscrivi(subito)]);
  check('mandata: si aspetta la conferma, e il messaggio resta', [(await scritto(ok))[0][2], await testo(ok, '#titolo'), /nuova@example\.com/.test(await testo(ok, '#messaggio')), await ok.isVisible('#registerForm')],
    [{ email: 'nuova@example.com', password: 'unaNuova8', options: { data: { username: 'Prova' } } }, 'Controlla la posta', true, false]);
  check('email gia usata: non si dice che e andata bene', [await testo(doppia, '#errore'), await doppia.isVisible('#registerForm')], ['Questa email ha già un account. Accedi, o recupera la password.', true]);
  check('senza conferma richiesta si entra subito', doveE(subito), '/dashboard');

  console.log('\n— senza rete —');
  const muta = await browser.newPage(); await muta.route(/^https:/, x => x.abort());
  await muta.goto('http://127.0.0.1:' + porta + '/index.html'); await attendi(muta);
  check('la libreria non arriva: lo si dice', [/Non riesco a collegarmi/.test(await testo(muta, '#errore')), await muta.isVisible('#loginForm')], [true, true]);
  const off = await apri('../offline.html'); let caricamenti = 0; off.on('load', () => caricamenti++);
  await off.evaluate(() => window.dispatchEvent(new Event('online'))); await attendi(off, 400);
  check('la pagina offline si ricarica quando torna la rete', [caricamenti, await testo(off, '#titolo')], [1, 'Sei senza connessione']);
  const sw = fs.readFileSync(p('public', 'sw.js'), 'utf8'), h = fs.readFileSync(p('public', 'offline.html'), 'utf8');
  check('e usa solo file tenuti da parte', [...h.matchAll(/(?:href|src)="(\/[^"]+)"/g)].map(x => x[1]).filter(f => !sw.includes("'" + f + "'")), []);

  console.log('\n— sul telefono —');
  await Promise.all([320, 414].map(async larga => {
    const v = { viewport: { width: larga, height: 700 } }, fuori = [];
    for (const f of [LOGIN, REG, '../offline.html']) { const q = await apri(f, {}, { pagina: v }); if (await q.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)) fuori.push(f); }
    check(larga + 'px: niente esce', fuori, []);
  }));
  check('nessun errore', [l, sbagliata, senza, ignoto, conferma, scaduto, errato, ok, doppia].flatMap(x => x.errori), []);

  await browser.close(); server.close();
})().catch(e => { fail++; console.error('  FAIL ' + e.stack); }).then(() => {
  console.log('\n' + (fail ? '  ' + fail + ' FALLITI su ' + (pass + fail) + '.' : '  Tutti i ' + pass + ' controlli dell accesso superati.'));
  process.exit(fail ? 1 : 0);
});

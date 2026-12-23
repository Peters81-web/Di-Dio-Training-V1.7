/**
 * auth.js — entrare, registrarsi, cambiare la password dimenticata
 *
 * Una pagina per volta, riconosciuta dal suo modulo: #loginForm (/),
 * #registerForm (/register), #nuovaForm (/reset-password).
 *
 * DUE GUASTI DI PRIMA:
 *  - l'app si apre su "/", che non guardava se eri gia' entrato: il modulo
 *    compariva anche con la sessione ancora buona;
 *  - il link di "Password dimenticata" porta a /reset-password, che non
 *    esisteva: si finiva qui, senza un posto dove scrivere quella nuova.
 */
(function () {
  'use strict';
  var sc = window.supabaseClient;
  var $ = function (id) { return document.getElementById(id); };
  var entra = $('loginForm'), registra = $('registerForm'), nuova = $('nuovaForm');

  /** I messaggi di Supabase sono in inglese. Quelli sconosciuti si mostrano come sono. */
  function inItaliano(e) {
    var m = String((e && e.message) || e || ''), voci = [
      [/invalid login credentials/i, 'Email o password sbagliata.'],
      [/email not confirmed/i, 'Prima conferma la tua email: apri il link che ti abbiamo mandato.'],
      [/already registered/i, 'Questa email ha già un account. Accedi, o recupera la password.'],
      [/rate limit|too many|security purposes/i, 'Troppi tentativi ravvicinati. Aspetta qualche minuto e riprova.'],
      [/should be different/i, 'È la password che hai già. Scegline un’altra.'],
      [/password should|weak/i, 'Password troppo debole: usa almeno 8 caratteri, con lettere e numeri.'],
      [/invalid.*email|validate email/i, 'Controlla l’indirizzo email.'],
      [/session.*missing|expired|invalid.*token/i, 'Il link è scaduto. Chiedine un altro da "Password dimenticata".'],
      [/fetch|network|load failed/i, 'Non riesco a collegarmi. Controlla la connessione e riprova.']];
    var v = voci.filter(function (x) { return x[0].test(m); })[0];
    return v ? v[1] : 'Non riuscito: ' + (m || 'riprova.');
  }

  function errore(testo) { $('errore').textContent = testo || ''; }

  /** Un invio alla volta; l'errore resta sotto il modulo, non in un avviso che sparisce. */
  function modulo(form, invia) {
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var b = form.querySelector('[type="submit"]'), dove = form.querySelector('[role="alert"]');
      dove.textContent = '';
      b.disabled = true;
      try { await invia(); }
      catch (err) { console.warn('Accesso:', err); dove.textContent = inItaliano(err); }
      finally { b.disabled = false; }
    });
  }
  function o(r) { if (r.error) throw r.error; return r.data || {}; }

  /** Al posto del modulo, un messaggio che resta. */
  function fatto(titolo, testo) {
    $('titolo').textContent = titolo;
    $('messaggio').textContent = testo;
    $('modulo').hidden = true;
    $('messaggio').hidden = false;
  }

  function password() {
    var p = $('password').value;
    if (p.length < 8) throw new Error('password should be at least 8');
    return p;
  }

  document.querySelectorAll('[data-mostra]').forEach(function (b) {
    b.addEventListener('click', function () {
      var c = $(b.dataset.mostra), si = c.type === 'password';
      c.type = si ? 'text' : 'password';
      b.textContent = si ? 'Nascondi' : 'Mostra';
      b.setAttribute('aria-pressed', String(si));
      c.focus();
    });
  });

  // ── Entrare ───────────────────────────────────────────────────

  function accedi() {
    modulo(entra, async function () {
      errore(); $('rimanda').hidden = true;
      var r = await sc.auth.signInWithPassword({ email: $('email').value.trim(), password: $('password').value });
      // Senza conferma non si entra: si puo' farsi rimandare l'email.
      if (r.error && /not confirmed/i.test(r.error.message)) $('rimanda').hidden = false;
      o(r);
      window.location.replace('/dashboard');
    });
    $('rimanda').addEventListener('click', async function () {
      var r = await sc.auth.resend({ type: 'signup', email: $('email').value.trim() });
      this.hidden = true;
      errore(r.error ? inItaliano(r.error) : 'Email rimandata: aprila e poi torna qui.');
    });

    var foglio = $('recupero');
    $('forgotPasswordLink').addEventListener('click', function () {
      $('resetEmail').value = $('email').value;
      $('recuperoEsito').textContent = '';
      foglio.showModal();
    });
    foglio.addEventListener('click', function (e) { if (e.target === foglio || e.target.closest('[data-chiudi]')) foglio.close(); });
    modulo($('passwordResetForm'), async function () {
      o(await sc.auth.resetPasswordForEmail($('resetEmail').value.trim(), { redirectTo: window.location.origin + '/reset-password' }));
      // Non si dice se l'account esiste: lo saprebbe chiunque provi un indirizzo.
      $('recuperoEsito').textContent = 'Se l’indirizzo ha un account, il link sta arrivando. Guarda anche nello spam.';
    });
  }

  // ── Registrarsi ───────────────────────────────────────────────

  function iscrivi() {
    modulo(registra, async function () {
      var email = $('email').value.trim();
      var d = o(await sc.auth.signUp({ email: email, password: password(), options: { data: { username: $('username').value.trim() } } }));
      if (d.session) { window.location.replace('/dashboard'); return; }
      // Se l'email c'e' gia', Supabase risponde come se fosse andata bene,
      // ma senza identita'. Prima si leggeva "Registrazione completata!".
      if (d.user && Array.isArray(d.user.identities) && !d.user.identities.length) throw new Error('already registered');
      fatto('Controlla la posta', 'Ti abbiamo scritto a ' + email + '. Apri il link nell’email per attivare l’account, poi accedi.');
    });
  }

  // ── Una password nuova, dal link ricevuto ─────────────────────

  function ricomincia() {
    modulo(nuova, async function () {
      o(await sc.auth.updateUser({ password: password() }));
      fatto('Fatto', 'La password è cambiata. Ti porto su Oggi…');
      setTimeout(function () { window.location.replace('/dashboard'); }, 1200);
    });
  }

  // ── Avvio ─────────────────────────────────────────────────────

  var daIndirizzo = window.erroreDelLink;      // lo legge la pagina, in testa

  async function avvia() {
    if (!sc) { $('modulo').hidden = false; errore('Non riesco a collegarmi. Controlla la connessione e ricarica la pagina.'); return; }
    if (entra) accedi();
    if (registra) iscrivi();
    if (nuova) ricomincia();

    var s = null;
    try { s = (await sc.auth.getSession()).data.session; } catch (e) { console.warn('Accesso:', e); }
    if (nuova) {
      // La sessione la porta il link: se non c'e', il link non vale piu'.
      if (s && !daIndirizzo) $('modulo').hidden = false;
      else fatto('Link scaduto', 'Il link per cambiare la password vale poco tempo e una volta sola. Torna ad accedere e chiedine un altro.');
      return;
    }
    if (s) { window.location.replace('/dashboard'); return; }
    $('modulo').hidden = false;
    if (daIndirizzo) errore('Il link è scaduto o è già stato usato. Prova ad accedere, o chiedine un altro.');
  }

  avvia();
})();

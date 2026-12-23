/**
 * alex.js — la pagina Coach con Alex
 *
 * Alex e' un'attivita' programmata su claude.ai, non un servizio che
 * risponde in diretta: si scrive una riga in coach_messages, il server lo
 * avvisa, e dopo un paio di minuti compare la sua riga. La pagina guarda
 * ogni pochi secondi, e puo' anche essere chiusa.
 *
 * Alex non scrive nelle schede. Quello che propone sta nel suo messaggio e
 * diventa vero qui, coi permessi dell'utente, solo dopo "Metti in
 * programma". Cosa si puo' fare lo decide proposta.js.
 *
 * Chi non ha Alex (coach_utenti, migrazione 012) va al generatore di piani.
 */
(function () {
  'use strict';
  var sc = window.supabaseClient, H = window.HrModel, esc = window.escapeHtml;
  var $ = function (id) { return document.getElementById(id); };
  var PAGINA = 20, OGNI = 8000, TARDI = 10 * 60000;
  var COLONNE = 'id, created_at, autore, testo, stato, inviato_il, risposta_a, proposta, proposta_stato';
  var SCHEDA = 'id, name, activity_type, status, completed, scheduled_date, source, difficulty, intensity, total_duration, target_pace, target_zones, objective, warmup, main_phase, cooldown, notes, skip_reason';
  var utente = null, messaggi = [], quanti = PAGINA, schede = [], disegnato = '', timer = null, occupato = false, motivi = {};
  var oggi = function () { return Oggi.iso(new Date()); };

  // ── Lettura ───────────────────────────────────────────────────

  async function leggi(richiesta) { var r = await richiesta; if (r.error) throw r.error; return r.data || []; }

  /** Le schede di cui parlano le proposte ancora da decidere. */
  async function leggiSchede(cambi) {
    var ids = Proposta.schede(cambi), gg = Proposta.giorni(cambi);
    var q = function () { return sc.from('workout_plans').select(SCHEDA).eq('user_id', utente.id); };
    var r = await Promise.all([ids.length ? leggi(q().in('id', ids)) : [], gg.length ? leggi(q().in('scheduled_date', gg)) : []]);
    var viste = {};
    return r[0].concat(r[1]).filter(function (p) { return viste[p.id] ? false : (viste[p.id] = true); });
  }

  async function carica() {
    var v = await leggi(sc.from('coach_messages').select(COLONNE).eq('user_id', utente.id).order('created_at', { ascending: false }).limit(quanti + 1));
    $('altri').hidden = v.length <= quanti;
    messaggi = v.slice(0, quanti);
    var aperte = messaggi.filter(function (m) { return m.proposta_stato === 'da_decidere'; });
    schede = aperte.length ? await leggiSchede([].concat.apply([], aperte.map(function (m) { return m.proposta; }))) : [];
    disegna();
  }

  /** Guarda se c'e' la risposta. Con la pagina nascosta aspetta che torni in vista. */
  function sorveglia() {
    clearTimeout(timer);
    if (!inAttesa() || document.hidden) return;
    timer = setTimeout(async function () {
      try { await carica(); } catch (e) { console.warn('Alex:', e); }
      sorveglia();
    }, OGNI);
  }

  function risposta(m) { return messaggi.filter(function (x) { return x.risposta_a === m.id; })[0] || null; }

  /** 'risposto', 'attesa', 'tardi' (partito, ma tace da troppo), 'errore'. */
  function come(m) {
    if (risposta(m)) return 'risposto';
    if (motivi[m.id]) return 'errore';
    if (m.stato !== 'inviato') return m.stato === 'nuovo' && Date.now() - new Date(m.created_at) < 60000 ? 'attesa' : 'errore';
    return Date.now() - new Date(m.inviato_il || m.created_at) < TARDI ? 'attesa' : 'tardi';
  }
  function inAttesa() { return messaggi.some(function (m) { return m.autore === 'io' && come(m) === 'attesa'; }); }

  // ── Disegno ───────────────────────────────────────────────────

  function quando(m) {
    var d = new Date(m.created_at), g = Oggi.iso(d), ora = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    return (g === oggi() ? 'Oggi' : g === Oggi.piu(oggi(), -1) ? 'Ieri' : Oggi.dataLunga(g)) + ', ' + ora;
  }
  function titolo(p) { return Oggi.stato(p) === 'riposo' ? 'Riposo' : Oggi.titolo(p).titolo; }

  function forma(p, classe, max) {
    var min = Oggi.stato(p) === 'da_fare' ? Number(p.total_duration) || 0 : 0;
    var b = min ? Sagoma.daScheda(p).blocchi : [];
    return '<div class="' + classe + '" style="width:' + (min ? 24 + 34 * min / max : 16) + '%">' + Sagoma.html(b, { mini: 9, etichetta: min ? min + ' minuti' : 'Riposo' }) +
      '<span>' + (min ? min + '′' : Oggi.stato(p) === 'saltato' ? 'saltata' : 'riposo') + '</span></div>';
  }

  function disegnaVoce(v) {
    if (v.problema) {
      var chi = v.prima || (v.campi && v.campi.name ? v.campi : null);
      return '<section class="al-voce"><h4>' + esc(chi ? titolo(chi) : 'Un cambio') + '</h4><p class="al-no">' + esc(v.problema) + '</p></section>';
    }
    var nuova = v.azione === 'nuova', p = v.dopo, righe = Proposta.righe(v), testi = Proposta.testi(v);
    // La sagoma prima e dopo serve solo se la seduta cambia, non se cambia giorno.
    var cambia = nuova || ['total_duration', 'main_phase', 'warmup', 'cooldown', 'status', 'activity_type'].some(function (k) { return v.campi.hasOwnProperty(k); });
    var max = Math.max(Number(p.total_duration) || 0, Number((v.prima || {}).total_duration) || 0, 1);
    return '<section class="al-voce"><h4>' + esc(titolo(v.prima || p)) + '</h4>' +
      '<p>' + esc((nuova ? 'Nuova, ' : '') + Oggi.dataLunga(nuova ? p.scheduled_date : Oggi.giornoDi(v.prima)).toLowerCase()) + '</p>' +
      (!cambia && Oggi.stato(p) !== 'da_fare' ? '' : '<div class="al-forme">' + (nuova || !cambia ? '' : forma(v.prima, 'al-forme__prima', max)) + forma(p, 'al-forme__dopo', max) + '</div>') +
      (righe.length ? '<dl class="al-cambi">' + righe.map(function (r) {
        return '<dt>' + esc(r.nome) + '</dt><dd><s aria-label="prima ' + esc(r.prima) + ', adesso">' + esc(r.prima) + '</s>' + esc(r.dopo) + '</dd>';
      }).join('') + '</dl>' : '') +
      (v.avviso ? '<p class="al-avviso">' + esc(v.avviso) + '</p>' : '') +
      (testi.length ? '<details data-testi="' + esc(v.id || p.scheduled_date + p.name) + '"><summary>' + (nuova ? 'Leggi la scheda' : 'Leggi i testi nuovi') + '</summary>' + testi.map(function (t) {
        return '<h5>' + esc(t.nome) + '</h5><div class="phase-content">' + (t.testo ? MdLite.render(t.testo) : '<p>Si toglie.</p>') + '</div>';
      }).join('') + '</details>' : '') + '</section>';
  }

  var ESITI = { accettata: 'Messa in programma.', rifiutata: 'Hai lasciato tutto com’era.' };
  function disegnaProposta(m) {
    if (!m.proposta || !m.proposta.length) return '';
    var n = m.proposta.length;
    if (m.proposta_stato !== 'da_decidere') {
      return '<div class="al-proposta vs-notte"><h3>' + (n === 1 ? 'Un cambio proposto' : n + ' cambi proposti') + '</h3><p class="al-esito">' + ESITI[m.proposta_stato] + '</p></div>';
    }
    var voci = Proposta.leggi(m.proposta, schede, oggi()), ferma = voci.some(function (v) { return v.problema; });
    return '<div class="al-proposta vs-notte" data-proposta="' + esc(m.id) + '"><h3>' + (n === 1 ? 'Alex propone un cambio' : 'Alex propone ' + n + ' cambi') + '</h3>' +
      '<p class="vs-nota">Nelle schede non è ancora cambiato niente.</p>' + voci.map(disegnaVoce).join('') +
      (ferma ? '<p class="al-esito">Così non si può mettere in programma. Scrivi ad Alex di rifarla.</p>' : '') +
      '<div class="vs-fila al-azioni">' + (ferma ? '' : '<button type="button" class="vs-btn" data-fai="accetta">Metti in programma</button>') +
      '<button type="button" class="vs-btn vs-btn--linea" data-fai="rifiuta">Lascia com’è</button></div></div>';
  }

  function corpoRisposta(m) { return '<div class="phase-content al-risposta">' + MdLite.render(m.testo) + '</div>' + disegnaProposta(m); }

  function disegna() {
    var html = messaggi.map(function (m) {
      if (m.autore === 'alex') {
        // La risposta sta sotto la sua domanda; se la domanda e' piu' indietro, da sola.
        if (m.risposta_a && messaggi.some(function (x) { return x.id === m.risposta_a; })) return '';
        return '<article class="al-scambio"><p class="al-quando">' + esc(quando(m)) + '</p><p class="al-chi">Alex</p>' + corpoRisposta(m) + '</article>';
      }
      var c = come(m), r = risposta(m), sotto = '';
      if (r) sotto = corpoRisposta(r);
      else if (c === 'attesa') sotto = '<p class="vs-testo">Aspetto la risposta…</p>';
      else sotto = '<div class="al-guasto"><p>' + esc(c === 'tardi' ? 'Alex non ha ancora risposto. Se ha avuto un intoppo puoi richiamarlo.' : motivi[m.id] || 'Alex non è partito.') +
        '</p><button type="button" class="vs-btn vs-btn--linea" data-riprova="' + esc(m.id) + '">Riprova</button></div>';
      return '<article class="al-scambio"><p class="al-quando">' + esc(quando(m)) + '</p><p class="al-domanda">' + esc(m.testo) + '</p>' + sotto + '</article>';
    }).join('');
    if (!messaggi.length) html = '<p class="vs-testo">Non vi siete ancora scritti. Le risposte di Alex, e il suo messaggio della domenica, compaiono qui.</p>';
    var aspetta = inAttesa();
    if (!occupato) $('invia').disabled = aspetta;
    $('attesa').style.display = aspetta ? '' : 'none';
    // Si riscrive solo se e' cambiato qualcosa: il controllo passa ogni pochi
    // secondi, e non deve richiudere i testi che si stanno leggendo.
    if (html === disegnato) return;
    disegnato = html;
    var aperti = [].map.call(document.querySelectorAll('#messaggi details[open]'), function (d) { return d.dataset.testi; });
    $('messaggi').innerHTML = html;
    document.querySelectorAll('#messaggi details').forEach(function (d) { d.open = aperti.indexOf(d.dataset.testi) !== -1; });
  }

  // ── Scrivere ──────────────────────────────────────────────────

  async function avvisa(id) {
    var s = await sc.auth.getSession(), t = s.data.session && s.data.session.access_token;
    if (!t) throw new Error('Sessione scaduta: accedi di nuovo.');
    var r;
    try {
      r = await fetch('/api/alex', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + t }, body: JSON.stringify({ id: id }) });
    } catch (e) { throw new Error('Il messaggio è salvato, ma manca la connessione: Alex non è stato avvisato.'); }
    if (r.ok || r.status === 409) return;       // 409: era gia' partito, si aspetta e basta
    var j = await r.json().catch(function () { return {}; });
    throw new Error(j.error || 'Alex non è partito.');
  }

  /** Una scrittura alla volta. Alla fine si rilegge comunque. */
  async function fai(cosa) {
    if (occupato) return;
    occupato = true;
    $('errore').textContent = '';
    try { await cosa(); } finally {
      occupato = false;
      try { await carica(); } catch (e) { console.warn('Alex:', e); $('errore').textContent = 'Non riesco a rileggere i messaggi. Ricarica la pagina.'; }
      sorveglia();
    }
  }

  async function manda(id) {
    delete motivi[id];
    try { await avvisa(id); } catch (e) { motivi[id] = e.message; }
  }

  function invia(e) {
    e.preventDefault();
    var testo = $('testo').value.trim();
    if (!testo) { $('testo').focus(); return; }
    $('invia').disabled = true;
    fai(async function () {
      var r = await sc.from('coach_messages').insert({ user_id: utente.id, autore: 'io', testo: testo }).select(COLONNE);
      if (r.error) { console.error('Alex:', r.error); $('errore').textContent = 'Il messaggio non è stato salvato. Riprova.'; return; }
      $('testo').value = '';
      messaggi = (r.data || []).concat(messaggi);
      disegna();
      if (r.data && r.data[0]) await manda(r.data[0].id);
    });
  }

  // ── Decidere ──────────────────────────────────────────────────

  async function segna(id, da, a) {
    var r = await sc.from('coach_messages').update({ proposta_stato: a }).eq('id', id).eq('proposta_stato', da).select('id');
    if (r.error) throw r.error;
    return (r.data || []).length > 0;
  }

  /**
   * Prima si prende la proposta (un secondo tocco, o l'altro telefono, la
   * trova gia' presa), poi si scrive. Se una scrittura fallisce si torna
   * indietro su quelle fatte: mezza proposta e' una settimana sbagliata.
   */
  async function accetta(m) {
    schede = await leggiSchede(m.proposta);
    var voci = Proposta.leggi(m.proposta, schede, oggi());
    if (voci.some(function (v) { return v.problema; })) throw new Error('le schede sono cambiate nel frattempo.');
    if (!await segna(m.id, 'da_decidere', 'accettata')) return;
    var fatte = [];
    try {
      for (var i = 0; i < voci.length; i++) {
        var v = voci[i], r;
        if (v.azione === 'nuova') {
          r = await sc.from('workout_plans').insert([Object.assign({}, v.dopo, { user_id: utente.id, source: 'ai', completed: false, is_template: false })]).select('id');
        } else {
          r = await sc.from('workout_plans').update(v.campi).eq('id', v.id).eq('user_id', utente.id).not('completed', 'is', true).select('id');
        }
        if (r.error) throw r.error;
        if (!(r.data || []).length) throw new Error('una scheda non si può più cambiare.');
        fatte.push({ v: v, id: r.data[0].id });
      }
    } catch (e) {
      for (var k = fatte.length - 1; k >= 0; k--) {
        var f = fatte[k], prima = {};
        if (f.v.azione === 'nuova') await sc.from('workout_plans').delete().eq('id', f.id).eq('user_id', utente.id);
        else {
          Object.keys(f.v.campi).forEach(function (c) { prima[c] = f.v.prima[c] === undefined ? null : f.v.prima[c]; });
          await sc.from('workout_plans').update(prima).eq('id', f.id).eq('user_id', utente.id);
        }
      }
      await segna(m.id, 'accettata', 'da_decidere');
      throw e;
    }
    window.showToast('Messa in programma.', 'success');
  }

  function decidi(b) {
    var m = messaggi.filter(function (x) { return x.id === b.closest('[data-proposta]').dataset.proposta; })[0];
    if (!m || occupato) return;
    b.closest('.al-azioni').querySelectorAll('button').forEach(function (x) { x.disabled = true; });
    disegnato = '';
    fai(async function () {
      try { if (b.dataset.fai === 'accetta') await accetta(m); else await segna(m.id, 'da_decidere', 'rifiutata'); }
      catch (e) { console.error('Alex:', e); window.showToast('Non riuscito: ' + (e.message || 'riprova.'), 'error', 6000); }
    });
  }

  // ── Spunti ────────────────────────────────────────────────────

  async function spunti() {
    var v = await leggi(sc.from('workout_plans').select('id, name, status, completed, scheduled_date, total_duration, activity_type').eq('user_id', utente.id)
      .gte('scheduled_date', oggi()).lte('scheduled_date', Oggi.piu(oggi(), 7)).order('scheduled_date', { ascending: true }));
    var fare = v.filter(function (p) { return Oggi.stato(p) === 'da_fare'; });
    var adesso = fare.filter(function (p) { return Oggi.giornoDi(p) === oggi(); })[0], poi = fare.filter(function (p) { return Oggi.giornoDi(p) > oggi(); });
    var lunga = poi.reduce(function (a, p) { return !a || Number(p.total_duration) > Number(a.total_duration) ? p : a; }, null);
    var li = [];
    if (adesso) li.push(['Poco tempo oggi', 'Oggi ho solo 30 minuti per «' + titolo(adesso) + '». Come la cambio?']);
    if (lunga) li.push(['Sposta una seduta', 'Vorrei spostare «' + titolo(lunga) + '» da ' + Oggi.dataLunga(Oggi.giornoDi(lunga)).toLowerCase() + ' a ']);
    li.push(['Ho un dolore', 'Ho un dolore a '], ['Come sto andando?', 'Come sto andando rispetto all’obiettivo?']);
    $('spunti').innerHTML = li.map(function (x) { return '<button type="button" data-testo="' + esc(x[1]) + '">' + esc(x[0]) + '</button>'; }).join('');
  }

  // ── Avvio ─────────────────────────────────────────────────────

  function collega() {
    $('modulo').addEventListener('submit', invia);
    $('spunti').addEventListener('click', function (e) {
      var b = e.target.closest('[data-testo]'), t = $('testo');
      if (!b) return;
      t.value = b.dataset.testo; t.focus(); t.setSelectionRange(t.value.length, t.value.length);
    });
    $('messaggi').addEventListener('click', function (e) {
      var b = e.target.closest('[data-fai], [data-riprova]');
      if (!b) return;
      if (b.dataset.fai) { decidi(b); return; }
      b.disabled = true; disegnato = '';
      fai(function () { return manda(b.dataset.riprova); });
    });
    $('altri').addEventListener('click', function () { quanti += PAGINA; fai(function () {}); });
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && !occupato) fai(function () {});
    });
  }

  /** Senza la riga in coach_utenti, o senza la tabella, il coach e' il generatore. */
  async function haAlex() {
    var r = await sc.from('coach_utenti').select('user_id').eq('user_id', utente.id);
    if (r.error && H.isMissingTableError(r.error)) return false;
    if (r.error) throw r.error;
    return (r.data || []).length > 0;
  }

  async function avvia() {
    var s = await sc.auth.getSession();
    if (s.error || !s.data.session) { window.location.href = '/'; return; }
    utente = s.data.session.user;
    try {
      if (!await haAlex()) { window.location.replace('/bozza'); return; }
      collega();
      await Promise.all([carica(), spunti().catch(function (e) { console.warn('Spunti:', e); })]);
      sorveglia();
    } catch (e) {
      console.error('Alex:', e);
      $('messaggi').innerHTML = '<p class="vs-testo">Non sono riuscito a leggere i messaggi. Ricarica la pagina.</p>';
    }
  }

  avvia();
})();

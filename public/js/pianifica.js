/**
 * pianifica.js — la settimana, da guardare e da spostare
 *
 * Lavora sulle schede vere (workout_plans). La pagina di prima scriveva in
 * weekly_summaries, che nessun'altra pagina ha mai letto: quello che ci si
 * pianificava non arrivava su Oggi.
 *
 * L'indirizzo ricorda la settimana (?settimana=AAAA-MM-GG, un giorno
 * qualsiasi): modificando una scheda si torna dov'eri.
 */
(function () {
  'use strict';
  var sc = window.supabaseClient, H = window.HrModel, esc = window.escapeHtml;
  var $ = function (id) { return document.getElementById(id); };
  var utente = null, profilo = null, schede = [], fatte = {}, lun = null, scelta = null, occupato = false;
  var oggi = function () { return Oggi.iso(new Date()); };

  function ore(min) {
    min = Math.round(min);
    return min < 60 ? min + '′' : Math.floor(min / 60) + 'h' + (min % 60 ? ' ' + String(min % 60).padStart(2, '0') + '′' : '');
  }
  /** "giovedì 24": dentro una settimana il mese e' di troppo. */
  function breve(g) { return Oggi.dataLunga(g).split(' ').slice(0, 2).join(' ').toLowerCase(); }
  function titolo(p) { return Oggi.stato(p) === 'riposo' ? 'Riposo' : Oggi.titolo(p).titolo; }

  // ── Lettura ───────────────────────────────────────────────────

  /** Le schede fra due giorni. hr_series viene dalla 008, source dalla 004. */
  async function leggiSchede(da, a) {
    var extra = ['hr_series', 'source'];
    for (;;) {
      var r = await sc.from('workout_plans')
        .select(['id', 'name', 'activity_type', 'status', 'completed', 'completed_at', 'scheduled_date', 'total_duration', 'warmup', 'main_phase', 'cooldown'].concat(extra).join(', '))
        .eq('user_id', utente.id).gte('scheduled_date', da).lte('scheduled_date', a).order('created_at', { ascending: true });
      if (!r.error) return r.data || [];
      var via = H.isMissingColumnError(r.error) && extra.filter(function (c) { return String(r.error.message).indexOf(c) !== -1; })[0];
      if (!via) throw r.error;
      console.warn('Pianifica: colonna ' + via + ' assente, eseguire le migrazioni.');
      extra = extra.filter(function (c) { return c !== via; });
    }
  }

  async function carica() {
    var chiesta = lun, da = Oggi.piu(lun, -7), a = Oggi.piu(lun, 6);
    var r = await Promise.all([
      leggiSchede(da, a),
      sc.from('completed_workouts').select('workout_id, actual_duration, heart_rate_avg').eq('user_id', utente.id)
        .gte('completed_at', Oggi.piu(da, -1)).lte('completed_at', Oggi.piu(a, 2))
    ]);
    if (r[1].error) throw r[1].error;
    if (chiesta !== lun) return;         // nel frattempo si e' passati a un'altra settimana
    schede = r[0]; fatte = {};
    (r[1].data || []).forEach(function (c) { fatte[c.workout_id] = c; });
    disegna();
  }

  async function vai(giorno) {
    lun = Settimana.lunedi(giorno);
    history.replaceState({}, '', location.pathname + '?settimana=' + lun);
    try { await carica(); } catch (e) {
      console.error('Pianifica:', e);
      $('giorni').innerHTML = $('forma').innerHTML = $('avviso').textContent = '';
      $('riassunto').innerHTML = '<p class="vs-testo">Non sono riuscito a leggere le schede. Ricarica la pagina.</p>';
    }
  }

  // ── Disegno ───────────────────────────────────────────────────

  function zona(bpm) { return (profilo && H.zoneOf(bpm, profilo.maxHr, profilo.restHr, profilo.zoneLowers)) || 1; }
  function blocchi(x) {
    if (x.stato === 'riposo' || x.stato === 'saltato') return [];
    return x.stato === 'fatto' ? Sagoma.daCompletato(fatte[x.p.id] || {}, x.p, zona) : Sagoma.daScheda(x.p).blocchi;
  }

  function disegna() {
    var gg = Settimana.giorni(lun, schede, fatte, oggi()), c = Settimana.conti(gg);
    var prima = Settimana.conti(Settimana.giorni(Oggi.piu(lun, -7), schede, fatte, oggi()));
    var qui = Settimana.lunedi(oggi()), finita = lun < qui;
    var quale = lun === qui ? 'Questa settimana' : lun === Oggi.piu(qui, 7) ? 'La prossima settimana' : lun === Oggi.piu(qui, -7) ? 'La settimana scorsa' : 'Settimana';
    $('titolo').textContent = Settimana.intervallo(lun);
    $('titolo').classList.toggle('vs-titolo--medio', $('titolo').textContent.length > 12);
    $('tornaOggi').hidden = lun === qui;

    var d = prima.min ? Math.round((c.min - prima.min) / prima.min * 100) : null;
    var frase = !c.min ? (finita ? 'niente di svolto.' : 'niente in programma.')
      : ore(c.min) + (finita ? ' di lavoro' : ' fra fatto e da fare') +
        (d === null ? '.' : d === 0 ? ', quanto nella precedente.' : ', il ' + Math.abs(d) + '% in ' + (d > 0 ? 'più' : 'meno') + ' della precedente.');
    var voce = function (n, uno, tanti) { return '<div class="vs-dato"><dt>' + (n === 1 ? uno : tanti) + '</dt><dd>' + n + '</dd></div>'; };
    $('riassunto').innerHTML = '<p class="vs-testo">' + quale + ': ' + frase + '</p><dl class="vs-dati">' +
      voce(c.sedute, 'seduta', 'sedute') + voce(c.forti, 'giorno forte', 'giorni forti') + voce(c.riposi, 'riposo', 'riposi') + '</dl>';

    var max = Math.max.apply(null, gg.map(function (g) { return g.min; }).concat(30));
    $('forma').innerHTML = gg.map(function (g) {
      var b = g.schede.reduce(function (v, x) { return x.min ? v.concat(blocchi(x)) : v; }, []);
      return '<a class="pi-col' + (g.oggi ? ' pi-col--oggi' : '') + '" href="#g' + g.iso + '" aria-label="' + esc(Oggi.dataLunga(g.iso) + ', ' + (g.min ? ore(g.min) : 'niente')) + '">' +
        '<span class="pi-col__forma">' + (b.length ? '<span style="width:' + (30 + 70 * g.min / max) + '%">' + Sagoma.html(b, { mini: 5, etichetta: ore(g.min) }) + '</span>' : '') + '</span>' +
        '<span class="pi-col__nome">' + Oggi.dataLunga(g.iso).slice(0, 3) + '</span><span class="pi-col__min">' + (g.min ? ore(g.min) : '') + '</span></a>';
    }).join('');

    $('avviso').textContent = Settimana.fortiDiFila(gg).map(function (x) {
      return 'Due giorni forti di fila: ' + breve(x[0]) + ' e ' + breve(x[1]) + '.';
    }).join(' ');

    $('giorni').innerHTML = gg.map(function (g) {
      var dentro = g.schede.map(riga).join('');
      if (!dentro) {
        dentro = '<div class="pi-libero"><span>' + (g.passato ? 'Niente' : 'Libero') + '</span>' + (g.passato ? '' :
          '<a href="/workout?giorno=' + g.iso + '&settimana=' + g.iso + '">Aggiungi</a><button type="button" data-riposo="' + g.iso + '">Riposo</button>') + '</div>';
      }
      var n = Oggi.dataLunga(g.iso).split(' ');
      return '<section class="pi-giorno' + (g.oggi ? ' pi-giorno--oggi' : '') + '" id="g' + g.iso + '" aria-label="' + esc(Oggi.dataLunga(g.iso)) + '">' +
        '<h2 class="pi-data"><span>' + n[0].slice(0, 3) + '</span><strong>' + n[1] + '</strong></h2><div class="pi-schede">' + dentro + '</div></section>';
    }).join('');
  }

  var PAROLE = { fatto: 'fatta', indietro: 'non svolta', saltato: 'saltata', riposo: '' };
  function riga(x) {
    var min = x.min || Number(x.p.total_duration) || 0, t = Oggi.titolo(x.p);
    var sotto = [min && x.stato !== 'riposo' ? min + '′' : '', PAROLE[x.stato] || '', x.stato === 'riposo' ? '' : t.sotto].filter(Boolean).join(', ');
    return '<button type="button" class="vs-scheda pi-scheda pi-scheda--' + x.stato + '" data-scheda="' + esc(x.p.id) + '">' +
      Sagoma.html(blocchi(x), { mini: 7, etichetta: x.stato === 'riposo' ? 'Riposo' : min + ' minuti' }) +
      '<span class="vs-scheda__testo"><span class="workout-title">' + esc(titolo(x.p)) + '</span>' +
      (sotto ? '<span class="vs-scheda__sotto">' + esc(sotto) + '</span>' : '') + '</span></button>';
  }

  // ── Il foglio di una scheda ───────────────────────────────────

  function delGiorno(g, v) { return v.filter(function (p) { return Oggi.giornoDi(p) === g; }); }
  function effetto(m) { return m.tipo === 'libero' ? 'Libero' : (m.tipo === 'scambia' ? 'Scambia con: ' : 'Si aggiunge a: ') + titolo(m.con); }

  function apri(id) {
    var p = scelta = schede.filter(function (x) { return x.id === id; })[0];
    if (!p) return;
    var s = Settimana.stato(p, oggi()), mobile = s === 'da_fare' || s === 'indietro' || s === 'riposo', g0 = Oggi.giornoDi(p);
    $('foglioTitolo').textContent = titolo(p);
    $('foglioDove').textContent = Oggi.dataLunga(g0) + (PAROLE[s] ? ', ' + PAROLE[s] : '');
    $('sposta').hidden = !mobile;
    if (mobile) {
      $('mete').innerHTML = [0, 1, 2, 3, 4, 5, 6].map(function (i) { return Oggi.piu(lun, i); })
        .filter(function (g) { return g >= oggi() && g !== g0; })
        .map(function (g) {
          return '<button type="button" class="vs-voce" data-meta="' + g + '"><span>' + (g === oggi() ? 'Oggi, ' + breve(g) : Oggi.dataLunga(g).split(' ').slice(0, 2).join(' ')) +
            '</span><small>' + esc(effetto(Settimana.mossa(p, delGiorno(g, schede), oggi()))) + '</small></button>';
        }).join('');
      $('altraData').value = ''; $('altraData').min = oggi();
      $('altraMeta').innerHTML = '';
    }
    $('apriScheda').href = '/dashboard?scheda=' + encodeURIComponent(p.id);
    $('modificaScheda').href = '/workout?id=' + encodeURIComponent(p.id) + '&settimana=' + g0;
    $('modificaScheda').hidden = !mobile || s === 'riposo';
    // Solo il riposo messo da qui: quelli del coach fanno parte del piano.
    $('togliRiposo').hidden = !(s === 'riposo' && p.source === 'manual');
    $('foglio').showModal();
  }

  /** Un giorno fuori dalla settimana: prima si guarda cosa c'e', poi si sceglie. */
  async function altraData() {
    var g = $('altraData').value, p = scelta;
    $('altraMeta').innerHTML = '';
    if (!g || g === Oggi.giornoDi(p)) return;
    if (g < oggi()) { $('altraMeta').textContent = 'Quel giorno è già passato.'; return; }
    try {
      var li = await leggiSchede(g, g);
      if (g !== $('altraData').value || p !== scelta) return;
      $('altraMeta').innerHTML = '<button type="button" class="vs-voce" data-meta="' + g + '"><span>Sposta a ' + esc(Oggi.dataLunga(g).toLowerCase()) +
        '</span><small>' + esc(effetto(Settimana.mossa(p, delGiorno(g, li), oggi()))) + '</small></button>';
    } catch (e) { console.warn('Pianifica:', e); $('altraMeta').textContent = 'Non sono riuscito a leggere quel giorno.'; }
  }

  // ── Scritture ─────────────────────────────────────────────────

  async function metti(p, da, a) {
    var r = await sc.from('workout_plans').update({ scheduled_date: a, name: Oggi.nomeSpostato(p.name, da, a) })
      .eq('id', p.id).eq('user_id', utente.id).select('id');
    if (r.error) throw r.error;
    if (!(r.data || []).length) throw new Error('la scheda non esiste più.');
  }

  async function sposta(p, a) {
    var da = Oggi.giornoDi(p);
    // Si rilegge adesso: il coach potrebbe aver scritto dopo l'apertura.
    var m = Settimana.mossa(p, delGiorno(a, await leggiSchede(a, a)), oggi());
    await metti(p, da, a);
    if (m.tipo === 'scambia') {
      try { await metti(m.con, a, da); } catch (e) {
        // A meta' ci sarebbero due schede in un giorno e zero nell'altro.
        await sc.from('workout_plans').update({ scheduled_date: da, name: p.name }).eq('id', p.id).eq('user_id', utente.id);
        throw e;
      }
    }
    return m.tipo === 'scambia' ? 'Scambiate: ' + breve(da) + ' e ' + breve(a) + '.' : 'Spostata a ' + breve(a) + '.';
  }

  async function riposo(g) {
    var riga = { user_id: utente.id, source: 'manual', name: 'Riposo', activity_type: 'mobility', status: 'riposo', total_duration: 0,
                 objective: '', main_phase: 'Riposo.', scheduled_date: g };
    var r = await sc.from('workout_plans').insert([riga]).select('id');
    if (r.error && H.isMissingColumnError(r.error)) { delete riga.source; r = await sc.from('workout_plans').insert([riga]).select('id'); }
    if (r.error) throw r.error;
    return 'Riposo segnato per ' + breve(g) + '.';
  }

  async function togliRiposo(p) {
    var r = await sc.from('workout_plans').delete().eq('id', p.id).eq('user_id', utente.id).eq('status', 'riposo');
    if (r.error) throw r.error;
    return 'Riposo tolto.';
  }

  /** Una scrittura alla volta; poi si rilegge, cosi' si vede cosa c'e' davvero. */
  async function fai(cosa) {
    if (occupato) return;
    occupato = true;
    if ($('foglio').open) $('foglio').close();
    try { window.showToast(await cosa(), 'success'); }
    catch (e) { console.error('Pianifica:', e); window.showToast('Non riuscito: ' + (e.message || 'riprova.'), 'error', 6000); }
    try { await vai(lun); } finally { occupato = false; }
  }

  // ── Avvio ─────────────────────────────────────────────────────

  function collega() {
    $('indietro').addEventListener('click', function () { vai(Oggi.piu(lun, -7)); });
    $('avanti').addEventListener('click', function () { vai(Oggi.piu(lun, 7)); });
    $('tornaOggi').addEventListener('click', function () { vai(oggi()); });
    $('giorni').addEventListener('click', function (e) {
      var b = e.target.closest('[data-scheda], [data-riposo]');
      if (!b) return;
      if (b.dataset.scheda) apri(b.dataset.scheda); else fai(function () { return riposo(b.dataset.riposo); });
    });
    $('foglio').addEventListener('click', function (e) {
      var b = e.target.closest('[data-meta]'), p = scelta;
      if (b) fai(function () { return sposta(p, b.dataset.meta); });
      else if (e.target === this || e.target.closest('#foglioChiudi')) this.close();
    });
    $('togliRiposo').addEventListener('click', function () { var p = scelta; fai(function () { return togliRiposo(p); }); });
    $('altraData').addEventListener('change', altraData);
  }

  async function avvia() {
    var s = await sc.auth.getSession();
    if (s.error || !s.data.session) { window.location.href = '/'; return; }
    utente = s.data.session.user;
    profilo = await H.loadProfile(sc, utente.id).catch(function () { return null; });
    collega();
    var chiesta = new URLSearchParams(location.search).get('settimana') || '';
    await vai(/^\d{4}-\d{2}-\d{2}$/.test(chiesta) && !isNaN(new Date(chiesta)) ? chiesta : oggi());
  }

  avvia();
})();

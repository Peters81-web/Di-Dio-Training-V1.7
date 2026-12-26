/**
 * garmin-anno.js — dall'Archivio, le sedute dell'anno che stanno solo su Garmin
 *
 * Prima si cerca e si mostra cosa manca, poi si aggiunge quello che resta
 * spuntato. Le sedute gia' nell'app non si toccano. Mappe e battito si
 * scaricano dopo, con lo stesso recupero che la pagina ha gia': cosi' se ci
 * si ferma a meta' i totali ci sono comunque.
 */
(function () {
  'use strict';
  var casa = document.getElementById('arcImporta');
  if (!casa) return;
  var sc = window.supabaseClient, esc = window.escapeHtml, GRUPPO = 20;
  var $ = function (id) { return document.getElementById(id); };
  var MESI = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];
  var ATT = { running: 'Corsa', gym: 'Palestra', cycling: 'Bici', yoga: 'Yoga', mobility: 'Mobilità', walking: 'Camminata' };
  var trovate = [], anno = null, occupato = false;

  function quante(n) { return n === 1 ? 'una seduta' : n + ' sedute'; }
  function dice(t) { $('arcImportaStato').textContent = t; }

  // ── Leggere ───────────────────────────────────────────────────

  async function sessione() {
    var s = await sc.auth.getSession();
    if (!s.data.session) throw new Error('Sessione scaduta: accedi di nuovo.');
    return s.data.session;
  }

  async function daGarmin() {
    var out = [], da = 0;
    while (da !== null) {
      var r = await fetch('/api/garmin/elenco?anno=' + anno + '&da=' + da, { headers: { 'Authorization': 'Bearer ' + (await sessione()).access_token } });
      var d = await r.json().catch(function () { return {}; });
      if (!r.ok) throw new Error([d.error || 'Garmin non risponde (' + r.status + ').', d.comeSiRisolve].filter(Boolean).join(' '));
      out = out.concat(d.attivita);
      da = d.prossimo;
      dice('Leggo da Garmin: ' + out.length + ' attività…');
    }
    // Se nel frattempo ne arriva una nuova l'elenco scorre, e una si ripete.
    var viste = {};
    return out.filter(function (a) { return viste[a.activityId] ? false : (viste[a.activityId] = true); });
  }

  /** Le sedute gia' qui. Se la lettura fallisce ci si ferma: sembrerebbero mancare tutte. */
  async function dallApp(uid) {
    var out = [], r;
    do {
      r = await sc.from('completed_workouts').select('id, workout_id, completed_at, actual_duration, distance, workout_plans(name, activity_type, garmin_activity_id)')
        .eq('user_id', uid).gte('completed_at', (anno - 1) + '-12-31').lte('completed_at', (anno + 1) + '-01-02')
        .order('id', { ascending: true }).range(out.length, out.length + 999);
      if (r.error) throw new Error('Non riesco a leggere l’archivio. Riprova.');
      out = out.concat(r.data || []);
    } while ((r.data || []).length === 1000);
    // Il battito solo di quelle senza id di Garmin: serve a sapere se una
    // seduta e' fatta di piu' attivita' (confronto.js). Senza, si va a orario.
    var t = await sc.from('workout_plans').select('id, hr_series').eq('user_id', uid).eq('completed', true).is('garmin_activity_id', null)
      .gte('scheduled_date', (anno - 1) + '-12-31').lte('scheduled_date', (anno + 1) + '-01-01');
    if (t.error && !window.HrModel.isMissingColumnError(t.error)) throw new Error('Non riesco a leggere l’archivio. Riprova.');
    var per = {};
    (t.data || []).forEach(function (p) { per[p.id] = p.hr_series; });
    out.forEach(function (s) { s.tracciato = per[s.workout_id] || null; });
    return out;
  }

  async function cerca() {
    anno = window.ArchivioPagina.anno();
    $('arcImportaEsito').innerHTML = '';
    dice('Leggo da Garmin…');
    // Prima l'archivio: se non si legge, a Garmin non si chiede niente.
    var qui = await dallApp((await sessione()).user.id), di = await daGarmin();
    mostra(di.length, Confronto.confronta(di, qui));
  }

  // ── Mostrare ──────────────────────────────────────────────────

  function riga(a, si, perche) {
    var i = trovate.push(a) - 1, g = Oggi.dataLunga(a.giorno).split(' ');
    var dati = [ATT[a.tipoApp], a.durataMin ? a.durataMin + ' min' : '', a.distanzaKm ? String(a.distanzaKm).replace('.', ',') + ' km' : ''].filter(Boolean).join(', ');
    return '<label class="ar-scelta"><input type="checkbox" value="' + i + '"' + (si ? ' checked' : '') + '><span><strong>' + esc(g[0] + ' ' + g[1] + (perche ? ' ' + g[2] : '')) + '</strong> ' + esc(a.nome || ATT[a.tipoApp]) +
      '<small>' + esc(dati) + (perche ? '. Non la spunto perché ' + esc(perche) + '.' : '') + '</small></span></label>';
  }

  function mostra(tutte, c) {
    trovate = [];
    var per = {};
    c.nuove.slice().sort(function (a, b) { return a.quando < b.quando ? -1 : 1; }).forEach(function (a) { (per[a.giorno.slice(5, 7)] = per[a.giorno.slice(5, 7)] || []).push(a); });
    var mancano = c.nuove.length + c.dubbie.length;
    dice(!tutte ? 'Su Garmin non ci sono attività nel ' + anno + '.'
      : 'Su Garmin ci sono ' + tutte + ' attività nel ' + anno + ': ' + (!mancano ? 'sono già tutte qui.' : !c.gia ? 'nessuna è ancora qui.' : (c.gia === 1 ? 'una è già qui, ' : c.gia + ' sono già qui, ') + mancano + ' no.'));
    var html = Object.keys(per).sort().map(function (m) {
      return '<details class="ar-mancanti"><summary>' + MESI[Number(m) - 1] + '<span>' + quante(per[m].length) + '</span></summary>' + per[m].map(function (a) { return riga(a, true); }).join('') + '</details>';
    }).join('');
    if (c.dubbie.length) {
      html += '<details class="ar-mancanti"' + (c.nuove.length ? '' : ' open') + '><summary>Da controllare<span>' + quante(c.dubbie.length) + '</span></summary>' + c.dubbie.map(function (d) { return riga(d.a, false, d.perche); }).join('') + '</details>';
    }
    if (mancano) html += '<button type="button" class="vs-btn ar-aggiungi" id="arcAggiungi"></button><p class="vs-nota">Le sedute che hai già non cambiano.</p>';
    if (c.doppie.length) {
      html += '<p class="vs-testo ar-doppie">Nell’archivio c’è già qualche doppione: ' + c.doppie.slice(0, 5).map(function (s) {
        return esc(Oggi.dataLunga(Oggi.iso(new Date(s.completed_at))).toLowerCase() + ', ' + s.actual_duration + ' minuti');
      }).join('; ') + '. Apri il giorno e tienine una sola.</p>';
    }
    $('arcImportaEsito').innerHTML = html;
    conta();
  }

  function scelte() { return [].map.call(casa.querySelectorAll('input:checked'), function (x) { return trovate[Number(x.value)]; }); }
  function conta() {
    var b = $('arcAggiungi'), n = scelte().length;
    if (!b) return;
    b.disabled = !n;
    b.textContent = n ? 'Aggiungi ' + quante(n) : 'Nessuna scelta';
  }

  // ── Aggiungere ────────────────────────────────────────────────

  /**
   * Un gruppo: prima le schede, poi le sedute che le raccontano. Se la
   * seconda scrittura fallisce si tolgono le schede appena messe. Se invece
   * la pagina si e' chiusa nel mezzo, la scheda resta senza seduta: non si
   * vede da nessuna parte e bloccherebbe l'attivita', quindi si riusa.
   */
  async function scrivi(gruppo, uid) {
    var r = await sc.from('workout_plans').select('id, garmin_activity_id, completed_workouts(id)').eq('user_id', uid)
      .in('garmin_activity_id', gruppo.map(function (a) { return a.activityId; }));
    if (r.error) throw r.error;
    var schede = [], sedute = [];
    gruppo.forEach(function (a) {
      var c = (r.data || []).filter(function (p) { return Number(p.garmin_activity_id) === Number(a.activityId); })[0];
      if (c && [].concat(c.completed_workouts || []).length) return;     // arrivata intanto da un altro telefono
      var v = Confronto.righe(a, c ? c.id : crypto.randomUUID(), uid);
      if (!c) schede.push(v.scheda);
      sedute.push(v.seduta);
    });
    if (schede.length) { r = await sc.from('workout_plans').insert(schede); if (r.error) throw r.error; }
    if (sedute.length) {
      r = await sc.from('completed_workouts').insert(sedute);
      if (r.error) {
        if (schede.length) await sc.from('workout_plans').delete().eq('user_id', uid).in('id', schede.map(function (p) { return p.id; }));
        throw r.error;
      }
    }
    return sedute.length;
  }

  async function aggiungi() {
    var v = scelte(), uid = (await sessione()).user.id, fatte = 0;
    casa.querySelectorAll('input').forEach(function (x) { x.disabled = true; });
    try {
      for (var i = 0; i < v.length; i += GRUPPO) {
        dice('Aggiungo le sedute: ' + i + ' di ' + v.length + '…');
        fatte += await scrivi(v.slice(i, i + GRUPPO), uid);
      }
    } catch (e) {
      console.error('Garmin, anno:', e);
      if (fatte) await window.ArchivioPagina.ricarica();
      $('arcImportaEsito').innerHTML = '';
      throw new Error((fatte ? 'Aggiunte ' + quante(fatte) + ', poi si è fermato: ' : 'Non aggiunte: ') + (e.message || 'errore') + '. Cerca di nuovo per finire.');
    }
    $('arcImportaEsito').innerHTML = '';
    await window.ArchivioPagina.ricarica();
    var fine = (fatte === 1 ? 'Aggiunta una seduta' : 'Aggiunte ' + quante(fatte)) + ' del ' + anno + '.';
    dice(fine + ' Adesso scarico battito e mappe: qualche minuto, tieni aperta la pagina.');
    await window.ArchivioPagina.recupera();
    dice(fine);
  }

  async function fai(cosa) {
    if (occupato) return;
    occupato = true;
    $('arcCerca').disabled = true;
    var b = $('arcAggiungi');
    if (b) b.disabled = true;
    try { await cosa(); } catch (e) { console.warn('Garmin, anno:', e); dice(e.message); }
    occupato = false;
    $('arcCerca').disabled = false;
  }

  $('arcCerca').addEventListener('click', function () { fai(cerca); });
  casa.addEventListener('change', conta);
  casa.addEventListener('click', function (e) { if (e.target.id === 'arcAggiungi') fai(aggiungi); });
})();

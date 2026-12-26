/**
 * recap.js — la pagina "Il tuo anno"
 *
 * L'indirizzo dice quale: /recap?anno=2026. Senza, l'anno in corso, e a
 * gennaio quello appena finito. I conti stanno in recap-conti.js.
 */
(function () {
  'use strict';
  var sc = window.supabaseClient, H = window.HrModel, esc = window.escapeHtml, r = null, anno = null;
  var $ = function (id) { return document.getElementById(id); };
  var MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
  var ACT = { running: 'Corsa', gym: 'Palestra', yoga: 'Yoga', cycling: 'Bici', mobility: 'Mobilità', walking: 'Camminata', altro: 'Altro' };

  // ── Parole ────────────────────────────────────────────────────
  /** 1234.5 -> "1.234,5". A mano: non tutti i telefoni hanno l'italiano. */
  function numero(n, dec) {
    var p = (dec ? Math.round(n * 10) / 10 : Math.round(n)).toFixed(dec ? 1 : 0).split('.');
    return p[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (p[1] && p[1] !== '0' ? ',' + p[1] : '');
  }
  function ore(min) { min = Math.round(min); return min < 60 ? min + '′' : Math.floor(min / 60) + 'h' + (min % 60 ? ' ' + String(min % 60).padStart(2, '0') + '′' : ''); }
  function passo(s) { return Math.floor(s / 60) + ':' + String(Math.round(s % 60)).padStart(2, '0'); }
  function data(g) { return Oggi.dataLunga(g).replace(/^\S+ /, ''); }
  function quanti(n, uno, tanti) { return numero(n) + ' ' + (n === 1 ? uno : tanti); }
  function maiuscola(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  // ── Lettura ───────────────────────────────────────────────────

  /** Come in Statistiche: hr_series (008) e garmin_zone_seconds (010) possono mancare. */
  async function leggiSedute(uid) {
    var extra = ['hr_series', 'garmin_zone_seconds'];
    for (;;) {
      var x = await sc.from('completed_workouts')
        .select('id, completed_at, actual_duration, calories_burned, distance, heart_rate_avg, workout_plans(' + ['name', 'activity_type'].concat(extra).join(', ') + ')')
        .eq('user_id', uid).gte('completed_at', (anno - 1) + '-12-31').lte('completed_at', (anno + 1) + '-01-02').order('completed_at', { ascending: false });
      if (!x.error) return x.data || [];
      var via = H.isMissingColumnError(x.error) && extra.filter(function (c) { return String(x.error.message).indexOf(c) !== -1; })[0];
      if (!via) throw x.error;
      extra = extra.filter(function (c) { return c !== via; });
    }
  }
  /** Le notti sono un di piu': senza, il recap si fa lo stesso. */
  async function leggiNotti(uid) {
    var x = await sc.from('daily_metrics').select('metric_date, sleep_minutes, resting_hr, hrv_rmssd').eq('user_id', uid)
      .gte('metric_date', anno + '-01-01').lte('metric_date', anno + '-12-31');
    if (x.error && !H.isMissingTableError(x.error)) console.warn('Recap, notti:', x.error);
    return x.data || [];
  }

  // ── Disegno ───────────────────────────────────────────────────

  /** Il numero grande: i chilometri di corsa; senza corse, le ore. */
  function titolone() {
    var t = r.totali, mar = Math.round(t.km / 42.195);
    if (t.km < 1) return { grande: numero(t.min / 60), unita: 'ore', sotto: 'di allenamento, in ' + quanti(t.n, 'seduta', 'sedute') };
    return { grande: numero(t.km), unita: 'km', sotto: mar < 2 ? 'di corsa' : 'di corsa: come ' + mar + ' maratone' };
  }
  function voci() {
    var t = r.totali;
    return [[numero(t.n), t.n === 1 ? 'seduta' : 'sedute'], [numero(t.min / 60), 'ore'], [numero(t.attivi), t.attivi === 1 ? 'giorno attivo' : 'giorni attivi']];
  }

  function disegnaTesta() {
    var g = titolone();
    $('grande').innerHTML = esc(g.grande) + ' <span class="re-unita">' + g.unita + '</span>';
    $('sotto').textContent = maiuscola(g.sotto) + '.';
    $('totali').innerHTML = voci().map(function (v) { return '<div class="vs-dato"><dt>' + v[1] + '</dt><dd>' + v[0] + '</dd></div>'; }).join('');
    $('trama').innerHTML = MESI.map(function (nome, m) {
      var qui = r.mesi[m], html = '', n = new Date(anno, m + 1, 0).getDate();
      for (var i = 1; i <= n; i++) {
        var d = r.giorni[anno + '-' + String(m + 1).padStart(2, '0') + '-' + String(i).padStart(2, '0')];
        html += d ? '<i data-z="' + d.z + '" style="height:' + Math.round(24 + 76 * Math.min(1, d.min / 90)) + '%"></i>' : '<i></i>';
      }
      return '<div class="re-riga' + (qui.futuro ? ' re-riga--futura' : '') + '" role="img" aria-label="' + maiuscola(nome) + ': ' + quanti(qui.attivi, 'giorno attivo', 'giorni attivi') + '"><span aria-hidden="true">' + nome.slice(0, 3) + '</span><div>' + html + '</div></div>';
    }).join('');
    var av = [];
    if (r.comincia) av.push('Nell’app il tuo ' + anno + ' comincia il ' + data(r.comincia) + '. Se ti sei allenato prima, <a class="vs-link" href="/archivio">cerca le sedute su Garmin</a> dall’Archivio.');
    if (r.inCorso) av.push('L’anno non è finito: i numeri si aggiornano fino al 31 dicembre.');
    $('avviso').innerHTML = av.join(' ');
  }

  function disegnaMesi() {
    var conKm = r.totali.km >= 1, max = Math.max.apply(null, r.mesi.map(function (m) { return conKm ? m.km : m.min; }));
    $('mesi').innerHTML = r.mesi.filter(function (m) { return !m.futuro; }).map(function (m) {
      var v = conKm ? m.km : m.min;
      return '<div class="re-mese' + (v && v === max ? ' re-mese--top' : m.n ? '' : ' re-mese--vuoto') + '"><span class="re-mese__nome">' + maiuscola(MESI[m.mese]) + '</span><span class="re-mese__barra"><i style="width:' + (max ? v / max * 100 : 0) + '%"></i></span>' +
        '<span class="re-mese__v">' + (!m.n ? '' : conKm ? numero(m.km) + ' km' : ore(m.min)) + '</span><small>' + (m.n ? quanti(m.n, 'seduta', 'sedute') + ', ' + ore(m.min) : 'niente') + '</small></div>';
    }).join('');
  }

  function elenco(li) { return li.map(function (x) { return '<div><dt>' + x[0] + '<small>' + esc(x[1]) + '</small></dt><dd>' + x[2] + '</dd></div>'; }).join(''); }

  function disegnaMomenti() {
    var x = r.record, li = [], top = r.mesi.reduce(function (a, m) { return m.min > a.min ? m : a; });
    if (x.lunga) li.push(['La corsa più lunga', data(x.lunga.giorno), numero(x.lunga.km, 1) + ' km']);
    if (x.veloce) li.push(['Il passo migliore, da 5 km in su', data(x.veloce.giorno) + ', ' + numero(x.veloce.km, 1) + ' km', passo(x.veloce.passo) + ' /km']);
    if (x.settimana) li.push(['La settimana con più chilometri', data(x.settimana.da) + ' – ' + data(x.settimana.a), numero(x.settimana.km, 1) + ' km']);
    if (top.min) li.push(['Il mese in cui hai lavorato di più', MESI[top.mese], ore(top.min)]);
    if (r.serie) li.push(['La serie più lunga', 'dal ' + data(r.serie.da) + ' al ' + data(r.serie.a), r.serie.n + ' giorni']);
    $('momenti').innerHTML = elenco(li);
  }

  function disegnaGare() {
    $('sezGare').hidden = !r.gare.length;
    $('titoloGare').textContent = r.gare.length === 1 ? 'La gara' : 'Le ' + r.gare.length + ' gare';
    $('gare').innerHTML = r.gare.map(function (g) {
      return '<article class="re-gara"><h3>' + esc(g.titolo) + '</h3><p>' + data(g.giorno) + '</p><strong>' + passo(g.passo) + '<small> /km</small></strong><p>' +
        numero(g.km, 1) + ' km in ' + ore(g.min) + (g.fc ? ', ' + g.fc + ' bpm' : '') + '</p></article>';
    }).join('');
    var a = r.gare[0], b = r.gare[r.gare.length - 1], frase = '';
    // Si confrontano solo gare lunghe uguali: il passo di un 5 km non dice niente su un 10.
    if (r.gare.length > 1 && Math.abs(a.km - b.km) <= .5 && a.passo !== b.passo) {
      var d = Math.abs(a.passo - b.passo);
      frase = 'Dalla prima all’ultima, ' + quanti(d, 'secondo', 'secondi') + ' al chilometro in ' + (b.passo < a.passo ? 'meno' : 'più') + '.';
    }
    $('fraseGare').textContent = frase;
  }

  function disegnaMotore() {
    var m = r.motore, html = '';
    if (m) {
      var d = m.prima.passo - m.dopo.passo;
      html = '<p class="vs-testo">' + (Math.abs(d) < 3 ? 'Nelle corse facili il passo è rimasto lo stesso, a parità di fatica.'
        : 'Nelle corse facili adesso vai <strong>' + Math.abs(d) + ' secondi al chilometro più ' + (d > 0 ? 'veloce' : 'piano') + '</strong>' +
          (Math.abs(m.prima.fc - m.dopo.fc) <= 2 ? ', con lo stesso battito.' : ', col battito da ' + m.prima.fc + ' a ' + m.dopo.fc + '.')) + '</p>' +
        '<div class="re-confronto">' + [['Le prime ' + m.prima.n, m.prima], ['Le ultime ' + m.dopo.n, m.dopo]].map(function (x) {
          return '<div><span>' + x[0] + '</span><strong>' + passo(x[1].passo) + '<small> /km</small></strong><span>' + x[1].fc + ' bpm, ' + data(x[1].da) + ' – ' + data(x[1].a) + '</span></div>';
        }).join('') + '</div><p class="vs-nota">Corse di almeno venti minuti col battito medio in Z2.</p>';
    }
    var n = r.notti, li = [], cambio = function (o, f) { return o.prima ? f(o.prima.v) + ' a ' + MESI[o.prima.mese] + ', ' + f(o.dopo.v) + ' a ' + MESI[o.dopo.mese] : 'media di ' + o.n + ' notti'; };
    if (n.sonno) li.push(['Il sonno', cambio(n.sonno, ore), ore(n.sonno.media)]);
    if (n.riposo) li.push(['Il battito a riposo', cambio(n.riposo, function (v) { return numero(v); }), numero(n.riposo.media) + ' bpm']);
    if (n.variabilita) li.push(['La variabilità', cambio(n.variabilita, function (v) { return numero(v); }), numero(n.variabilita.media) + ' ms']);
    $('motore').innerHTML = html + (li.length ? '<dl class="re-elenco">' + elenco(li) + '</dl>' : '');
    $('sezMotore').hidden = !html && !li.length;
  }

  function disegnaTempo() {
    var z = r.zone, tot = r.totali.min;
    $('zone').innerHTML = z.tot ? '<p class="vs-testo"><strong>' + z.facile + '% facile</strong>, in Z1 e Z2. Il resto è il lavoro che fa salire il passo.</p><div class="re-zone" aria-hidden="true">' +
      [1, 2, 3, 4, 5].map(function (i) { return z.min[i] >= z.tot / 200 ? '<i data-z="' + i + '" style="flex-grow:' + Math.round(z.min[i]) + '"></i>' : ''; }).join('') + '</div><p class="vs-nota re-zone__nomi">' +
      [1, 2, 3, 4, 5].map(function (i) { return '<span><i data-z="' + i + '"></i>Z' + i + ' ' + Math.round(z.min[i] / z.tot * 100) + '%</span>'; }).join('') + '</p>' : '';
    $('attivita').innerHTML = elenco(r.attivita.map(function (a) { return [ACT[a.tipo] || a.tipo, quanti(a.n, 'seduta', 'sedute') + ', ' + (Math.round(a.min / tot * 100) || 'meno dell’1') + '%', ore(a.min)]; }));
  }

  function disegna() {
    document.title = 'Il tuo ' + anno + ' - Vortex Stride';
    $('titolo').textContent = 'Il tuo ' + anno;
    var c = r.totali.n > 0;
    $('corpo').hidden = $('pieno').hidden = !c;
    if (!c) { $('avviso').innerHTML = 'Nell’app non ci sono sedute del ' + anno + '. Puoi <a class="vs-link" href="/archivio">cercarle su Garmin</a> dall’Archivio.'; return; }
    disegnaTesta(); disegnaMesi(); disegnaMomenti(); disegnaGare(); disegnaMotore(); disegnaTempo();
  }

  // ── Avvio ─────────────────────────────────────────────────────

  $('condividi').addEventListener('click', async function () {
    var b = this;
    b.disabled = true; $('condivisa').textContent = '';
    try {
      var img = await RecapImmagine.disegna(r, Object.assign(titolone(), { voci: voci(), mesi: MESI.map(function (m) { return m.slice(0, 3); }) }), document.querySelector('.vs-notte'));
      if (await RecapImmagine.manda(img, 'il-mio-' + anno + '.png') === 'scaricata') $('condivisa').textContent = 'Immagine scaricata.';
    } catch (e) { console.error('Recap, immagine:', e); $('condivisa').textContent = 'Non sono riuscito a creare l’immagine.'; }
    b.disabled = false;
  });

  (async function () {
    var s = await sc.auth.getSession();
    if (s.error || !s.data.session) { window.location.href = '/'; return; }
    var oggi = Oggi.iso(new Date()), chiesto = new URLSearchParams(location.search).get('anno') || '', uid = s.data.session.user.id;
    anno = /^20\d{2}$/.test(chiesto) ? Number(chiesto) : Recap.annoDaMostrare(oggi);
    $('titolo').textContent = 'Il tuo ' + anno;
    try {
      var x = await Promise.all([leggiSedute(uid), leggiNotti(uid), H.loadProfile(sc, uid).catch(function () { return null; })]);
      r = Recap.fai(x[0], x[1], anno, oggi, x[2], H);
      disegna();
    } catch (e) {
      console.error('Recap:', e);
      $('avviso').textContent = 'Non sono riuscito a leggere gli allenamenti. Ricarica la pagina.';
    }
  })();
})();

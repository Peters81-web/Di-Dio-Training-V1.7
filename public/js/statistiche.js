/**
 * statistiche.js — la pagina Statistiche: legge i dati e disegna
 *
 * I conti stanno in conti.js. Qui non c'e' una libreria di grafici: sono
 * colonne e punti, e disegnandoli in casa hanno la stessa inclinazione e
 * gli stessi colori della sagoma. La pagina ne guadagna 200 KB.
 *
 * Ogni grafico ha UNA misura alla volta e una riga sopra che dice in
 * chiaro il valore toccato: su un telefono non c'e' il passaggio del mouse.
 */
(function () {
  'use strict';
  var H = window.HrModel, esc = window.escapeHtml;
  var profilo = null, sedute = [], piani = [];
  var stato = { giorni: 30, misura: 'km', lente: 'fc' };
  var $ = function (id) { return document.getElementById(id); };

  var ZONE = { 1: 'Z1', 2: 'Z2', 3: 'Z3', 4: 'Z4', 5: 'Z5', forza: 'Palestra', senza: 'Senza battito' };
  var PARTI = ['1', '2', '3', '4', '5', 'forza', 'senza'];
  var ACT = { running: 'Corsa', gym: 'Palestra', yoga: 'Yoga', cycling: 'Bici', mobility: 'Mobilità', walking: 'Camminata', altro: 'Altro' };

  // ── Parole ────────────────────────────────────────────────────
  function virgola(n) { return (Math.round(n * 10) / 10).toFixed(1).replace('.', ',').replace(/,0$/, ''); }
  function ore(min) {
    min = Math.round(min);
    return min < 60 ? min + '′' : Math.floor(min / 60) + 'h' + (min % 60 ? ' ' + String(min % 60).padStart(2, '0') + '′' : '');
  }
  function passo(s) { return Math.floor(s / 60) + ':' + String(Math.round(s % 60)).padStart(2, '0'); }
  function quanti(n, uno, tanti) { return n + ' ' + (n === 1 ? uno : tanti); }
  var SCRIVI = {
    km:   function (v) { return virgola(v) + ' km'; },
    min:  ore,
    kcal: function (v) { return Math.round(v) + ' kcal'; }
  };

  // ── Lettura ───────────────────────────────────────────────────

  /**
   * Le colonne delle migrazioni possono mancare: hr_series (008) e
   * garmin_zone_seconds (010) sulle sedute, source (004) sulle schede. Si
   * toglie solo quella che manca: senza battito le zone ripiegano sulla
   * media, senza source la pagina non sa dire quali schede sono del coach.
   *
   * L'ordine e' DECRESCENTE: il database restituisce al massimo mille righe,
   * e se un giorno non bastassero devono restare fuori le piu' vecchie.
   */
  async function leggi(sc, uid, tabella, quando, colonne, extra) {
    for (;;) {
      var r = await sc.from(tabella).select(colonne(extra)).eq('user_id', uid).order(quando, { ascending: false });
      if (!r.error) return (r.data || []).filter(function (x) { return x[quando]; });
      var via = H.isMissingColumnError(r.error) && extra.filter(function (x) { return String(r.error.message).indexOf(x) !== -1; })[0];
      if (!via) throw r.error;
      console.warn('Statistiche: colonna ' + via + ' assente, eseguire le migrazioni.');
      extra = extra.filter(function (x) { return x !== via; });
    }
  }

  async function avvia() {
    var sc = window.supabaseClient;
    var s = await sc.auth.getSession();
    if (s.error || !s.data.session) { window.location.href = '/'; return; }
    var uid = s.data.session.user.id;
    try {
      var r = await Promise.all([
        leggi(sc, uid, 'completed_workouts', 'completed_at', function (x) {
          return 'id,workout_id,completed_at,actual_duration,calories_burned,distance,heart_rate_avg,' +
                 'workout_plans(' + ['name', 'activity_type'].concat(x).join(',') + ')';
        }, ['hr_series', 'garmin_zone_seconds']),
        leggi(sc, uid, 'workout_plans', 'scheduled_date', function (x) {
          return ['id,name,status,completed,scheduled_date'].concat(x).join(',');
        }, ['source']),
        H.loadProfile(sc, uid).catch(function () { return null; })
      ]);
      sedute = r[0]; piani = r[1]; profilo = r[2];
    } catch (e) {
      console.error('Statistiche:', e);
      $('riepilogo').innerHTML = '<p class="vs-testo">Non sono riuscito a leggere gli allenamenti. Ricarica la pagina.</p>';
      return;
    }
    scelta('periodo', function (v) { stato.giorni = Number(v); disegna(); });
    scelta('misura', function (v) { stato.misura = v; disegnaColonne(); });
    scelta('lente', function (v) { stato.lente = v; disegnaCorse(); });
    disegna();
  }

  /** Un gruppo di pulsanti in cui ne vale uno alla volta. */
  function scelta(id, fatto) {
    $(id).addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      $(id).querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      fatto(b.dataset.v);
    });
  }

  // ── Riepilogo ─────────────────────────────────────────────────

  function dati(voci) {
    return '<dl class="vs-dati">' + voci.map(function (d) {
      return '<div class="vs-dato"><dt>' + d[1] + '</dt><dd>' + d[0] + '</dd></div>';
    }).join('') + '</dl>';
  }

  function disegna() {
    var oggi = Oggi.iso(new Date());
    var p = Conti.periodo(sedute, stato.giorni, oggi), t = p.ora;
    $('corpo').hidden = !sedute.length;
    if (!sedute.length) {
      $('riepilogo').innerHTML = '<h1 class="vs-titolo vs-titolo--medio">Ancora niente</h1>' +
        '<p class="vs-testo">I numeri compaiono dopo il primo allenamento registrato.</p>';
      return;
    }
    // In grande i chilometri di corsa; senza corse, le ore.
    var conKm = t.km > 0;
    var quando = stato.giorni ? 'negli ultimi ' + (stato.giorni === 90 ? '3 mesi' : stato.giorni + ' giorni')
      : 'dal ' + Oggi.dataLunga(Oggi.iso(new Date(sedute[sedute.length - 1].completed_at))).replace(/^\S+ /, '');
    var v = p.prima && Conti.variazione(conKm ? t.km : t.min, conKm ? p.prima.km : p.prima.min);
    var prima = stato.giorni === 90 ? 'dei 3 mesi prima' : 'dei ' + stato.giorni + ' prima';
    var confronto = v === null || v === undefined ? '' : v === 0 ? ', quanto nei precedenti' : ', il ' + Math.abs(v) + '% in ' + (v > 0 ? 'più ' : 'meno ') + prima;
    $('riepilogo').innerHTML =
      '<h1 class="vs-titolo">' + (conKm ? virgola(t.km) + ' <span class="st-unita">km</span>' : ore(t.min)) + '</h1>' +
      '<p class="vs-testo">' + (conKm ? 'corsi ' : 'di allenamento ') + quando + confronto + '.</p>' +
      dati([[t.n, t.n === 1 ? 'seduta' : 'sedute'], [ore(t.min), 'di lavoro'], [t.attivi, t.attivi === 1 ? 'giorno attivo' : 'giorni attivi'], [t.kcal, 'kcal']]);
    disegnaColonne(); disegnaZone(p.sedute); disegnaCorse(); disegnaAderenza(p.da, oggi); disegnaAttivita(p.sedute); disegnaRecord();
  }

  // ── Colonne ───────────────────────────────────────────────────

  /** Le righe di fondo coi loro valori. h: altezza in percentuale. */
  function griglia(tacche, scrivi, max) {
    return tacche.slice(1).map(function (t) {
      return '<span class="st-riga" style="bottom:' + t / max * 100 + '%"><span>' + scrivi(t) + '</span></span>';
    }).join('');
  }

  function disegnaColonne() {
    var oggi = Oggi.iso(new Date()), m = stato.misura;
    var col = Conti.colonne(sedute, stato.giorni, oggi, profilo, H);
    var giorni = stato.giorni === 7, mesi = !giorni && col[0].da.slice(8) === '01' && col.length > 1 && col[1].da.slice(8) === '01';
    $('titoloColonne').textContent = giorni ? 'Ogni giorno' : mesi ? 'Ogni mese' : 'Ogni settimana';
    var tacche = Conti.tacche(Math.max.apply(null, col.map(function (k) { return k[m]; })), m === 'min');
    var max = tacche[tacche.length - 1], ogni = Math.ceil(col.length / Math.max(3, Math.min(8, Math.floor(($('colonne').clientWidth - 46) / 58))));

    var parti = function (k) {
      if (m !== 'min') return '<span class="st-parte" style="flex-grow:1"></span>';
      return PARTI.filter(function (z) { return k.parti[z] >= .5; }).map(function (z) {
        return '<span class="st-parte" data-z="' + z + '" style="flex-grow:' + k.parti[z].toFixed(1) + '"></span>';
      }).join('');
    };
    $('colonne').classList.toggle('st-grafico--zone', m === 'min');
    $('colonne').innerHTML = griglia(tacche, SCRIVI[m], max) + '<div class="st-colonne">' + col.map(function (k, i) {
      // L'etichetta parte dall'ultima colonna: la settimana in corso la porta sempre.
      var scritta = (col.length - 1 - i) % ogni === 0;
      return '<button type="button" class="st-colonna" data-i="' + i + '" aria-label="' + esc(k.lunga + ': ' + SCRIVI[m](k[m]) + ', ' + quanti(k.n, 'seduta', 'sedute')) + '">' +
        '<span class="st-barra' + (k.inCorso ? ' st-barra--corso' : '') + '" style="height:' + k[m] / max * 100 + '%">' + parti(k) + '</span>' +
        '<span class="st-asse">' + (scritta ? k.corta : '') + '</span></button>';
    }).join('') + '</div>';

    var leggi = function (i) {
      var k = col[i];
      $('lettoColonne').innerHTML = '<strong>' + SCRIVI[m](k[m]) + '</strong> ' + esc(k.lunga) + (k.inCorso ? ', in corso' : '') + ', ' + quanti(k.n, 'seduta', 'sedute');
      $('colonne').querySelectorAll('.st-colonna').forEach(function (b, j) { b.classList.toggle('st-scelta', j === i); });
    };
    ascolta($('colonne'), '.st-colonna', leggi);
    // Si apre sull'ultima con qualcosa dentro: "0 km" non e' un buon inizio.
    var ultima = col.length - 1;
    while (ultima > 0 && !col[ultima][m]) ultima--;
    leggi(ultima);

    var usate = PARTI.filter(function (z) { return col.some(function (k) { return k.parti[z] >= .5; }); });
    $('legendaColonne').hidden = m !== 'min';
    $('legendaColonne').innerHTML = usate.map(function (z) { return '<span><i data-z="' + z + '"></i>' + ZONE[z] + '</span>'; }).join('');
    $('tabellaColonne').innerHTML = '<table><thead><tr><th scope="col">' + (giorni ? 'Giorno' : mesi ? 'Mese' : 'Settimana') +
      '</th><th scope="col">Km</th><th scope="col">Tempo</th><th scope="col">Kcal</th></tr></thead><tbody>' +
      col.slice().reverse().map(function (k) {
        return '<tr><th scope="row">' + esc(k.lunga) + '</th><td>' + virgola(k.km) + '</td><td>' + ore(k.min) + '</td><td>' + Math.round(k.kcal) + '</td></tr>';
      }).join('') + '</tbody></table>';
  }

  /** Tocco, fuoco da tastiera e passaggio del mouse leggono la stessa cosa. */
  function ascolta(box, sel, leggi) {
    var usa = function (e) { var b = e.target.closest && e.target.closest(sel); if (b) leggi(Number(b.dataset.i)); };
    box.onclick = usa;
    box.onpointerover = function (e) { if (e.pointerType === 'mouse') usa(e); };
    if (!box.__fuoco) { box.addEventListener('focusin', function (e) { box.__usa(e); }); box.__fuoco = true; }
    box.__usa = usa;
  }

  // ── Zone ──────────────────────────────────────────────────────

  function disegnaZone(v) {
    var z = Conti.zoneTotali(v, profilo, H);
    if (!z.tot) {
      $('zone').innerHTML = '<p class="vs-testo">' + (profilo && (profilo.maxHr || profilo.zoneLowers)
        ? 'In questo periodo non ci sono sedute di corsa, bici o cammino con il battito.'
        : 'Per calcolare le zone serve la data di nascita o la FC massima: aggiungila nel <a class="vs-link" href="/profile">profilo</a>.') + '</p>';
      return;
    }
    var righe = H.bounds(profilo.maxHr, profilo.restHr, profilo.zoneLowers).map(function (b) {
      var m = z.min[b.n], pct = Math.round(m / z.tot * 100);
      return '<div class="hrz-row"><span class="hrz-tag">Z' + b.n + '</span>' +
        '<span class="hrz-name">' + esc(b.name) + '<span class="hrz-da">' + b.lo + (b.hi === Infinity ? '+' : '–' + (b.hi - 1)) + '</span></span>' +
        '<span class="hrz-bar"><span class="hrz-fill" data-z="' + b.n + '" style="width:' + m / z.tot * 100 + '%"></span></span>' +
        '<span class="hrz-time">' + ore(m) + '</span><span class="hrz-pct">' + pct + '%</span></div>';
    }).join('');
    var media = z.sedute - z.vere;
    $('zone').innerHTML = '<p class="st-frase"><strong>' + z.facile + '%</strong> del tempo in Z1 e Z2, cioè facile</p>' + righe +
      '<p class="hrz-note">' + (media === 0 ? 'Dal battito registrato durante ' + quanti(z.sedute, 'seduta', 'sedute') + '.'
        : 'Dal battito registrato durante ' + quanti(z.vere, 'seduta', 'sedute') + '. ' + (media === 1 ? 'Un’altra ha' : 'Altre ' + media + ' hanno') + ' solo la media, e finisce tutta in una zona.') +
      ' La palestra non è compresa.</p>';
  }

  // ── Corsa per corsa ───────────────────────────────────────────

  function disegnaCorse() {
    var oggi = Oggi.iso(new Date());
    var tutte = Conti.corse(sedute), da = stato.giorni ? Oggi.piu(oggi, -(stato.giorni - 1)) : '';
    var l = stato.lente, voci = tutte.filter(function (c) { return c.giorno >= da && c[l]; });
    var scrivi = l === 'fc' ? function (v) { return Math.round(v) + ' bpm'; } : function (v) { return passo(v) + ' /km'; };
    $('lente').hidden = !voci.length;
    $('corse').hidden = voci.length < 2;
    if (voci.length < 2) {
      $('lettoCorse').textContent = '';
      $('notaCorse').textContent = voci.length ? 'Una corsa sola in questo periodo: ' + scrivi(voci[0][l]) + '. Per un andamento ne servono almeno due.'
        : 'Nessuna corsa in questo periodo.';
      return;
    }
    var valori = voci.map(function (c) { return c[l]; });
    var passoT = l === 'fc' ? 10 : 30;
    var lo = Math.floor((Math.min.apply(null, valori) - 1) / passoT) * passoT, hi = Math.ceil((Math.max.apply(null, valori) + 1) / passoT) * passoT;
    while ((hi - lo) / passoT > 5) { passoT *= 2; lo = Math.floor(lo / passoT) * passoT; hi = Math.ceil(hi / passoT) * passoT; }
    // Il passo si legge al contrario: piu' in alto = piu' veloce.
    var y = function (v) { var q = (v - lo) / (hi - lo) * 100; return l === 'fc' ? q : 100 - q; };
    var t0 = new Date(voci[0].quando), t1 = new Date(voci[voci.length - 1].quando);
    var x = function (c) { return t1 > t0 ? (new Date(c.quando) - t0) / (t1 - t0) * 100 : 50; };

    var righe = '';
    for (var t = lo; t <= hi; t += passoT) righe += '<span class="st-riga" style="bottom:' + y(t) + '%"><span>' + (l === 'fc' ? t : passo(t)) + '</span></span>';
    // La media si calcola su TUTTE le corse: a inizio periodo conta anche quelle di prima.
    var mm = {}, conDato = tutte.filter(function (c) { return c[l]; });
    Conti.mediaMobile(conDato.map(function (c) { return c[l]; }), 5).forEach(function (m, i) { mm[conDato[i].id] = m; });
    var linea = voci.filter(function (c) { return mm[c.id]; }).map(function (c) { return x(c).toFixed(2) + ',' + (100 - y(mm[c.id])).toFixed(2); });

    // Con meno di cinque punti la linea parlerebbe di corse che non si vedono.
    var conLinea = voci.length >= 5 && linea.length > 1;

    $('corse').innerHTML = righe + '<div class="st-piano" tabindex="0" role="group" aria-label="Le corse del periodo: frecce per scorrerle">' +
      (conLinea ? '<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="' + linea.join(' ') + '"/></svg>' : '') +
      voci.map(function (c, i) { return '<i class="st-punto" data-i="' + i + '" style="left:' + x(c).toFixed(2) + '%;bottom:' + y(c[l]).toFixed(2) + '%"></i>'; }).join('') +
      '</div><div class="st-estremi"><span>' + Conti.breve(voci[0].giorno) + '</span><span>' + Conti.breve(voci[voci.length - 1].giorno) + '</span></div>';

    var scelto = voci.length - 1;
    var leggi = function (i) {
      scelto = Math.max(0, Math.min(voci.length - 1, i));
      var c = voci[scelto];
      $('lettoCorse').innerHTML = '<strong>' + scrivi(c[l]) + '</strong> ' + Conti.breve(c.giorno) + ', ' +
        esc(Oggi.titolo({ name: c.nome }).titolo) + ', ' + virgola(c.km) + ' km';
      $('corse').querySelectorAll('.st-punto').forEach(function (p, j) { p.classList.toggle('st-scelta', j === scelto); });
    };
    // Si prende il punto piu' vicino al dito: undici pixel non si centrano.
    var vicino = function (e) {
      var r = e.currentTarget.getBoundingClientRect(), px = (e.clientX - r.left) / r.width * 100, py = 100 - (e.clientY - r.top) / r.height * 100;
      var k = r.height / r.width, best = 0, d = Infinity;
      voci.forEach(function (c, i) {
        var q = Math.pow(x(c) - px, 2) + Math.pow((y(c[l]) - py) * k, 2);
        if (q < d) { d = q; best = i; }
      });
      leggi(best);
    };
    var plot = $('corse').querySelector('.st-piano');
    plot.addEventListener('pointerdown', vicino);
    plot.addEventListener('pointermove', function (e) { if (e.pointerType === 'mouse' || e.buttons) vicino(e); });
    plot.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      leggi(scelto + (e.key === 'ArrowLeft' ? -1 : 1));
    });
    leggi(scelto);
    $('notaCorse').textContent = (l === 'fc' ? 'Ogni punto è il battito medio di una corsa.' : 'Ogni punto è il passo medio di una corsa, pause comprese: più in alto, più veloce.') +
      (conLinea ? ' La linea è la media delle ultime cinque.' : '');
  }

  // ── Aderenza ──────────────────────────────────────────────────

  function disegnaAderenza(da, oggi) {
    var a = Conti.aderenza(piani, da, oggi), c = a.conta;
    if (!a.voci.length) {
      $('aderenza').innerHTML = '<p class="vs-testo">Nessuna scheda del coach in questo periodo.</p>';
      return;
    }
    var voce = function (stato, n, uno, tanti) { return n ? '<span><i data-s="' + stato + '"></i>' + quanti(n, uno, tanti) + '</span>' : ''; };
    $('aderenza').innerHTML = '<p class="st-frase"><strong>' + a.pct + '%</strong> delle ' + a.voci.length + ' schede del coach rispettate</p>' +
      '<div class="st-tacche" role="img" aria-label="' + esc(c.fatto + ' fatte, ' + c.riposo + ' riposi, ' + c.saltato + ' saltate, ' + c.indietro + ' non svolte') + '">' +
      a.voci.map(function (v) { return '<i data-s="' + v.stato + '" title="' + esc(Conti.breve(v.giorno) + ': ' + Oggi.titolo({ name: v.nome }).titolo) + '"></i>'; }).join('') + '</div>' +
      '<div class="st-legenda">' + voce('fatto', c.fatto, 'fatta', 'fatte') + voce('riposo', c.riposo, 'riposo', 'riposi') +
      voce('saltato', c.saltato, 'saltata', 'saltate') + voce('indietro', c.indietro, 'non svolta', 'non svolte') + '</div>' +
      '<p class="vs-nota">Il riposo previsto conta come rispettato.</p>';
  }

  // ── Attivita' e record ────────────────────────────────────────

  function disegnaAttivita(v) {
    var voci = Conti.attivita(v), max = voci.length ? voci[0].min || 1 : 1;
    $('sezAttivita').hidden = !voci.length;
    $('attivita').innerHTML = voci.map(function (a) {
      return '<div class="st-att"><span class="st-att__nome">' + (ACT[a.tipo] || 'Altro') + '</span>' +
        '<span class="hrz-bar"><span class="st-att__barra" style="width:' + a.min / max * 100 + '%"></span></span>' +
        '<span class="hrz-time">' + ore(a.min) + '</span><span class="st-att__n">' + quanti(a.n, 'seduta', 'sedute') + '</span></div>';
    }).join('');
  }

  function disegnaRecord() {
    var r = Conti.record(sedute), t = Conti.totali(sedute), righe = [];
    if (r.lunga) righe.push(['La corsa più lunga', virgola(r.lunga.km) + ' km', Conti.breve(r.lunga.giorno)]);
    // Durata in minuti interi e distanza al decimale: il passo vero puo'
    // scostarsi di qualche secondo, e si dice.
    if (r.veloce) righe.push(['La più veloce, dai 5 km in su', 'circa ' + passo(r.veloce.passo) + ' /km', Conti.breve(r.veloce.giorno) + ', ' + virgola(r.veloce.km) + ' km']);
    if (r.settimana) righe.push(['La settimana con più corsa', virgola(r.settimana.km) + ' km', Conti.breve(r.settimana.da) + ' – ' + Conti.breve(r.settimana.a)]);
    righe.push(['In tutto', ore(t.min).replace(/ .*/, ''), quanti(t.n, 'seduta', 'sedute') + ', ' + virgola(t.km) + ' km di corsa']);
    $('record').innerHTML = '<dl class="st-record">' + righe.map(function (x) {
      return '<div><dt>' + x[0] + '<small>' + esc(x[2]) + '</small></dt><dd>' + x[1] + '</dd></div>';
    }).join('') + '</dl>';
  }

  avvia();
})();

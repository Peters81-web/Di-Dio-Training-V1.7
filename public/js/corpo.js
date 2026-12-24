/**
 * corpo.js — i numeri della pagina Profilo
 *
 * Solo calcoli su righe di body_measurements. Una riga puo' avere il peso,
 * l'altezza o tutt'e due: si cerca ogni misura per conto suo. Prima si
 * prendeva la riga piu' recente intera, e bastava registrare solo il peso
 * perche' altezza e BMI sparissero dalla pagina.
 */
(function (radice) {
  'use strict';

  /** '2026-10-04T00:00:00+00:00' -> '2026-10-04': e' un giorno, non un'ora. */
  function giorno(r) { return String(r.date || '').slice(0, 10); }

  function ordina(righe) {
    return (righe || []).slice().sort(function (a, b) { return giorno(a).localeCompare(giorno(b)); });
  }

  function con(righe, campo) { return ordina(righe).filter(function (r) { return Number(r[campo]) > 0; }); }

  /** L'ultimo valore registrato di una misura, col suo giorno. null se manca. */
  function ultimo(righe, campo) {
    var v = con(righe, campo), r = v[v.length - 1];
    return r ? { valore: Number(r[campo]), giorno: giorno(r) } : null;
  }

  /**
   * Quanto e' cambiata una misura, e rispetto a QUANDO. Il confronto e' con la
   * misura di almeno una settimana prima: da un giorno all'altro cambia
   * l'acqua. Il giorno si dice sempre: "variazione in 7 giorni" era
   * scritto anche quando le due misure erano lontane mesi.
   */
  function variazione(righe, campo) {
    var v = con(righe, campo);
    if (v.length < 2) return null;
    var ora = v[v.length - 1], limite = new Date(giorno(ora) + 'T12:00:00Z').getTime() - 7 * 86400000;
    var prima = v.slice(0, -1).filter(function (r) { return new Date(giorno(r) + 'T12:00:00Z').getTime() <= limite; }).pop() || v[0];
    return { di: Math.round((Number(ora[campo]) - Number(prima[campo])) * 10) / 10, da: giorno(prima) };
  }

  /**
   * La media delle due settimane che finiscono con l'ultima misura: sul
   * girovita una misura sola balla di un centimetro. null se in quelle due
   * settimane ce n'e' una sola, perche' non sarebbe una media.
   */
  function media2Settimane(righe, campo) {
    var v = con(righe, campo);
    if (!v.length) return null;
    var da = new Date(giorno(v[v.length - 1]) + 'T12:00:00Z').getTime() - 14 * 86400000;
    v = v.filter(function (r) { return new Date(giorno(r) + 'T12:00:00Z').getTime() > da; });
    return v.length < 2 ? null : Math.round(v.reduce(function (s, r) { return s + Number(r[campo]); }, 0) / v.length * 10) / 10;
  }

  /**
   * Il traguardo del girovita, dagli obiettivi scritti a parole:
   * "Circonferenza vita sotto 97 cm (partenza 101,5 cm...)" -> 97.
   * Vale il primo numero in centimetri dopo la parola.
   */
  function obiettivoVita(obiettivi) {
    var out = null;
    (obiettivi || []).some(function (o) {
      if (o.completed) return false;
      var m = /(?:giro\s?vita|circonferenza\s+(?:della\s+)?vita)\D{0,40}?(\d{2,3}(?:[.,]\d)?)\s*cm/i.exec(String(o.description || ''));
      if (!m) return false;
      var g = String(o.target_date || '').slice(0, 10);
      out = { cm: Number(m[1].replace(',', '.')), entro: /^\d{4}-\d{2}-\d{2}$/.test(g) ? g : null };
      return true;
    });
    return out;
  }

  /**
   * Tocca misurare il girovita? Se si', il lunedi' della settimana; se no, null.
   * Una misura a settimana, solo finche' c'e' un obiettivo da raggiungere.
   * Chi si e' misurato da venerdi' in poi e' a posto anche per la settimana
   * dopo: richiederlo il lunedi' misurerebbe la cena, non l'andamento.
   */
  function toccaVita(righe, meta, oggi) {
    if (!meta || meta.entro && meta.entro < oggi) return null;
    var g = new Date(oggi + 'T12:00:00Z'), indietro = function (n) { return new Date(g.getTime() - n * 86400000).toISOString().slice(0, 10); };
    var daLunedi = (g.getUTCDay() + 6) % 7, u = ultimo(righe, 'waist');
    return u && u.giorno >= indietro(daLunedi + 3) ? null : indietro(daLunedi);
  }

  /** Gli anni compiuti. Dividendo i giorni per 365,25 il compleanno arrivava un giorno dopo o prima. */
  function eta(nascita, oggi) {
    var n = String(nascita || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(n)) return null;
    return Number(oggi.slice(0, 4)) - Number(n.slice(0, 4)) - (oggi.slice(5) < n.slice(5) ? 1 : 0);
  }

  function bmi(kg, cm) { return kg > 0 && cm > 0 ? Math.round(kg / Math.pow(cm / 100, 2) * 10) / 10 : null; }

  /**
   * I confini delle zone scritti a mano: cinque bpm crescenti.
   * { ok, valori }: vuoto va bene e vale null, cioe' "usa la formula".
   */
  function confini(testo) {
    var v = String(testo || '').split(/[\s,;]+/).filter(Boolean).map(Number);
    if (!v.length) return { ok: true, valori: null };
    var ok = v.length === 5 && v.every(function (n, i) { return Number.isInteger(n) && n >= 60 && n <= 230 && (!i || n > v[i - 1]); });
    return { ok: ok, valori: ok ? v : null };
  }

  var Corpo = { giorno: giorno, ordina: ordina, con: con, ultimo: ultimo, variazione: variazione,
                media2Settimane: media2Settimane, obiettivoVita: obiettivoVita, toccaVita: toccaVita, eta: eta, bmi: bmi, confini: confini };
  if (typeof module !== 'undefined' && module.exports) module.exports = Corpo;
  radice.Corpo = Corpo;
})(typeof window !== 'undefined' ? window : globalThis);

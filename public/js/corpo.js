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
   * Quanto e' cambiato il peso, e rispetto a QUANDO. Il confronto e' con la
   * misura di almeno una settimana prima: da un giorno all'altro cambia
   * l'acqua. Il giorno si dice sempre: "variazione in 7 giorni" era
   * scritto anche quando le due misure erano lontane mesi.
   */
  function variazione(righe) {
    var v = con(righe, 'weight');
    if (v.length < 2) return null;
    var ora = v[v.length - 1], limite = new Date(giorno(ora) + 'T12:00:00Z').getTime() - 7 * 86400000;
    var prima = v.slice(0, -1).filter(function (r) { return new Date(giorno(r) + 'T12:00:00Z').getTime() <= limite; }).pop() || v[0];
    return { kg: Math.round((Number(ora.weight) - Number(prima.weight)) * 10) / 10, da: giorno(prima) };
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

  var Corpo = { giorno: giorno, ordina: ordina, con: con, ultimo: ultimo, variazione: variazione, eta: eta, bmi: bmi, confini: confini };
  if (typeof module !== 'undefined' && module.exports) module.exports = Corpo;
  radice.Corpo = Corpo;
})(typeof window !== 'undefined' ? window : globalThis);

/**
 * garmin-file.js — il file originale di un'attivita'
 *
 * PERCHE' ESISTE
 * Mappa e battito arrivavano in JSON da /activity-service/.../details. Dal
 * 14 dicembre 2026 non arrivano piu', senza che il nostro codice fosse
 * cambiato: quell'indirizzo non e' fra quelli documentati, e puo' sparire
 * ancora. Il file dell'attivita' invece e' una funzione dichiarata
 * dell'API: uno ZIP con dentro il .fit registrato dall'orologio, che
 * contiene posizione e battito secondo per secondo.
 *
 * COSA LEGGE. Dal .fit solo i messaggi "record" (20) e, di questi, ora,
 * posizione e battito. Il resto si salta leggendone la lunghezza, che il
 * formato dichiara sempre: percio' un campo nuovo o sconosciuto non rompe
 * niente. Verificato contro l'encoder ufficiale @garmin/fitsdk.
 *
 * RESTITUISCE LA STESSA FORMA DEL JSON di /details, cosi' i controlli
 * sulle coordinate, sui tempi e sul campionamento restano quelli di
 * garminTracciaGps e garminSerieCardiaca: una strada sola, non due.
 *
 * Un file rotto non lancia fuori di qui numeri sbagliati: o si legge, o
 * si solleva un errore che dice cosa non va.
 */
'use strict';
const zlib = require('zlib');

const MAX_BYTE = 20 * 1024 * 1024;      // un'uscita di dodici ore sta sotto i 5 MB
const EPOCA_FIT = 631065600;            // 31 dicembre 1989, in secondi Unix
const GRADI = 180 / Math.pow(2, 31);    // le coordinate sono "semicerchi" a 32 bit

/** Il primo .fit dentro lo ZIP. Se il file e' gia' un .fit lo restituisce. */
function estraiFit(buf) {
  if (buf.length >= 12 && buf.toString('latin1', 8, 12) === '.FIT') return buf;
  if (buf.length < 22 || buf.readUInt16LE(0) !== 0x4b50) throw new Error('il file non e uno ZIP ne un FIT');

  // L'indice si cerca dalla coda: in fondo c'e' un commento di lunghezza
  // variabile. Le dimensioni si prendono da QUI e non dall'intestazione
  // della voce, dove possono essere a zero.
  let fine = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { fine = i; break; }
  }
  if (fine < 0) throw new Error('ZIP senza indice');

  let p = buf.readUInt32LE(fine + 16);
  for (let k = buf.readUInt16LE(fine + 10); k > 0; k--) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) break;
    const metodo = buf.readUInt16LE(p + 10), lungo = buf.readUInt32LE(p + 20);
    const lNome = buf.readUInt16LE(p + 28), inizio = buf.readUInt32LE(p + 42);
    if (/\.fit$/i.test(buf.toString('utf8', p + 46, p + 46 + lNome))) {
      const da = inizio + 30 + buf.readUInt16LE(inizio + 26) + buf.readUInt16LE(inizio + 28);
      if (da + lungo > buf.length) throw new Error('ZIP troncato');
      const dati = buf.subarray(da, da + lungo);
      if (metodo === 0) return dati;
      if (metodo !== 8) throw new Error('compressione ZIP non prevista: ' + metodo);
      return zlib.inflateRawSync(dati, { maxOutputLength: MAX_BYTE });
    }
    p += 46 + lNome + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  throw new Error('nello ZIP non c e un file .fit');
}

/** I campioni [{ t, bpm, lat, lon }]: t in secondi Unix, null dove manca. */
function leggiFit(buf) {
  const campioni = [];
  let base = 0;
  // Un file puo' contenerne piu' d'uno in fila.
  while (base + 12 <= buf.length) {
    const testa = buf[base];
    if (buf.toString('latin1', base + 8, base + 12) !== '.FIT' || testa < 12) {
      if (base === 0) throw new Error('intestazione FIT non valida');
      break;
    }
    const fine = base + testa + buf.readUInt32LE(base + 4);
    if (fine > buf.length) throw new Error('FIT troncato');
    leggiMessaggi(buf, base + testa, fine, campioni);
    base = fine + 2;                    // i due byte di controllo
  }
  return campioni;
}

function leggiMessaggi(buf, p, fine, campioni) {
  const forme = {};                     // tipo locale -> come e' fatto il messaggio
  let ora = null;                       // ultimo orario completo, per quelli compressi

  while (p < fine) {
    const h = buf[p++];

    if (!(h & 0x80) && (h & 0x40)) {    // definizione
      const grande = buf[p + 1] === 1;  // ordine dei byte
      const quale = grande ? buf.readUInt16BE(p + 2) : buf.readUInt16LE(p + 2);
      const n = buf[p + 4], campi = [];
      p += 5;
      let lungo = 0;
      for (let i = 0; i < n; i++, p += 3) {
        campi.push({ num: buf[p], da: lungo, byte: buf[p + 1] });
        lungo += buf[p + 1];
      }
      if (h & 0x20) {                   // campi delle app Connect IQ: solo da saltare
        for (let i = buf[p++]; i > 0; i--, p += 3) lungo += buf[p + 1];
      }
      forme[h & 0x0f] = { quale, grande, campi, lungo };
      continue;
    }

    const compresso = !!(h & 0x80);
    const f = forme[compresso ? (h >> 5) & 0x03 : h & 0x0f];
    if (!f) throw new Error('FIT illeggibile: messaggio senza definizione');
    if (p + f.lungo > fine) throw new Error('FIT troncato');

    const leggi = (num, byte, segno) => {
      const c = f.campi.find(x => x.num === num);
      if (!c || c.byte !== byte) return null;
      const q = p + c.da;
      if (byte === 1) return buf[q] === 0xff ? null : buf[q];
      const v = segno ? (f.grande ? buf.readInt32BE(q) : buf.readInt32LE(q))
                      : (f.grande ? buf.readUInt32BE(q) : buf.readUInt32LE(q));
      return v === (segno ? 0x7fffffff : 0xffffffff) ? null : v;
    };

    const piena = leggi(253, 4, false);
    if (piena !== null) ora = piena;
    else if (compresso && ora !== null) {
      // Cinque bit di scarto sull'ultimo orario; se tornano indietro e'
      // passato un giro da 32 secondi.
      ora += ((h & 0x1f) - (ora & 0x1f) + 32) & 0x1f;
    }

    if (f.quale === 20) {
      const la = leggi(0, 4, true), lo = leggi(1, 4, true);
      campioni.push({ t: ora === null ? null : ora + EPOCA_FIT, bpm: leggi(3, 1),
                      lat: la === null || lo === null ? null : la * GRADI,
                      lon: la === null || lo === null ? null : lo * GRADI });
    }
    p += f.lungo;
  }
}

/** Il file scaricato, nella forma del JSON di /details. */
function dettaglioDaFile(buf) {
  const c = leggiFit(estraiFit(buf));
  return {
    // Nel .fit l'ora e' in secondi per definizione: un tracciato piu' lungo
    // dell'attivita' vuol dire pause, non un'unita' sbagliata.
    tempoCerto: true,
    geoPolylineDTO: { polyline: c.filter(x => x.lat !== null).map(x => ({ lat: x.lat, lon: x.lon })) },
    metricDescriptors: [{ metricsIndex: 0, key: 'directTimestamp' }, { metricsIndex: 1, key: 'directHeartRate' }],
    activityDetailMetrics: c.map(x => ({ metrics: [x.t === null ? null : x.t * 1000, x.bpm] }))
  };
}

module.exports = { estraiFit, leggiFit, dettaglioDaFile };

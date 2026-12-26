#!/usr/bin/env node
/**
 * test-vs2-base.js — la base grafica della 2.0
 *
 * 1. LA FIRMA. Ogni pagina deve portare nome e cognome dell'autore,
 *    scritti nella pagina: senza questo controllo si perderebbero una
 *    pagina per volta. E nessuna pagina deve chiamare file cancellati.
 * 2. LA SAGOMA, sui testi veri delle schede di novembre e dicembre 2026.
 * 3. I COLORI: contrasto ricalcolato, nessun esadecimale fuori dalle
 *    variabili, nessuna regola che esca da .vs2.
 *
 * Uso:  node scripts/test-vs2-base.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const p = (...a) => path.join(__dirname, '..', 'public', ...a);
const S = require(p('js', 'sagoma.js'));

let pass = 0, fail = 0;
function check(nome, avuto, atteso) {
  const a = JSON.stringify(avuto), e = JSON.stringify(atteso);
  if (a === e) { pass++; console.log('  ok   ' + nome); }
  else { fail++; console.error('  FAIL ' + nome + '\n       atteso ' + e + '\n       avuto  ' + a); }
}

console.log('\n— nome e cognome su ogni pagina —');
const pagine = ['index.html', 'offline.html']
  .concat(fs.readdirSync(p('html')).filter(f => f.endsWith('.html')).map(f => 'html/' + f));
pagine.forEach(f => {
  const h = fs.readFileSync(p(f), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  check(f, /Realizzato da <strong>Di Dio Pietro<\/strong>/.test(h), true);
});

console.log('\n— nessun file che non c e —');
// cache.addAll e' tutto o niente: un solo nome sbagliato e il service
// worker non si installa piu', per nessuno e senza un errore a schermo.
const SW = fs.readFileSync(p('sw.js'), 'utf8'), lista = SW.slice(SW.indexOf('const PRECACHE = ['), SW.indexOf('];', SW.indexOf('const PRECACHE = [')));
const tenuti = [...lista.matchAll(/^\s*'([^']+)'/gm)].map(x => x[1]).filter(f => f !== '/');
check('tutto quello che il service worker tiene da parte esiste', [tenuti.length > 30, tenuti.filter(f => !fs.existsSync(p(f)))], [true, []]);
pagine.concat('manifest.json').forEach(f => {
  const h = fs.readFileSync(p(f), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  const usati = [...h.matchAll(/"(\/(?:css|js|fonts|images)\/[^"?]+)"/g)].map(x => x[1]);
  const mancano = usati.filter(u => !fs.existsSync(p(u)));
  if (mancano.length) check(f + ' chiama file che esistono', mancano, []);
});
const serviti = pagine.concat('manifest.json', 'sw.js').map(f => fs.readFileSync(p(f), 'utf8')).join('\n');
check('e nessun foglio o script e rimasto orfano', ['css', 'js'].flatMap(d => fs.readdirSync(p(d)).map(f => '/' + d + '/' + f)).filter(f => !serviti.includes(f)), []);

console.log('\n— la sagoma dai testi veri —');
const corsa = (d, name, warmup, main_phase, cooldown) =>
  S.daScheda({ activity_type: 'running', total_duration: d, name, warmup, main_phase, cooldown });
// "fase:minuti@zona", con le ripetizioni uguali contate.
const riassunto = r => {
  const v = r.blocchi.map(x => x.fase[0] + ':' + x.min + '@' + x.zona), out = [];
  v.forEach(x => { const u = out[out.length - 1]; if (u && u[0] === x) u[1]++; else out.push([x, 1]); });
  return out.map(x => x[0] + (x[1] > 1 ? '*' + x[1] : '')).join(' ');
};
const conta = (r, fase) => r.blocchi.filter(x => x.fase === fase).length;
const minuti = r => Math.round(r.blocchi.reduce((s, x) => s + x.min, 0));

const soglia = corsa(48, "Corsa qualità: soglia 3 x 6' (5:30-5:35/km, su strada)",
  "15' di corsa facile in Z2 (FC sotto 145) + 3 allunghi da 20\" + 2' di corsetta.",
  "3 x 6' a soglia, passo 5:30-5:35/km (la PRIMA a 5:35 o più lenta). Recupero 2' di corsetta lenta " +
  "(niente camminata salvo FC sopra 130 dopo 1'30\"). TETTO FC: 166. Se la FC supera 166 prima del 4° minuto " +
  "di una ripetuta, rallenta di 10\"/km. Se la seconda ripetuta finisce sopra 168, la terza diventa 4'.",
  "10' di corsa facile Z1 + 5' di stretching polpacci e flessori dell'anca.");
check('soglia 3 x 6′: ogni blocco al suo posto', riassunto(soglia),
  'r:15@2 a:0.33@4 r:1@1 a:0.33@4 r:1@1 a:0.33@4 r:1@1 r:2@1 r:6@4 r:2@1 r:6@4 r:2@1 r:6@4 d:10@1');
check('e lo stretching non e corsa', soglia.blocchi[soglia.blocchi.length - 1].min, 10);

const billat = corsa(35, 'Corsa qualità: 30/30 di Billat 2 x 8 (5:00-5:10/km, su strada)',
  "Su strada, sul tratto da 500 m, verso le 15:30. 15' facili in Z1-Z2 (FC <145) + 3 allunghi da 20\" con 1' di recupero al trotto.",
  "2 serie da 8 x (30\" veloce + 30\" di corsetta lentissima, NON camminata). 4' di corsetta tra le serie.\n" +
  "Veloce: 5:00-5:10/km, cioè circa 100 m in 30\".", "10' di corsa facile in Z1 + camminata e stretching.");
check('30/30: sedici ripetute', conta(billat, 'ripetuta'), 16);
check('da mezzo minuto, in zona 5', billat.blocchi.find(x => x.fase === 'ripetuta'), { min: 0.5, zona: 5, fase: 'ripetuta', rip: 1 });
check('con quattro minuti fra le serie', billat.blocchi.filter(x => x.min === 4).length, 1);

const metri = corsa(35, 'Corsa qualità: 3 x 800 m VO2max (5:05-5:10/km, su strada)', "15' facili in Z1-Z2",
  "3 x 800 m, recupero 2'30\" di corsetta molto lenta.\n1ª: 5:10/km (4:08). Deve sembrarti troppo facile.", "8' di corsa facile in Z1");
check('3 x 800: i metri diventano minuti col passo scritto',
  metri.blocchi.filter(x => x.fase === 'ripetuta').map(x => x.min), [4.13, 4.13, 4.13]);
check('e il recupero e di due e mezzo', metri.blocchi.find(x => x.fase === 'recupero').min, 2.5);

const lungo = corsa(70, 'Corsa lunga Z1-Z2 su strada (65\')', "10' in Z1 (FC <133), partenza volutamente lenta.",
  "55' in Z1-Z2 (65' totali), su strada.\nFino al 30' resta sotto 138, poi FC 133-145 con tetto 145. " +
  "Se la FC resta oltre 145 per più di 1', cammina 30\" e riparti più piano.", "5' di camminata + mobilità di polpacci e anche.");
check('nel lungo «fino al 30′» non e un blocco', riassunto(lungo), 'r:10@1 c:55@2 d:5@1');

const allunghi = corsa(38, 'Corsa facile Z2 con allunghi', "5' camminata veloce + 5' corsa lentissima Z1 (FC <133).",
  "20' in Z2 (FC 133-145, tetto 145), cadenza 162-165. REGOLA DERIVA: FC >145 per più di 1' = 30\" di camminata. " +
  "Poi 6 allunghi da 20\" rilassati (~4:45-5:00/km, non sprint) con 60\" di camminata.", "3' camminata + stretching (5').");
check('sei allunghi dopo i venti minuti', [conta(allunghi, 'allungo'), minuti(allunghi)], [6, 41]);

const tapis = corsa(35, "Corsa facile Z1 su tapis roulant (30') + polpacci", "5' di camminata sul tapis a 5,5 km/h, pendenza 1%.",
  "25' di corsa in Z1 (FC sotto 133), pendenza 1%, ventilatore. Poi circuito 2 giri:\n- Calf raise 2 x 12 (3\" in discesa).\n- 3 x 8' di qualcosa",
  "5' di stretching polpacci.");
check('il circuito a terra non entra nella corsa', riassunto(tapis), 'r:5@1 c:25@1');

const novembre = corsa(52, "3 x 8' a ritmo Sinis (5:20/km, Z4)",
  "12': 5' camminata/corsa lenta Z1 + 7' Z2; poi 4 allunghi da 20\" rilassati con 60-90\" di camminata.",
  "3 x 8' con recupero 2'30\" di trotto lentissimo o camminata svelta.", "6-8' corsa molto lenta Z1 + stretching (5').");
check('il totale «12′:» non si conta due volte', novembre.blocchi.slice(0, 2).map(x => x.min), [5, 7]);
check('«6-8′» vale sette', novembre.blocchi[novembre.blocchi.length - 1].min, 7);

console.log('\n— quando il testo non basta —');
const gara = corsa(80, 'GARA: Sinis Run 10 km', '', 'STRATEGIA DI PASSO:\nkm 1-2: 5:32-5:35/km.', '');
check('la gara e un blocco solo, dichiarato incerto', [riassunto(gara), gara.certa], ['c:80@4', false]);
check('una scheda vuota non rompe niente', S.daScheda(null).blocchi, []);
check('il riposo e senza blocchi', S.daScheda({ status: 'riposo', total_duration: 0 }).blocchi, []);
check('un numero assurdo non riempie lo schermo', S.daScheda({ activity_type: 'running', total_duration: 30, main_phase: "900 x 9' forte" }).blocchi.length, 1);
check('la forza ha un suo colore', S.daScheda({ activity_type: 'gym', total_duration: 45 }).blocchi.every(x => x.zona === 'forza'), true);

console.log('\n— piccola, a parole, dal battito —');
check('in sei colonne le ripetute si vedono ancora', S.compatta(soglia.blocchi, 6).some(x => x.zona === 4), true);
check('descritta per chi non la vede', S.descrivi(soglia.blocchi), '53 minuti, 3 ripetute da 6 minuti, 3 allunghi');
check('le mezze ripetute in secondi', /16 ripetute da 30 secondi/.test(S.descrivi(billat.blocchi)), true);
const tr = S.daTracciato([[0, 120], [10, 160], [90, 170], [100, 170]], x => (x > 150 ? 4 : 1), 10);
check('dove manca il battito resta un buco', tr.map(x => x.bpm), [120, 160, null, null, null, null, null, null, null, 170]);
check('un tracciato vuoto non rompe niente', S.daTracciato([], () => 1, 10), []);
check('l etichetta non puo iniettare markup', /<img/.test(S.html([], { etichetta: '"><img src=x>' })), false);

console.log('\n— i colori —');
const css = fs.readFileSync(p('css', 'vs2.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const blocco = sel => css.slice(css.indexOf(sel + ' {'), css.indexOf('}', css.indexOf(sel + ' {')) + 1);
const vars = t => Object.fromEntries([...t.matchAll(/--([\w-]+):\s*(#[0-9A-F]{6})/gi)].map(m => [m[1], m[2]]));
const giorno = vars(blocco('.vs2')), notte = Object.assign({}, giorno, vars(blocco('.vs2 .vs-notte')));
const lum = h => [1, 3, 5].map(i => parseInt(h.substr(i, 2), 16) / 255)
  .map(c => (c <= .03928 ? c / 12.92 : Math.pow((c + .055) / 1.055, 2.4)))
  .reduce((s, c, i) => s + c * [.2126, .7152, .0722][i], 0);
const contrasto = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
[['testo su fondo', giorno.testo, giorno.fondo], ['testo secondario', giorno['testo-2'], giorno.fondo],
 ['note', giorno['testo-3'], giorno.fondo], ['rosso su chiaro', giorno['rosso-testo'], giorno.fondo],
 ['bianco sul pulsante', giorno['su-colore'], giorno.rosso], ['testo sul navy', notte.testo, giorno.navy],
 ['note sul navy', notte['testo-3'], giorno.navy], ['rosso sul navy', notte['rosso-testo'], giorno.navy]
].forEach(([n, a, b]) => {
  const c = contrasto(a, b);
  check(n + ' (' + c.toFixed(1) + ':1)', c >= 4.5, true);
});
const resto = css.replace(blocco('.vs2'), '').replace(blocco('.vs2 .vs-notte'), '');
check('nessun esadecimale fuori dalle variabili', resto.match(/#[0-9a-f]{3,8}\b/gi), null);
const selettori = [...css.replace(/@font-face\s*{[^}]*}/g, '').replace(/@media[^{]*{/g, '').matchAll(/([^{}]+){/g)]
  .flatMap(m => m[1].split(',')).map(x => x.trim()).filter(Boolean);
check('nessuna regola esce da .vs2', selettori.filter(x => !x.startsWith('.vs2')), []);
['vs2-finestre.css', 'oggi.css', 'archivio.css', 'hr-zones.css', 'statistiche.css', 'ai-trainer.css', 'alex.css', 'recap.css', 'profile.css', 'scheda.css', 'pianifica.css', 'accesso.css'].forEach(f => {
  const t = fs.readFileSync(p('css', f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/@keyframes[^{]*\{(?:[^{}]*\{[^}]*\})*\s*\}/g, '');
  check(f + ': nessun esadecimale', t.match(/#[0-9a-f]{3,8}\b(?=[^{}]*[;}])/gi), null);
  let s = t.replace(/@media[^{]*{/g, '');
  while (/\([^()]*\)/.test(s)) s = s.replace(/\([^()]*\)/g, m => m.replace(/[(),]/g, ' '));   // le virgole dentro :is()
  check(f + ': nessuna regola esce da .vs2',
    [...s.matchAll(/([^{}]+){/g)].flatMap(m => m[1].split(',')).map(x => x.trim()).filter(Boolean)
      .filter(x => !/^(\.vs2|:where\s+\.vs2)/.test(x)), []);
  const usate = [...new Set([...t.matchAll(/var\(--([\w-]+)\)/g)   /* con un ripiego dopo la virgola va bene */].map(m => m[1]))];
  check(f + ': ogni variabile esiste', usate.filter(v => !new RegExp('--' + v + ':').test(css + t)), []);
});
check('i font sono nel progetto', ['archivo.woff2', 'archivo-italic.woff2', 'OFL.txt'].every(f => fs.existsSync(p('fonts', f))), true);

console.log('\n' + (fail === 0 ? `  Tutti i ${pass} controlli della base 2.0 superati.` : `  ${fail} FALLITI su ${pass + fail}.`));
process.exit(fail === 0 ? 0 : 1);

// Test dei calcoli. Da terminale: node tests.js — da browser: apri tests.html
(function (radice) {
  'use strict';
  const nodo = typeof module === 'object' && module.exports;
  const C = nodo ? require('./calc.js') : radice.Calc;
  const esiti = [];
  const uguale = (a, b) => Object.is(a, b) || (typeof b === 'number' && Math.abs(a - b) < 1e-9);
  function test(nome, avuto, atteso) {
    esiti.push({ nome, avuto, atteso, ok: uguale(avuto, atteso) });
  }
  const uno = (misure, id, volume, P) => C.calcola(misure, volume || 32, P).find(r => r.id === id);

  // Casi richiesti
  test('V32 alcalinità 40: bicarbonato kg', uno({ alcalinita: 40 }, 'alcalinita').totale, 2.304);
  let r = uno({ ph: 7.9, alcalinita: 40 }, 'ph');
  test('V32 pH 7,9 con alcalinità 40: kg', r.totale, 0.256);
  test('… prodotto pH meno', r.prodotto, 'phMeno');
  test('V32 sale 2,2 g/l: kg', uno({ sale: C.salePpm(C.numero('2,2')) }, 'sale').totale, 25.6);
  test('V32 cianurico 0: kg', uno({ cianurico: 0 }, 'cianurico').totale, 0.96);
  test('V32 durezza 50: kg', uno({ durezza: 50 }, 'durezza').totale, 4.8);
  r = uno({ sale: 4000 }, 'sale', 31.8);
  test('V31,8 sale 4000: m³ da cambiare', r.totale, 7.95);
  test('V31,8 sale 4000: primo cambio m³', r.prima, 6.36);
  r = uno({ ph: 7.5 }, 'ph', 31.8);
  test('V31,8 pH 7,5: OK', r.stato, 'ok');
  test('V31,8 pH 7,5: nessuna dose', r.tipo, 'nessuna');

  // Prime dosi
  test('Prima dose alcalinità 50%', uno({ alcalinita: 40 }, 'alcalinita').prima, 1.152);
  test('Prima dose sale 75%', uno({ sale: 2200 }, 'sale').prima, 19.2);
  test('Prima dose cianurico 75%', uno({ cianurico: 0 }, 'cianurico').prima, 0.72);

  // pH
  r = uno({ ph: 7.2 }, 'ph');
  test('pH 7,2 senza alcalinità: usa 80', r.totale, 0.288);
  test('… prodotto pH più', r.prodotto, 'phPiu');
  test('pH basso, alcalinità 120: x1,5', uno({ ph: 7.2, alcalinita: 120 }, 'ph').totale, 0.432);
  test('pH 7,3 con alcalinità alta: nessun pH più', uno({ ph: 7.3, alcalinita: 150 }, 'ph').tipo, 'nessuna');
  test('pH 7,0 con alcalinità alta: pH più', uno({ ph: 7, alcalinita: 150 }, 'ph').prodotto, 'phPiu');
  test('Alcalinità 0: nessuna dose di pH', uno({ ph: 7.9, alcalinita: 0 }, 'ph').tipo, 'nessuna');

  // Valori ai limiti = OK
  for (const id of Object.keys(C.PARAMETRI)) for (const lim of ['min', 'max'])
    test(`${id} al limite ${lim}: OK`, uno({ [id]: C.PARAMETRI[id][lim] }, id).stato, 'ok');

  // Valori alti
  r = uno({ durezza: 400 }, 'durezza', 31.8);
  test('Durezza alta: 25% del volume', r.totale, 7.95);
  test('Durezza alta: primo cambio 20%', r.prima, 6.36);
  test('Cianurico 60: metà volume', uno({ cianurico: 60 }, 'cianurico').totale, 16);
  r = uno({ sale: 3600 }, 'sale');
  test('Cambio sotto il 20%: tutto in una volta', r.prima, r.totale);
  test('Alcalinità alta: solo consiglio', uno({ alcalinita: 130 }, 'alcalinita').tipo, 'consiglio');

  // Cloro
  const cl = (cloro, cloroTotale) => uno({ cloro, cloroTotale }, 'cloro');
  test('Cloro 0,5: basso', cl(0.5).stato, 'basso');
  test('Cloro 4: alto', cl(4).stato, 'alto');
  test('Cloro 5: bagno non vietato', cl(5).noBagno, false);
  test('Cloro 5,1: niente bagno', cl(5.1).noBagno, true);
  test('Combinato 0,5 esatto: niente BOOST', cl(1.2, 1.7).boost, undefined);
  test('Combinato 0,6: BOOST', cl(1.2, 1.8).boost, true);
  test('Totale < libero: ripeti il test', cl(2, 1.5).ripeti, true);
  test('Solo cloro totale: non valutabile', cl(null, 2).stato, 'nd');

  // Lettura dei numeri, ordine, parametri
  test('Virgola', C.numero('7,4'), 7.4);
  test('Punto', C.numero('7.4'), 7.4);
  test('Migliaia e virgola', C.numero('1.234,5'), 1234.5);
  test('Vuoto = non misurato', C.numero(' '), null);
  test('Testo non valido', C.numero('7,4a'), NaN);
  test('Negativo non valido', C.numero('-1'), NaN);
  test('Sale 20 = g/l', C.salePpm(20), 20000);
  test('Sale 21 = ppm', C.salePpm(21), 21);
  test('Ordine dei risultati',
    C.calcola({ cloro: 2, durezza: 1, cianurico: 1, sale: 1, ph: 7, alcalinita: 1 }, 32).map(x => x.id).join(),
    'alcalinita,ph,sale,cianurico,durezza,cloro');
  test('Campi vuoti: nessun risultato', C.calcola({}, 32).length, 0);
  const P = JSON.parse(JSON.stringify(C.PARAMETRI)); P.alcalinita.obiettivo = 100;
  test('Parametri modificati', uno({ alcalinita: 40 }, 'alcalinita', 32, P).totale, 3.456);

  if (nodo) {
    for (const e of esiti) console.log((e.ok ? 'ok   ' : 'ERR  ') + e.nome + (e.ok ? '' : ` — atteso ${e.atteso}, avuto ${e.avuto}`));
    const ko = esiti.filter(e => !e.ok).length;
    console.log(`\n${esiti.length - ko}/${esiti.length} superati`);
    process.exitCode = ko ? 1 : 0;
  } else radice.ESITI = esiti;
})(this);

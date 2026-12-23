// Calcoli della piscina: nessun accesso alla pagina, usabile da browser e da Node.
(function (radice, crea) {
  if (typeof module === 'object' && module.exports) module.exports = crea();
  else radice.Calc = crea();
})(this, function () {
  'use strict';

  // dose, su, giu = g/m³ per unità; prima = % della dose totale.
  const PARAMETRI = {
    alcalinita: { min: 60, obiettivo: 80, max: 120, dose: 1.8, prima: 50 },
    ph: { min: 7.4, obiettivo: 7.5, max: 7.6, su: 30, giu: 40, prima: 50 },
    sale: { min: 2800, obiettivo: 3000, max: 3500, dose: 1, prima: 75 },
    cianurico: { min: 20, obiettivo: 30, max: 50, dose: 1, prima: 75 },
    durezza: { min: 100, obiettivo: 150, max: 350, dose: 1.5, prima: 50 },
    cloro: { min: 1, obiettivo: 2, max: 3 }
  };
  const VOLUME = 31.8;
  const NOMI = {
    alcalinita: 'Alcalinità', ph: 'pH', sale: 'Sale', cianurico: 'Acido cianurico',
    durezza: 'Durezza', cloro: 'Cloro libero', cloroTotale: 'Cloro totale'
  };
  // Valori oltre i quali si tratta quasi certamente di un errore di battitura.
  const LIMITI = {
    alcalinita: 1000, ph: 14, sale: 50000, cianurico: 1000, durezza: 5000, cloro: 50, cloroTotale: 50
  };
  const PRODOTTI = {
    bicarbonato: 'Bicarbonato', phPiu: 'pH più', phMeno: 'pH meno', sale: 'Sale',
    stabilizzante: 'Stabilizzante', calcio: 'Cloruro di calcio'
  };
  const PER_ALZARE = {
    alcalinita: 'bicarbonato', ph: 'phPiu', sale: 'sale', cianurico: 'stabilizzante', durezza: 'calcio'
  };
  const ALCALINITA_RIF = 80;   // riferimento fisso della correzione pH
  const PH_MIN_ALC_ALTA = 7.2; // con alcalinità alta il pH va tenuto a 7,2-7,4
  const CAMBIO_MAX = 0.20;
  const CAMBIO_DUREZZA = 0.25;
  const CLORO_NO_BAGNO = 5;
  const COMBINATO_MAX = 0.5;

  // Toglie i residui binari (es. 1.7 - 1.2 = 0.5000000000000001).
  const pulisci = n => Math.round(n * 1e6) / 1e6;

  // Testo -> numero. Vuoto = null, non valido = NaN. Virgola o punto decimale;
  // se ci sono entrambi, l'ultimo è il decimale (1.234,5).
  function numero(testo) {
    let s = String(testo == null ? '' : testo).replace(/\s/g, '');
    if (!s) return null;
    const v = s.lastIndexOf(','), p = s.lastIndexOf('.');
    if (v >= 0 && p >= 0) s = v > p ? s.replace(/\./g, '') : s.replace(/,/g, '');
    s = s.replace(',', '.');
    return /^(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
  }

  const salePpm = v => v == null ? null : pulisci(v <= 20 ? v * 1000 : v);

  // misure: numeri (sale già in ppm) o null se non misurate.
  function calcola(misure, volume, parametri) {
    const P = parametri || PARAMETRI;
    const m = misure, out = [];
    const c = k => m[k] != null;
    const alcAlta = c('alcalinita') && m.alcalinita > P.alcalinita.max;

    for (const id of ['alcalinita', 'ph', 'sale', 'cianurico', 'durezza']) {
      if (!c(id)) continue;
      const v = m[id], p = P[id];
      const stato = v < p.min ? 'basso' : v > p.max ? 'alto' : 'ok';
      const r = { id, valore: v, stato, tipo: 'nessuna', testi: [] };
      out.push(r);

      const dose = (prodotto, kg) => {
        r.tipo = 'dose'; r.prodotto = prodotto; r.unita = 'kg';
        r.totale = pulisci(kg); r.prima = pulisci(kg * p.prima / 100);
      };
      const acqua = m3 => {
        r.tipo = 'acqua'; r.unita = 'm³';
        r.totale = pulisci(m3); r.prima = pulisci(Math.min(m3, volume * CAMBIO_MAX));
      };

      if (stato === 'ok') continue;
      if (id === 'ph') {
        if (stato === 'basso' && alcAlta && v >= PH_MIN_ALC_ALTA) {
          r.stato = 'ok';
          r.testi.push('Nessuna dose: con l’alcalinità alta il pH va tenuto a 7,2-7,4.');
          continue;
        }
        const alc = c('alcalinita') ? m.alcalinita : ALCALINITA_RIF;
        const kg = (stato === 'basso' ? (p.obiettivo - v) * p.su : (v - p.obiettivo) * p.giu)
          * volume / 1000 * alc / ALCALINITA_RIF;
        if (kg > 0) dose(stato === 'basso' ? 'phPiu' : 'phMeno', kg);
        else r.testi.push('Con alcalinità 0 la dose non è calcolabile: correggi prima l’alcalinità, poi rimisura.');
        if (!c('alcalinita')) r.testi.push('Alcalinità non misurata: dose calcolata con 80 ppm.');
      } else if (stato === 'basso') {
        dose(PER_ALZARE[id], (p.obiettivo - v) * p.dose * volume / 1000);
      } else if (id === 'alcalinita') {
        r.tipo = 'consiglio';
        r.testi.push('Nessuna dose: tieni il pH a 7,2-7,4 con pH meno.');
      } else {
        acqua(id === 'durezza' ? volume * CAMBIO_DUREZZA : volume * (1 - p.obiettivo / v));
      }
    }

    if (c('cloro') || c('cloroTotale')) {
      const p = P.cloro, v = c('cloro') ? m.cloro : null;
      const r = { id: 'cloro', valore: v, stato: 'ok', tipo: 'nessuna', testi: [] };
      out.push(r);
      if (v == null) {
        r.stato = 'nd';
        r.testi.push('Misura anche il cloro libero: il totale da solo non basta.');
      } else {
        const comb = c('cloroTotale') ? pulisci(m.cloroTotale - v) : 0;
        const boost = comb > COMBINATO_MAX;
        r.noBagno = v > CLORO_NO_BAGNO;
        if (r.noBagno) r.testi.push('Niente bagno finché il cloro libero è oltre 5.');
        if (comb < 0) {
          r.ripeti = true;
          r.testi.push('Il cloro totale non può essere minore del libero: ripeti il test.');
        }
        if (v < p.min) {
          r.stato = 'basso';
          r.testi.push('Aumenta le ore di funzionamento o usa BOOST.');
        } else if (v > p.max) {
          r.stato = 'alto';
          r.testi.push('Riduci le ore di funzionamento.');
        }
        if (boost) {
          r.boost = true;
          r.testi.push((r.stato === 'alto' ? 'Quando il cloro libero è rientrato, usa BOOST: ' : 'Usa BOOST: ')
            + 'il cloro combinato (totale meno libero) è oltre 0,5.');
        }
        if (r.testi.length) r.tipo = 'consiglio';
      }
    }
    return out;
  }

  return { PARAMETRI, VOLUME, NOMI, LIMITI, PRODOTTI, numero, salePpm, calcola };
});

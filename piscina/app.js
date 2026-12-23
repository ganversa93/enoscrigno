'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n, dec = 3) => n.toLocaleString('it-IT', { maximumFractionDigits: dec, useGrouping: false });
const copia = o => JSON.parse(JSON.stringify(o));

const MISURE = ['alcalinita', 'ph', 'sale', 'cianurico', 'durezza', 'cloro', 'cloroTotale'];
const UNITA = { ph: '' };
const unita = k => UNITA[k] ?? 'ppm';
const conUnita = (k, v) => fmt(v, 2) + (unita(k) && ' ' + unita(k));
const PRODOTTI = { ...Calc.PRODOTTI, acqua: 'Acqua cambiata' };
const uProd = k => k === 'acqua' ? 'm³' : 'kg';

/* ── Archivio ─────────────────────────────────────────── */
const CHIAVE = 'piscina.';
function leggi(nome, predefinito, valido) {
  let testo = null;
  try {
    testo = localStorage.getItem(CHIAVE + nome);
    if (testo == null) return predefinito;
    const v = JSON.parse(testo);
    if (valido(v)) return v;
  } catch { /* gestito sotto */ }
  // Dati illeggibili: se ne tiene una copia invece di sovrascriverli.
  if (testo != null) try { localStorage.setItem(CHIAVE + nome + '.illeggibile', testo); } catch { /* spazio finito */ }
  return predefinito;
}
function scrivi(nome, valore) {
  try { localStorage.setItem(CHIAVE + nome, JSON.stringify(valore)); return true; }
  catch { avvisa('Salvataggio non riuscito: memoria del browser piena o bloccata.'); return false; }
}

const positivo = n => typeof n === 'number' && Number.isFinite(n) && n > 0;
const nonNeg = n => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const oggetto = o => !!o && typeof o === 'object' && !Array.isArray(o);

// Restituisce un messaggio di errore, oppure '' se i parametri vanno bene.
function erroreParametri(P) {
  if (!oggetto(P)) return 'Parametri non validi.';
  for (const [id, base] of Object.entries(Calc.PARAMETRI)) {
    const p = P[id], n = Calc.NOMI[id];
    if (!oggetto(p)) return `${n}: parametri mancanti.`;
    for (const k of Object.keys(base)) if (!nonNeg(p[k])) return `${n}: controlla i numeri inseriti.`;
    if (!(p.min <= p.obiettivo && p.obiettivo <= p.max)) return `${n}: l’obiettivo deve stare fra «OK da» e «OK fino a».`;
    if (!(p.obiettivo > 0)) return `${n}: l’obiettivo deve essere maggiore di zero.`;
    for (const k of ['dose', 'su', 'giu', 'prima']) if (k in base && !(p[k] > 0)) return `${n}: dosi e percentuali devono essere maggiori di zero.`;
    if ('prima' in base && p.prima > 100) return `${n}: la prima dose non può superare il 100%.`;
  }
  return '';
}

function dataValida(s) {
  return typeof s === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(s) && !isNaN(new Date(s));
}
// Ripulisce una voce importata: tiene solo i campi noti. null = da scartare.
function voceValida(v) {
  if (!oggetto(v) || !dataValida(v.data)) return null;
  const filtra = (o, chiavi, ok) => Object.fromEntries(chiavi.filter(k => oggetto(o) && ok(o[k], k)).map(k => [k, o[k]]));
  return {
    id: typeof v.id === 'string' && v.id ? v.id.slice(0, 100) : nuovoId(),
    data: v.data,
    volume: positivo(v.volume) ? v.volume : null,
    misure: filtra(v.misure, MISURE, (n, k) => nonNeg(n) && n <= Calc.LIMITI[k]),
    prodotti: filtra(v.prodotti, Object.keys(PRODOTTI), positivo),
    note: typeof v.note === 'string' ? v.note.slice(0, 2000) : ''
  };
}
const CATEGORIE = ['Apertura', 'Chiusura', 'Sale', 'Cloro', 'pH e alcalinità', 'Manutenzione', 'Altro'];
function proceduraValida(q) {
  if (!oggetto(q) || typeof q.titolo !== 'string' || !q.titolo.trim() || !Array.isArray(q.passi)) return null;
  const passi = q.passi.filter(x => typeof x === 'string' && x.trim()).map(x => x.trim());
  return passi.length ? {
    id: typeof q.id === 'string' && q.id ? q.id.slice(0, 100) : nuovoId(),
    categoria: CATEGORIE.includes(q.categoria) ? q.categoria : 'Altro',
    titolo: q.titolo.trim().slice(0, 120), passi
  } : null;
}
const nuovoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

let parametri = leggi('parametri', copia(Calc.PARAMETRI), v => !erroreParametri(v));
let storico = leggi('storico', [], Array.isArray).map(voceValida).filter(Boolean);
let procedure = leggi('procedure', copia(PROCEDURE_BASE), Array.isArray).map(proceduraValida).filter(Boolean);
let bozza = leggi('bozza', {}, oggetto);

function salvaStorico(nuovo) {
  nuovo.sort((a, b) => b.data.localeCompare(a.data));
  if (!scrivi('storico', nuovo)) return false;
  storico = nuovo;
  return true;
}

/* ── Avvisi e domande ─────────────────────────────────── */
let timerAvviso;
function avvisa(testo) {
  $('#avviso').textContent = testo;
  clearTimeout(timerAvviso);
  timerAvviso = setTimeout(() => { $('#avviso').textContent = ''; }, 5000);
}
// opzioni: [[valore, etichetta, classe]]; chiusura con Esc = null.
function chiedi(testo, opzioni) {
  const d = $('#dlg-chiedi');
  $('#chiedi-testo').textContent = testo;
  $('#chiedi-bottoni').innerHTML = opzioni.map(([v, e, c]) => `<button value="${v}" class="${c || ''}">${e}</button>`).join('')
    + '<button value="">Annulla</button>';
  d.returnValue = '';
  d.showModal();
  return new Promise(fine => {
    $('#chiedi-bottoni').onclick = e => { if (e.target.value != null && e.target.tagName === 'BUTTON') d.close(e.target.value); };
    d.addEventListener('close', () => fine(d.returnValue || null), { once: true });
  });
}

/* ── Campi numerici ───────────────────────────────────── */
function campo(prefisso, k, etichetta, nota = '') {
  const id = prefisso + k;
  return `<div class="campo"><label for="${id}">${etichetta}</label>
    <input id="${id}" type="text" inputmode="decimal" enterkeyhint="next" aria-describedby="${id}-err">
    ${nota ? `<small>${nota}</small>` : ''}<p class="errore" id="${id}-err"></p></div>`;
}
function campiMisure(prefisso) {
  return campo(prefisso, 'volume', 'Volume (m³)') + MISURE.map(k =>
    campo(prefisso, k, Calc.NOMI[k] + (unita(k) && k !== 'sale' ? ' (ppm)' : ''), k === 'sale' ? 'ppm, oppure g/l fino a 20' : '')).join('');
}
function segnala(input, testo) {
  input.setAttribute('aria-invalid', testo ? 'true' : 'false');
  $('#' + input.id + '-err').textContent = testo;
}
// Legge volume e misure; segnala gli errori e restituisce null se ce ne sono.
function leggiMisure(prefisso) {
  const misure = {};
  let primoErrore = null, volume = null;
  for (const k of ['volume', ...MISURE]) {
    const input = $('#' + prefisso + k);
    let n = Calc.numero(input.value), errore = '';
    if (Number.isNaN(n)) errore = 'Numero non valido';
    else if (k === 'volume') {
      if (!positivo(n)) errore = 'Inserisci il volume';
      volume = n;
    } else if (n != null) {
      if (k === 'sale') n = Calc.salePpm(n);
      if (n > Calc.LIMITI[k]) errore = 'Valore troppo alto';
      misure[k] = n;
    }
    segnala(input, errore);
    if (errore) primoErrore ||= input;
  }
  if (primoErrore) { primoErrore.focus(); return null; }
  return { volume, misure };
}
function scriviMisure(prefisso, volume, misure) {
  for (const k of ['volume', ...MISURE]) {
    const input = $('#' + prefisso + k);
    let v = k === 'volume' ? volume : misure[k];
    // Un sale salvato fino a 20 ppm va riproposto in g/l, o verrebbe riletto x1000.
    if (k === 'sale' && v != null && v <= 20) v /= 1000;
    input.value = v == null ? '' : fmt(v, 6);
    segnala(input, '');
  }
}

/* ── Calcola ──────────────────────────────────────────── */
let ultimo = null; // { volume, misure, risultati } dell'ultimo calcolo mostrato

function scala(k, v) {
  const p = parametri[k];
  const largo = (p.max - p.min) || p.max || 1;
  const da = Math.max(0, p.min - largo), a = p.max + largo;
  const pos = x => Math.min(100, Math.max(0, (x - da) / (a - da) * 100));
  return `<div class="scala" aria-hidden="true"><div class="fascia" style="left:${pos(p.min)}%;width:${pos(p.max) - pos(p.min)}%"></div>
    <div class="segno" style="left:${pos(v)}%"></div></div>`;
}
function quantita(n, u) {
  if (u === 'kg' && n < 1) return `${fmt(n * 1000, n < 0.01 ? 1 : 0)} g`;
  return `${fmt(n, u === 'kg' ? 3 : 2)} ${u}`;
}
function schedaRisultato(r, primo) {
  const p = parametri[r.id];
  const fem = r.id === 'alcalinita' || r.id === 'durezza';
  const parola = { ok: 'OK', basso: fem ? 'Bassa' : 'Basso', alto: fem ? 'Alta' : 'Alto', nd: 'Da misurare' }[r.stato];
  const ripeti = r.ripeti || (r.stato === 'ok' && r.boost);
  let corpo = '';
  if (r.tipo === 'dose' || r.tipo === 'acqua') {
    const cosa = r.tipo === 'dose' ? `Aggiungi ${Calc.PRODOTTI[r.prodotto].replace(/^[A-Z]/, c => c.toLowerCase())}` : 'Cambia una parte dell’acqua';
    const kg = n => r.unita === 'kg' && n < 1 ? `<small>${fmt(n)} kg</small>` : '';
    corpo = `<p><strong>${cosa}</strong></p><div class="dosi">
      <div><span>${r.tipo === 'dose' ? 'Prima dose' : 'Primo cambio'}</span><b>${quantita(r.prima, r.unita)}</b>${kg(r.prima)}</div>
      <div class="tot"><span>${r.tipo === 'dose' ? 'Dose totale' : 'Totale da cambiare'}</span><b>${quantita(r.totale, r.unita)}</b>${kg(r.totale)}</div></div>`;
    if (r.tipo === 'acqua' && r.prima < r.totale) corpo += '<p>Al massimo il 20% del volume per volta, poi rimisura.</p>';
  }
  return `<article class="scheda${primo ? ' primo' : ''}">
    ${primo ? '<p class="inizio">Comincia da qui</p>' : ''}
    <div class="testa"><h3>${Calc.NOMI[r.id]}: <span class="stato ${ripeti && r.stato === 'ok' ? 'basso' : r.stato}">${ripeti && r.stato === 'ok' ? 'da controllare' : parola}</span></h3>
      ${r.valore == null ? '' : `<span class="valore">${conUnita(r.id, r.valore)}</span>`}</div>
    ${r.valore == null ? '' : scala(r.id, r.valore)}
    ${corpo}${r.testi.map(t => `<p>${esc(t)}</p>`).join('')}
    <p class="aiuto">OK da ${fmt(p.min)} a ${fmt(p.max)}, obiettivo ${fmt(p.obiettivo)}</p></article>`;
}
function mostraRisultati() {
  const { risultati } = ultimo;
  const interventi = risultati.filter(r => r.tipo === 'dose' || r.tipo === 'acqua');
  const noBagno = risultati.some(r => r.noBagno);
  let h = '<h2>Risultato</h2>';
  if (noBagno) h += '<div class="nota"><strong class="stato alto">Niente bagno: cloro libero oltre 5.</strong></div>';
  if (interventi.length) h += `<div class="nota"><strong>Correggi una cosa alla volta.</strong> Aggiungi la prima dose, fai circolare l’acqua e rimisura prima di continuare${interventi.length > 1 ? ' o di passare al valore successivo' : ''}.</div>`;
  h += risultati.map(r => schedaRisultato(r, r === interventi[0])).join('');
  if (interventi.length || risultati.some(r => r.tipo === 'consiglio')) h += `<div class="nota"><strong>Sicurezza</strong><ul>
    <li>Non mescolare mai i prodotti tra loro.</li>
    <li>Versa i prodotti nell’acqua, mai l’acqua sui prodotti.</li>
    <li>Usa guanti e occhiali.</li>
    <li>Nessuno in vasca durante il trattamento.</li></ul></div>`;
  h += '<div class="riga-bottoni"><button class="primario" id="salva-calcolo">Salva nello storico</button></div>';
  $('#risultati').innerHTML = h;
  $('#salva-calcolo').onclick = () => apriMisura({ data: adesso(), volume: ultimo.volume, misure: ultimo.misure, prodotti: {}, note: '' }, consigli(risultati));
}
function consigli(risultati) {
  const c = {};
  for (const r of risultati) {
    if (r.tipo === 'dose') c[r.prodotto] = r.prima;
    if (r.tipo === 'acqua') c.acqua = Math.max(c.acqua || 0, r.prima);
  }
  return c;
}
function togliRisultati() { ultimo = null; $('#risultati').innerHTML = ''; }

$('#campi-calcolo').innerHTML = campiMisure('c-');
for (const k of ['volume', ...MISURE]) if (typeof bozza[k] === 'string') $('#c-' + k).value = bozza[k];
if (bozza.volume == null) $('#c-volume').value = fmt(Calc.VOLUME);

$('#form-calcolo').addEventListener('input', e => {
  segnala(e.target, '');
  togliRisultati(); // mai lasciare dosi che non corrispondono più ai campi
  bozza = Object.fromEntries(['volume', ...MISURE].map(k => [k, $('#c-' + k).value]));
  scrivi('bozza', bozza);
});
$('#form-calcolo').addEventListener('submit', e => {
  e.preventDefault();
  togliRisultati();
  const l = leggiMisure('c-');
  if (!l) return;
  if (!Object.keys(l.misure).length) { avvisa('Inserisci almeno un valore misurato.'); $('#c-alcalinita').focus(); return; }
  ultimo = { ...l, risultati: Calc.calcola(l.misure, l.volume, parametri) };
  mostraRisultati();
  $('#risultati').focus({ preventScroll: true });
  $('#risultati').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
});
$('#svuota').onclick = () => {
  for (const k of MISURE) { $('#c-' + k).value = ''; segnala($('#c-' + k), ''); }
  bozza = { volume: $('#c-volume').value };
  scrivi('bozza', bozza);
  togliRisultati();
};

/* ── Storico ──────────────────────────────────────────── */
function adesso() {
  const d = new Date();
  return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
const dataBreve = s => new Date(s).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: '2-digit' });
const dataLunga = s => new Date(s).toLocaleString('it-IT', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function mostraStorico() {
  mostraGrafico();
  $('#lista').innerHTML = storico.length ? storico.map(v => {
    const misure = MISURE.filter(k => v.misure[k] != null).map(k => {
      const p = parametri[k], n = v.misure[k];
      const s = !p ? '' : n < p.min ? 'basso' : n > p.max ? 'alto' : '';
      return `<div><dt>${Calc.NOMI[k]}</dt><dd>${s ? `<span class="stato ${s}">${s === 'basso' ? 'sotto' : 'sopra'}</span> ` : ''}${fmt(n, 2)}</dd></div>`;
    }).join('');
    const prodotti = Object.keys(PRODOTTI).filter(k => v.prodotti[k]).map(k => `${PRODOTTI[k]} ${quantita(v.prodotti[k], uProd(k))}`).join(', ');
    return `<article class="scheda voce"><h3>${dataLunga(v.data)}</h3>
      ${misure ? `<dl>${misure}</dl>` : ''}
      ${prodotti ? `<p><strong>Aggiunto:</strong> ${prodotti}</p>` : ''}
      ${v.note ? `<p>${esc(v.note)}</p>` : ''}
      <div class="riga-bottoni"><button data-modifica="${esc(v.id)}">Modifica</button><button class="pericolo" data-elimina="${esc(v.id)}">Elimina</button></div></article>`;
  }).join('') : '<p class="aiuto">Nessuna misura salvata. Fai un calcolo e tocca «Salva nello storico», oppure aggiungine una qui.</p>';
}
$('#lista').addEventListener('click', async e => {
  const { modifica, elimina } = e.target.dataset;
  if (modifica) apriMisura(storico.find(v => v.id === modifica));
  if (elimina) {
    const v = storico.find(x => x.id === elimina);
    if (await chiedi(`Eliminare la misura del ${dataLunga(v.data)}?`, [['si', 'Elimina', 'pericolo']]) !== 'si') return;
    if (salvaStorico(storico.filter(x => x.id !== elimina))) { mostraStorico(); avvisa('Misura eliminata.'); }
  }
});
$('#nuova').onclick = () => apriMisura({ data: adesso(), volume: Calc.numero($('#c-volume').value) || Calc.VOLUME, misure: {}, prodotti: {}, note: '' });

let idInModifica = null;
$('#campi-misura').innerHTML = campiMisure('m-');
function apriMisura(v, suggeriti = {}) {
  idInModifica = v.id || null;
  $('#titolo-misura').textContent = v.id ? 'Modifica misura' : 'Nuova misura';
  $('#campi-prodotti').innerHTML = Object.keys(PRODOTTI).map(k => campo('p-', k, `${PRODOTTI[k]} (${uProd(k)})`)).join('');
  for (const k of Object.keys(PRODOTTI)) {
    const input = $('#p-' + k);
    if (v.prodotti[k]) input.value = fmt(v.prodotti[k], 6);
    if (suggeriti[k]) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'usa';
      b.textContent = `Usa ${fmt(suggeriti[k])} ${uProd(k)}`;
      b.onclick = () => { input.value = fmt(suggeriti[k]); segnala(input, ''); };
      input.after(b);
    }
  }
  $('#m-data').value = v.data;
  segnala($('#m-data'), '');
  scriviMisure('m-', v.volume, v.misure);
  $('#m-note').value = v.note;
  $('#errore-misura').textContent = '';
  $('#dlg-misura').showModal();
  $('#dlg-misura').scrollTop = 0;
}
$('#annulla-misura').onclick = () => $('#dlg-misura').close();
$('#form-misura').addEventListener('submit', e => {
  e.preventDefault();
  $('#errore-misura').textContent = '';
  const data = $('#m-data').value.slice(0, 16);
  segnala($('#m-data'), dataValida(data) ? '' : 'Inserisci data e ora');
  if (!dataValida(data)) { $('#m-data').focus(); return; }
  const l = leggiMisure('m-');
  if (!l) return;
  const prodotti = {};
  let sbagliato = null;
  for (const k of Object.keys(PRODOTTI)) {
    const input = $('#p-' + k), n = Calc.numero(input.value);
    segnala(input, Number.isNaN(n) ? 'Numero non valido' : '');
    if (Number.isNaN(n)) sbagliato ||= input;
    else if (n > 0) prodotti[k] = n;
  }
  if (sbagliato) { sbagliato.focus(); return; }
  const note = $('#m-note').value.trim();
  if (!Object.keys(l.misure).length && !Object.keys(prodotti).length && !note) {
    $('#errore-misura').textContent = 'Inserisci almeno una misura, un prodotto o una nota.';
    return;
  }
  const voce = { id: idInModifica || nuovoId(), data, ...l, prodotti, note };
  if (!salvaStorico([...storico.filter(v => v.id !== voce.id), voce])) return;
  navigator.storage?.persist?.().catch(() => {});
  $('#dlg-misura').close();
  vai('storico');
  avvisa('Misura salvata.');
});

/* ── Grafico ──────────────────────────────────────────── */
$('#scelta-grafico').innerHTML = MISURE.map(k => `<option value="${k}"${k === 'ph' ? ' selected' : ''}>${Calc.NOMI[k]}</option>`).join('');
$('#scelta-grafico').onchange = mostraGrafico;

function tacche(min, max) {
  const grezzo = (max - min) / 4, pot = 10 ** Math.floor(Math.log10(grezzo));
  const passo = [1, 2, 2.5, 5, 10].find(m => m * pot >= grezzo * 0.999) * pot;
  const t = [];
  for (let i = Math.floor(min / passo + 1e-9); ; i++) {
    t.push(+(i * passo).toFixed(6));
    if (i * passo >= max - passo * 1e-6) return t;
  }
}
function mostraGrafico() {
  $('#blocco-grafico').hidden = !storico.length;
  if (!storico.length) return;
  const k = $('#scelta-grafico').value, p = parametri[k], box = $('#grafico');
  const punti = storico.filter(v => v.misure[k] != null).map(v => ({ t: +new Date(v.data), data: v.data, v: v.misure[k] })).reverse();
  if (!punti.length) { box.innerHTML = `<p class="aiuto">Nessuna misura di ${esc(Calc.NOMI[k].replace(/^[ASDC]/, c => c.toLowerCase()))} salvata.</p>`; return; }

  const valori = punti.map(x => x.v).concat(p ? [p.min, p.max] : [0]);
  let min = Math.min(...valori), max = Math.max(...valori);
  if (min === max) max = min + 1;
  const T = tacche(min, max), y0 = T[0], y1 = T[T.length - 1];
  const W = Math.max(260, box.clientWidth), H = 220, sx = 46, dx = 12, su = 10, giu = 28;
  const t0 = punti[0].t, t1 = punti[punti.length - 1].t;
  const X = t => t1 === t0 ? (sx + W - dx) / 2 : sx + 6 + (t - t0) / (t1 - t0) * (W - sx - dx - 12);
  const Y = v => su + (y1 - v) / (y1 - y0) * (H - su - giu);

  box.innerHTML = `<p class="lettura" aria-live="polite"></p>
  <svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" tabindex="0" aria-label="Andamento di ${esc(Calc.NOMI[k])}: ${punti.length} misure. Frecce sinistra e destra per scorrerle.">
    ${p ? `<rect class="g-fascia" x="${sx}" width="${W - sx - dx}" y="${Y(p.max)}" height="${Y(p.min) - Y(p.max)}"/>` : ''}
    ${T.map(v => `<line class="g-griglia" x1="${sx}" x2="${W - dx}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${sx - 6}" y="${Y(v) + 4}" text-anchor="end">${fmt(v)}</text>`).join('')}
    <text x="${t1 === t0 ? X(t0) : sx}" y="${H - 6}" text-anchor="${t1 === t0 ? 'middle' : 'start'}">${dataBreve(punti[0].data)}</text>
    ${t1 === t0 ? '' : `<text x="${W - dx}" y="${H - 6}" text-anchor="end">${dataBreve(punti[punti.length - 1].data)}</text>`}
    <line class="g-mira" y1="${su}" y2="${H - giu}"/>
    <polyline class="g-linea" points="${punti.map(x => `${X(x.t)},${Y(x.v)}`).join(' ')}"/>
    ${punti.map(x => `<circle class="g-punto" cx="${X(x.t)}" cy="${Y(x.v)}" r="5"/>`).join('')}
  </svg>${p ? '<p class="aiuto">La fascia verde è l’intervallo OK. Tocca il grafico per leggere una misura.</p>' : '<p class="aiuto">Tocca il grafico per leggere una misura.</p>'}`;

  const svg = box.querySelector('svg'), mira = box.querySelector('.g-mira'), cerchi = box.querySelectorAll('circle');
  let scelto;
  const scegli = i => {
    scelto = Math.min(punti.length - 1, Math.max(0, i));
    const x = punti[scelto];
    box.querySelector('.lettura').innerHTML = `<b>${conUnita(k, x.v)}</b>${dataLunga(x.data)}`;
    mira.setAttribute('x1', X(x.t)); mira.setAttribute('x2', X(x.t));
    cerchi.forEach((c, j) => c.setAttribute('r', j === scelto ? 7 : 5));
  };
  scegli(punti.length - 1);
  const daPuntatore = e => {
    const r = svg.getBoundingClientRect(), px = (e.clientX - r.left) * W / r.width;
    let m = 0;
    punti.forEach((x, i) => { if (Math.abs(X(x.t) - px) < Math.abs(X(punti[m].t) - px)) m = i; });
    if (m !== scelto) scegli(m);
  };
  svg.addEventListener('pointerdown', daPuntatore);
  svg.addEventListener('pointermove', daPuntatore);
  svg.addEventListener('keydown', e => {
    const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (d) { e.preventDefault(); scegli(scelto + d); }
  });
}
addEventListener('resize', () => { if (!$('#vista-storico').hidden) mostraGrafico(); });

/* ── Procedure ────────────────────────────────────────── */
function salvaProcedure(nuove) {
  if (!scrivi('procedure', nuove)) return false;
  procedure = nuove;
  return true;
}
function mostraProcedure(aperta) {
  $('#lista-procedure').innerHTML = CATEGORIE.map(c => {
    const qui = procedure.filter(q => q.categoria === c);
    return qui.length ? `<h2>${c}</h2>` + qui.map(q => `<details class="scheda"${q.id === aperta ? ' open' : ''}><summary>${esc(q.titolo)}</summary>
      <div class="dettaglio"><ol>${q.passi.map(x => `<li>${esc(x)}</li>`).join('')}</ol>
      <div class="riga-bottoni"><button data-modifica="${esc(q.id)}">Modifica</button><button class="pericolo" data-elimina="${esc(q.id)}">Elimina</button></div></div></details>`).join('') : '';
  }).join('') || '<p class="aiuto">Nessuna procedura salvata.</p>';
}
$('#q-categoria').innerHTML = CATEGORIE.map(c => `<option>${c}</option>`).join('');
let idProcedura = null;
function apriProcedura(q) {
  idProcedura = q ? q.id : null;
  $('#titolo-procedura').textContent = q ? 'Modifica procedura' : 'Nuova procedura';
  $('#q-titolo').value = q ? q.titolo : '';
  $('#q-categoria').value = q ? q.categoria : CATEGORIE[0];
  $('#q-passi').value = q ? q.passi.join('\n') : '';
  $('#errore-procedura').textContent = '';
  $('#dlg-procedura').showModal();
  $('#dlg-procedura').scrollTop = 0;
}
$('#nuova-procedura').onclick = () => apriProcedura();
$('#annulla-procedura').onclick = () => $('#dlg-procedura').close();
$('#form-procedura').addEventListener('submit', e => {
  e.preventDefault();
  const q = proceduraValida({
    id: idProcedura || nuovoId(), titolo: $('#q-titolo').value,
    categoria: $('#q-categoria').value, passi: $('#q-passi').value.split('\n')
  });
  $('#errore-procedura').textContent = q ? '' : 'Inserisci il titolo e almeno un passo.';
  if (!q) return;
  if (!salvaProcedure(idProcedura ? procedure.map(x => x.id === q.id ? q : x) : [...procedure, q])) return;
  $('#dlg-procedura').close();
  mostraProcedure(q.id);
  avvisa('Procedura salvata.');
});
$('#lista-procedure').addEventListener('click', async e => {
  const { modifica, elimina } = e.target.dataset;
  if (modifica) apriProcedura(procedure.find(q => q.id === modifica));
  if (elimina) {
    const q = procedure.find(x => x.id === elimina);
    if (await chiedi(`Eliminare la procedura «${q.titolo}»?`, [['si', 'Elimina', 'pericolo']]) !== 'si') return;
    if (salvaProcedure(procedure.filter(x => x.id !== elimina))) { mostraProcedure(); avvisa('Procedura eliminata.'); }
  }
});

/* ── Impostazioni ─────────────────────────────────────── */
const ETICHETTE = {
  min: 'OK da', obiettivo: 'Obiettivo', max: 'OK fino a', dose: 'g/m³ per ppm',
  su: 'g/m³ per alzare', giu: 'g/m³ per abbassare', prima: 'Prima dose %'
};
$('#campi-parametri').innerHTML = Object.entries(Calc.PARAMETRI).map(([id, p]) =>
  `<fieldset><legend>${Calc.NOMI[id]}${unita(id) && ' (ppm)'}</legend><div class="campi">${Object.keys(p).map(k => campo(`s-${id}-`, k, ETICHETTE[k])).join('')}</div>
   ${id === 'cloro' ? '<p class="aiuto">Nessuna dose: si regola con le ore di funzionamento.</p>' : ''}</fieldset>`).join('');
function mostraParametri(P = parametri) {
  for (const id in Calc.PARAMETRI) for (const k in Calc.PARAMETRI[id]) $(`#s-${id}-${k}`).value = fmt(P[id][k], 6);
  $('#errore-parametri').textContent = '';
}
function usaParametri(P, messaggio) {
  if (!scrivi('parametri', P)) return;
  parametri = P;
  mostraParametri();
  togliRisultati();
  avvisa(messaggio);
}
$('#form-parametri').addEventListener('submit', e => {
  e.preventDefault();
  const P = {};
  for (const id in Calc.PARAMETRI) {
    P[id] = {};
    for (const k in Calc.PARAMETRI[id]) P[id][k] = Calc.numero($(`#s-${id}-${k}`).value);
  }
  const errore = erroreParametri(P);
  $('#errore-parametri').textContent = errore;
  if (!errore) usaParametri(P, 'Parametri salvati.');
});
$('#ripristina').onclick = async () => {
  if (await chiedi('Riportare tutti i parametri ai valori iniziali?', [['si', 'Ripristina', 'primario']]) === 'si')
    usaParametri(copia(Calc.PARAMETRI), 'Valori iniziali ripristinati.');
};

$('#esporta').onclick = () => {
  const dati = { app: 'piscina', versione: 1, esportato: new Date().toISOString(), parametri, storico, procedure };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(dati, null, 2)], { type: 'application/json' }));
  a.download = `piscina-${adesso().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
};
$('#importa').onclick = () => $('#file').click();
$('#file').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let dati;
  try { dati = JSON.parse(await file.text()); } catch { /* controllato sotto */ }
  if (!oggetto(dati) || dati.app !== 'piscina' || !Array.isArray(dati.storico)) { avvisa('Il file non è un’esportazione di questa app.'); return; }
  const voci = [...new Map(dati.storico.map(voceValida).filter(Boolean).map(v => [v.id, v])).values()];
  const scartate = dati.storico.length - voci.length;
  // I file senza procedure lasciano intatte quelle presenti.
  const proc = Array.isArray(dati.procedure)
    ? [...new Map(dati.procedure.map(proceduraValida).filter(Boolean).map(q => [q.id, q])).values()] : null;
  const scelta = await chiedi(
    `Il file contiene ${voci.length} misure${scartate ? ` (${scartate} non valide o doppie, ignorate)` : ''}${proc ? ` e ${proc.length} procedure` : ''}. «Unisci» aggiunge i dati a quelli presenti e, per le voci in comune, tiene la versione del file. «Sostituisci» cancella le ${storico.length} misure${proc ? ' e le procedure' : ''} attuali e usa anche i parametri del file.`,
    [['unisci', 'Unisci', 'primario'], ['sostituisci', 'Sostituisci', 'pericolo']]);
  if (!scelta) return;
  const nuovi = new Set(voci.map(v => v.id));
  if (!salvaStorico(scelta === 'unisci' ? [...storico.filter(v => !nuovi.has(v.id)), ...voci] : voci)) return;
  if (proc) {
    const nel = new Map(proc.map(q => [q.id, q]));
    const unite = [...procedure.map(q => nel.get(q.id) || q), ...proc.filter(q => !procedure.some(x => x.id === q.id))];
    if (!salvaProcedure(scelta === 'unisci' ? unite : proc)) return;
  }
  if (scelta === 'sostituisci' && !erroreParametri(dati.parametri)) usaParametri(dati.parametri, '');
  vai('storico');
  avvisa('Importazione completata.');
};

/* ── Navigazione e PWA ────────────────────────────────── */
function vai(vista) {
  for (const b of document.querySelectorAll('nav button')) {
    const attiva = b.dataset.vista === vista;
    if (attiva) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    $('#vista-' + b.dataset.vista).hidden = !attiva;
  }
  $('#titolo').textContent = { calcola: 'Dosi piscina', storico: 'Storico', procedure: 'Procedure', impostazioni: 'Impostazioni' }[vista];
  if (vista === 'storico') mostraStorico();
  if (vista === 'procedure') mostraProcedure();
  if (vista === 'impostazioni') mostraParametri();
  scrollTo(0, 0);
}
$('nav').onclick = e => { if (e.target.dataset.vista) vai(e.target.dataset.vista); };

let invito;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); invito = e; $('#installa').hidden = false; });
$('#installa').onclick = () => { invito.prompt(); $('#installa').hidden = true; };
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});

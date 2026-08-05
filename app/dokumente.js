/* =====================================================================
   Quire · Unterlagen

   Aus dem PDF wird der Text auf diesem Gerät gewonnen. Die Datei selbst
   verlässt den Rechner nie und wird nirgends gespeichert — das spart
   nicht nur Platz, es nimmt der App die gesamte Angriffsfläche
   „Dateiablage ohne Regeln".
   ===================================================================== */

import { h, roh, zahl, lagenklasse, seitFrist } from './text.js';
import { $, $$, seite, melden, dialog, fragen, aufTun, PFEIL, leer, laedt } from './ui.js';
import { unterlagen, konto, fehlertext } from './api.js';
import { gehe } from './start.js';

const MB          = 1024 * 1024;
const MAX_BYTES   = 25 * MB;
const MIN_ZEICHEN = 400;    // darunter zählt eine Seite als leer

let PDFJS = null;

async function pdfWerkzeug() {
  if (PDFJS) return PDFJS;
  const m = await import('../vendor/pdf.mjs');
  // Gegen die URL dieses Moduls auflösen, nicht gegen die Seite: sonst
  // stimmt der Pfad nur, solange die App im Wurzelverzeichnis liegt.
  m.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.mjs', import.meta.url).href;
  PDFJS = m;
  return m;
}

/* ---------------------------------------------------------------------
   Text gewinnen
   --------------------------------------------------------------------- */

function saubereSeite(t) {
  return (t || '').normalize('NFC')
    .replace(/­/g, '')                      // weiches Trennzeichen
    .replace(/-\n(?=[a-zäöüß])/g, '')            // Trennstriche am Zeilenende
    .replace(/[ \t ]+/g, ' ')
    .split('\n').map((z) => z.trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function textGewinnen(datei, melde) {
  const name = datei.name.toLowerCase();

  if (datei.size > MAX_BYTES) {
    throw new Error(`Die Datei ist ${(datei.size / MB).toFixed(1)} MB groß. Mehr als 25 MB nimmt Quire nicht an.`);
  }

  if (!name.endsWith('.pdf')) {
    const roher = saubereSeite(await datei.text());
    const teile = [];
    for (let i = 0; i < roher.length; i += 3000) teile.push(roher.slice(i, i + 3000));
    return teile.length ? teile : [roher];
  }

  const m = await pdfWerkzeug();
  let buch;
  try {
    buch = await m.getDocument({
      data: await datei.arrayBuffer(),
      isEvalSupported: false,      // kein eval aus fremdem PDF heraus
      useSystemFonts: true,
      disableAutoFetch: true,
    }).promise;
  } catch (x) {
    if (/password/i.test(String(x?.message))) {
      throw new Error('Diese PDF ist mit einem Passwort geschützt. Entferne den Schutz und versuch es noch einmal.');
    }
    throw new Error('Diese PDF lässt sich nicht lesen.');
  }

  const seiten = [];
  for (let i = 1; i <= buch.numPages; i++) {
    const s = await buch.getPage(i);
    const t = await s.getTextContent();
    let zeile = '', aus = '';
    for (const p of t.items) {
      if (p.str) zeile += p.str;
      if (p.hasEOL) { aus += zeile.trim() + '\n'; zeile = ''; }
    }
    aus += zeile;
    seiten.push(saubereSeite(aus));
    if (melde && i % 5 === 0) melde(i, buch.numPages);
  }
  if (melde) melde(buch.numPages, buch.numPages);
  return seiten;
}

/* ---------------------------------------------------------------------
   Die Liste
   --------------------------------------------------------------------- */

export async function zeigeUnterlagen() {
  document.body.classList.remove('body--tor');
  seite('unterlagen', 'Unterlagen', '', h`<div id="u-liste">${roh(laedt())}</div>`);

  const [{ data: liste, error }, { data: p }] = await Promise.all([
    unterlagen.liste(), konto.profil(),
  ]);
  if (error) { $('#u-liste').innerHTML = h`<div class="hinweis hinweis--fehler">${fehlertext(error)}</div>`; return; }

  const tarif  = p?.tarif ?? 'basic';
  const grenze = tarif === 'premium' ? 20 : 1;
  const voll   = (liste?.length ?? 0) >= grenze;

  const seitenGesamt = (liste ?? []).reduce((n, d) => n + (d.seiten ?? 0), 0);
  $('.titelfeld .beisatz')?.remove();
  if (liste?.length) {
    $('.titelfeld').insertAdjacentHTML('beforeend', h`
      <p class="beisatz neben">${zahl(liste.length)} ${liste.length === 1 ? 'Dokument' : 'Dokumente'}
        · <span class="zahl">${zahl(seitenGesamt)}</span> Seiten</p>`);
  }

  $('#u-liste').innerHTML = !liste?.length
    ? leer('Noch nichts da',
           'Lade eine PDF hoch. Quire liest den Text auf diesem Gerät und legt nur ihn ab.',
           'Dokument hinzufügen', 'u-neu')
    : h`
      <div class="gruppe">
        <div class="liste">
          ${liste.map((d) => h`
            <button class="zeile" data-tun="u-oeffnen" data-id="${d.id}" data-titel="${d.titel}">
              <span class="${lagenklasse(d.seiten)}" aria-hidden="true"></span>
              <span class="inhalt">
                <span class="name">${d.titel}</span>
                <span class="unter klein leise"><span class="zahl">${zahl(d.seiten)}</span> Seiten · ${seitFrist(d.erstellt_am)}</span>
              </span>
              ${PFEIL}
            </button>`)}
        </div>
      </div>

      <button class="knopf ${voll ? 'knopf--still' : 'knopf--tragend'} knopf--breit"
              data-tun="u-neu" ${roh(voll ? 'disabled' : '')}>
        <svg width="17" height="17" viewBox="0 0 17 17" fill="none" aria-hidden="true">
          <path d="M8.5 2v13M2 8.5h13" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>
        </svg>
        Dokument hinzufügen
      </button>

      <p class="klein leiser fussnote">${
        voll
          ? `Im Tarif ${tarif === 'premium' ? 'Premium' : 'Basic'} ${grenze === 1 ? 'ist ein Dokument' : `sind ${grenze} Dokumente`} möglich. Lösche eines, um Platz zu schaffen.`
          : 'Aus deinen PDFs wird auf diesem Gerät der Text gelesen. Gespeichert wird nur der Text, nie die Datei.'}</p>`;
}

/* ---------------------------------------------------------------------
   Ein Dokument ansehen
   --------------------------------------------------------------------- */

aufTun('u-oeffnen', async (knopf) => {
  const id = knopf.dataset.id, titel = knopf.dataset.titel;
  const d = dialog(h`
    <h3>${titel}</h3>
    <label class="feld abstand-oben">
      <span class="marke">Titel</span>
      <input type="text" id="u-titel" value="${titel}" maxlength="200">
    </label>
    <div class="dialogfuss">
      <button class="knopf knopf--still knopf--warnend" data-weg>Löschen</button>
      <button class="knopf knopf--still" data-zu>Schließen</button>
      <button class="knopf knopf--tragend" data-sichern>Sichern</button>
    </div>`);

  d.querySelector('[data-zu]').addEventListener('click', () => d.close());

  d.querySelector('[data-sichern]').addEventListener('click', async () => {
    const neu = d.querySelector('#u-titel').value.trim();
    if (!neu) return melden('Der Titel darf nicht leer sein.');
    const { error } = await unterlagen.umbenennen(id, neu);
    d.close();
    if (error) return melden(fehlertext(error));
    melden('Gesichert.');
    zeigeUnterlagen();
  });

  d.querySelector('[data-weg]').addEventListener('click', async () => {
    d.close();
    if (!await fragen('Dokument löschen?',
        `„${titel}" und alle daraus erzeugten Fragensätze werden entfernt. Das lässt sich nicht rückgängig machen.`,
        'Löschen', true)) return;
    const { error } = await unterlagen.loeschen(id);
    if (error) return melden(fehlertext(error));
    melden('Gelöscht.');
    zeigeUnterlagen();
  });
});

/* ---------------------------------------------------------------------
   Hinzufügen
   --------------------------------------------------------------------- */

aufTun('u-neu', () => {
  const d = dialog(h`
    <h3>Dokument hinzufügen</h3>
    <p class="neben abstand-oben">PDF, TXT oder Markdown. Der Text wird hier auf
      deinem Gerät gelesen; die Datei selbst wird nicht hochgeladen.</p>

    <input type="file" id="u-datei" accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown" hidden>
    <button class="knopf knopf--still knopf--breit abstand-oben" id="u-waehlen">Datei wählen</button>

    <div id="u-stand" class="abstand-oben" aria-live="polite"></div>

    <div class="dialogfuss">
      <button class="knopf knopf--still" data-zu>Abbrechen</button>
      <button class="knopf knopf--tragend" id="u-los" disabled>Hinzufügen</button>
    </div>`);

  let gewaehlt = null;
  const stand = d.querySelector('#u-stand');
  const los   = d.querySelector('#u-los');
  const feld  = d.querySelector('#u-datei');

  d.querySelector('[data-zu]').addEventListener('click', () => d.close());
  d.querySelector('#u-waehlen').addEventListener('click', () => feld.click());

  feld.addEventListener('change', () => {
    gewaehlt = feld.files?.[0] ?? null;
    if (!gewaehlt) return;
    stand.innerHTML = h`<p class="neben">${gewaehlt.name} · ${(gewaehlt.size / MB).toFixed(1)} MB</p>`;
    los.disabled = false;
  });

  los.addEventListener('click', async () => {
    if (!gewaehlt) return;
    los.disabled = true;
    d.querySelector('[data-zu]').disabled = true;

    try {
      stand.innerHTML = h`<p class="neben">Text wird gelesen …</p>`;
      const roheSeiten = await textGewinnen(gewaehlt, (i, n) => {
        stand.innerHTML = h`<p class="neben">Seite <span class="zahl">${i}</span> von <span class="zahl">${n}</span></p>`;
      });

      const seiten = roheSeiten
        .map((text, i) => ({ nr: i + 1, text }))
        .filter((s) => s.text.length >= MIN_ZEICHEN);

      if (!seiten.length) {
        throw new Error('In dieser Datei steht kein auslesbarer Text. Bei eingescannten Seiten hilft nur eine Texterkennung vorab.');
      }

      stand.innerHTML = h`<p class="neben"><span class="zahl">${seiten.length}</span> Seiten mit Text · wird gespeichert …</p>`;

      const titel = gewaehlt.name.replace(/\.[^.]+$/, '').replace(/[_~]+/g, ' ').trim().slice(0, 200);
      const { data: dok, error } = await unterlagen.anlegen(titel, gewaehlt.name, spracheRaten(seiten));
      if (error) throw error;

      // In Bündeln schreiben: ein einzelner Aufruf mit 200 Seiten läuft
      // in die Größenbegrenzung der Schnittstelle.
      for (let i = 0; i < seiten.length; i += 40) {
        const { error: e2 } = await unterlagen.seitenSchreiben(dok.id, seiten.slice(i, i + 40));
        if (e2) {
          // Angebrochenes Dokument nicht liegen lassen.
          await unterlagen.loeschen(dok.id);
          throw e2;
        }
        stand.innerHTML = h`<p class="neben">Gespeichert: <span class="zahl">${Math.min(i + 40, seiten.length)}</span> von <span class="zahl">${seiten.length}</span></p>`;
      }

      d.close();
      melden(`„${titel}" hinzugefügt · ${seiten.length} Seiten`);
      zeigeUnterlagen();

    } catch (x) {
      stand.innerHTML = h`<div class="hinweis hinweis--fehler">${fehlertext(x)}</div>`;
      los.disabled = false;
      d.querySelector('[data-zu]').disabled = false;
    }
  });
});

/* Grobe Spracherkennung. Sie muss nicht stimmen — sie hilft dem Modell
   nur, in der richtigen Sprache zu formulieren. */
function spracheRaten(seiten) {
  const p = seiten.slice(0, 5).map((s) => s.text).join(' ').slice(0, 20000).toLowerCase();
  const zaehle = (woerter) => woerter.reduce(
    (n, w) => n + (p.match(new RegExp(`\\b${w}\\b`, 'g'))?.length ?? 0), 0);
  const punkte = {
    de: zaehle(['der', 'die', 'das', 'und', 'nicht', 'werden', 'einer']),
    en: zaehle(['the', 'and', 'that', 'with', 'which', 'shall']),
    fr: zaehle(['les', 'des', 'que', 'pour', 'dans', 'être']),
  };
  return Object.entries(punkte).sort((a, b) => b[1] - a[1])[0][0];
}

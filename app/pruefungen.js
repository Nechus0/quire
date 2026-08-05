/* =====================================================================
   Quire · Prüfungen verwalten

   Eine Ebene tiefer als „Üben": hier entstehen Prüfungen, hier hängen
   die Unterlagen daran, hier steht, worauf schon geübt wurde.

   Ein Dokument gehört genau einer Prüfung. Wer dasselbe Skript für zwei
   Prüfungen braucht, lädt es zweimal hoch. Das ist bewusst so: sonst
   müsste jede Löschung erklären, dass sie woanders nichts entfernt.
   ===================================================================== */

import { h, roh, zahl, lagenklasse, fokusname, seitFrist, standtext } from './text.js';
import { $, $$, seite, melden, dialog, fragen, aufTun, PFEIL, laedt, leer } from './ui.js';
import { pruefungen, unterlagen, saetze, konto, fehlertext } from './api.js';
import { textGewinnen, spracheRaten, MB } from './dokumente.js';
import { verfolgen } from './auftrag.js';

const TARIFNAME = { frei: 'Frei', lernen: 'Lernen', examen: 'Examen' };

const FOKUSSE = [
  ['detailwissen',     'Detailwissen',    'Zahlen, Namen, Definitionen'],
  ['textverstaendnis', 'Textverständnis', 'Was da steht, was daraus folgt'],
  ['zusammenhaenge',   'Zusammenhänge',   'Verbindungen über Abschnitte'],
  ['gemischt',         'Gemischt',        'Von allem etwas'],
];

/* ---------------------------------------------------------------------
   Die Liste
   --------------------------------------------------------------------- */

export async function zeigePruefungen() {
  document.body.classList.remove('body--tor');
  seite('pruefungen', 'Prüfungen', '', h`<div id="p-liste">${laedt()}</div>`);

  const [{ data: liste, error }, { data: profil }] = await Promise.all([
    pruefungen.liste(), konto.profil(),
  ]);
  const { data: g } = await konto.grenzen(profil?.tarif ?? 'frei');
  if (error) {
    $('#p-liste').innerHTML = h`<div class="hinweis hinweis--fehler">${fehlertext(error)}</div>`;
    return;
  }

  const grenze = g?.max_pruefungen ?? 1;
  const voll = (liste?.length ?? 0) >= grenze;

  const staende = await Promise.all((liste ?? []).map((p) => pruefungen.stand(p.id)));

  $('#p-liste').innerHTML = !liste?.length
    ? leer('Noch keine Prüfung',
        'Eine Prüfung bündelt die Unterlagen zu einem Fach — „Matheprüfung", „Staatsexamen Öffentliches Recht".',
        'Prüfung anlegen', 'p-neu')
    : h`
      <div class="gruppe">
        <div class="liste">
          ${liste.map((p, i) => {
            const s = staende[i]?.data;
            return h`
            <button class="zeile" data-tun="p-oeffnen" data-id="${p.id}">
              <span class="inhalt">
                <span class="name">${p.name}</span>
                <span class="unter klein leise">${
                  s ? `${zahl(s.dokumente)} ${s.dokumente === 1 ? 'Unterlage' : 'Unterlagen'} · ${zahl(s.seiten)} Seiten${
                    s.durchgaenge ? ` · ${s.quote} % Trefferquote` : ''}`
                    : 'wird geladen …'}</span>
              </span>
              ${PFEIL}
            </button>`;
          })}
        </div>
      </div>
      <button class="knopf ${voll ? 'knopf--still' : 'knopf--tragend'} knopf--breit"
              data-tun="p-neu" ${roh(voll ? 'disabled' : '')}>Prüfung anlegen</button>
      ${voll ? h`<p class="klein leiser fussnote">Im Tarif ${
        TARIFNAME[profil?.tarif ?? 'frei']} ${grenze === 1 ? 'ist eine Prüfung' : `sind ${grenze} Prüfungen`} möglich.
        Für mehr wechselst du im Konto den Tarif.</p>` : roh('')}`;
}

/* ---------------------------------------------------------------------
   Anlegen und umbenennen
   --------------------------------------------------------------------- */

function pruefungsblatt(vorhanden) {
  return new Promise((fertig) => {
    const d = dialog(h`
      <h3>${vorhanden ? 'Prüfung umbenennen' : 'Neue Prüfung'}</h3>
      <label class="feld abstand-oben">
        <span class="marke">Name</span>
        <input type="text" id="p-name" maxlength="80" placeholder="z. B. Matheprüfung"
               value="${vorhanden?.name ?? ''}">
      </label>
      <div id="p-fehler" aria-live="polite"></div>
      <div class="dialogfuss">
        <button class="knopf knopf--still" data-zu>Abbrechen</button>
        <button class="knopf knopf--tragend" data-ok>${vorhanden ? 'Sichern' : 'Anlegen'}</button>
      </div>`);

    d.querySelector('#p-name').focus();
    d.querySelector('[data-zu]').addEventListener('click', () => { d.close(); fertig(null); });
    d.querySelector('[data-ok]').addEventListener('click', () => {
      const name = d.querySelector('#p-name').value.trim();
      if (!name) {
        d.querySelector('#p-fehler').innerHTML =
          h`<div class="hinweis hinweis--fehler">Die Prüfung braucht einen Namen.</div>`;
        return;
      }
      d.close();
      fertig({ name });
    });
  });
}

aufTun('p-neu', async () => {
  const eingabe = await pruefungsblatt(null);
  if (!eingabe) return;
  const { error } = await pruefungen.anlegen(eingabe.name);
  if (error) return melden(fehlertext(error));
  melden(`„${eingabe.name}" angelegt.`);
  zeigePruefungen();
});

/* ---------------------------------------------------------------------
   Lange Listen

   Zehn Unterlagen sind zehn identische Zeilen, und darunter steht das,
   weswegen man hergekommen ist. „Übermäßiges Scrollen vermeiden" heißt
   an dieser Stelle: die ersten vier zeigen, den Rest hinter einen
   Aufklapper legen.

   <details> statt eines Schalters aus JavaScript: der Browser bringt
   Zustand, Tastaturbedienung und Vorlesbarkeit mit, und es steht kein
   Ereignis in einem Attribut — was die Content-Security-Policy ohnehin
   nicht erlauben würde.
   --------------------------------------------------------------------- */

const SICHTBAR = 4;

function gekuerzteListe(eintraege, zeile, wortMehr) {
  if (eintraege.length <= SICHTBAR + 1) {
    return h`<div class="liste">${eintraege.map(zeile)}</div>`;
  }
  const vorn  = eintraege.slice(0, SICHTBAR);
  const hinten = eintraege.slice(SICHTBAR);
  return h`
    <div class="liste liste--offen">${vorn.map(zeile)}</div>
    <details class="mehr">
      <summary>
        <span class="mehr-auf">Alle <span class="zahl">${eintraege.length}</span> ${wortMehr}</span>
        <span class="mehr-zu">Weniger anzeigen</span>
      </summary>
      <div class="liste liste--rest">${hinten.map(zeile)}</div>
    </details>`;
}

/* ---------------------------------------------------------------------
   Eine Prüfung im Detail
   --------------------------------------------------------------------- */

let OFFEN = null;

aufTun('p-oeffnen', (knopf) => zeigePruefung(knopf.dataset.id));

export async function zeigePruefung(id) {
  const { data: liste } = await pruefungen.liste();
  const p = (liste ?? []).find((x) => x.id === id);
  if (!p) return zeigePruefungen();
  OFFEN = p;

  seite('pruefungen', p.name, '', h`<div id="pd">${laedt()}</div>`,
        h`<button class="knopf knopf--text" data-tun="p-zurueck">Prüfungen</button>`);

  const [{ data: dok }, { data: satzliste }, { data: profil }] = await Promise.all([
    unterlagen.zuPruefung(id), saetze.zuPruefung(id), konto.profil(),
  ]);

  const { data: g } = await konto.grenzen(profil?.tarif ?? 'frei');
  const grenzeDok = g?.max_dokumente ?? 1;
  const hatText = (dok ?? []).some((x) => x.seiten > 0);

  /* Was gerade entsteht, steht immer oben und immer sichtbar. Vom Rest
     die zwölf jüngsten — wer weiter zurück will, braucht keine längere
     Liste, sondern eine Suche, und die will hier niemand. */
  const alle    = satzliste ?? [];
  const laufend = alle.filter((x) => x.stand === 'wartet' || x.stand === 'laeuft');
  const ruhend  = alle.filter((x) => x.stand !== 'wartet' && x.stand !== 'laeuft');
  const saetzeSichtbar = [...laufend, ...ruhend.slice(0, 12)];

  $('#pd').innerHTML = h`
    <div class="gruppe">
      <p class="rubrik">Unterlagen</p>
      ${dok?.length
        ? gekuerzteListe(dok, dokumentzeile, 'Unterlagen anzeigen')
        : h`
        <div class="liste"><div class="zeile"><span class="inhalt">
          <span class="unter neben">Noch nichts hinterlegt. Ohne Unterlage gibt es nichts abzufragen.</span>
        </span></div></div>`}
      <button class="knopf knopf--still knopf--breit abstand-oben" data-tun="d-neu">
        Unterlage hinzufügen
      </button>
      <p class="klein leiser fussnote">
        PDF, Word, PowerPoint, Text. Der Text wird auf diesem Gerät gelesen;
        die Datei selbst wird nicht hochgeladen. Im Tarif ${TARIFNAME[profil?.tarif ?? 'frei']}
        ${grenzeDok === 1 ? 'ist eine Unterlage' : `sind ${grenzeDok} Unterlagen`} über alle
        Prüfungen hinweg möglich, mit bis zu ${zahl(g?.max_seiten ?? 60)} Seiten je Unterlage.
      </p>
    </div>

    <div class="gruppe">
      <p class="rubrik">Fragensätze</p>
      ${saetzeSichtbar.length
        ? gekuerzteListe(saetzeSichtbar, satzzeile, 'Fragensätze anzeigen')
        : h`
        <div class="liste"><div class="zeile"><span class="inhalt">
          <span class="unter neben">Noch kein Fragensatz. Du bestimmst Schwerpunkt und Umfang — erzeugt wird nur, was du bestellst.</span>
        </span></div></div>`}
      <button class="knopf ${hatText ? 'knopf--tragend' : 'knopf--still'} knopf--breit abstand-oben"
              data-tun="s-neu" ${roh(hatText ? '' : 'disabled')}>
        Fragensatz erstellen
      </button>
      <p class="klein leiser fussnote">
        ${hatText
          ? 'Das Erstellen läuft auf dem Server. Du kannst die App weiter benutzen; wir melden uns, wenn der Satz fertig ist.'
          : 'Erst eine Unterlage hinterlegen — ohne Text gibt es nichts abzufragen.'}
      </p>
    </div>

    <div class="gruppe">
      <div class="liste">
        <button class="zeile" data-tun="p-bearbeiten">
          <span class="inhalt"><span class="name">Prüfung umbenennen</span></span>${PFEIL}
        </button>
        <button class="zeile" data-tun="p-loeschen">
          <span class="inhalt"><span class="name warnend">Prüfung löschen</span>
          <span class="unter klein leise">Mit allen Unterlagen und Ergebnissen</span></span>
        </button>
      </div>
    </div>`;
}

/* Eine Zeile je Unterlage. Die Lagenmarke links zeigt den Umfang als
   Stapel gefalzter Bogen — je dicker, desto mehr Seiten. */
function dokumentzeile(x) {
  return h`
    <button class="zeile" data-tun="d-oeffnen" data-id="${x.id}" data-titel="${x.titel}">
      <span class="${lagenklasse(x.seiten)}" aria-hidden="true"></span>
      <span class="inhalt">
        <span class="name">${x.titel}</span>
        <span class="unter klein leise">
          <span class="zahl">${zahl(x.seiten)}</span> Seiten · ${seitFrist(x.erstellt_am)}
        </span>
      </span>
      ${PFEIL}
    </button>`;
}

/* Eine Zeile je Fragensatz. Der Stand entscheidet, ob sie anklickbar
   ist: ein Satz, der noch entsteht, führt nirgendwohin. */
function satzzeile(s) {
  if (s.stand === 'fertig') {
    return h`
      <button class="zeile" data-tun="s-ueben" data-id="${s.id}">
        <span class="inhalt">
          <span class="name">${s.titel ?? fokusname(s.fokus)}</span>
          <span class="unter klein leise">
            <span class="zahl">${zahl(s.geliefert || s.anzahl)}</span> Fragen · ${seitFrist(s.erstellt_am)}
          </span>
        </span>
        ${PFEIL}
      </button>`;
  }

  if (s.stand === 'gescheitert') {
    return h`
      <div class="zeile">
        <span class="inhalt">
          <span class="name leiser">${s.titel ?? fokusname(s.fokus)}</span>
          <span class="unter klein warnend">${s.fehlertext ?? 'Nicht zustande gekommen'}</span>
        </span>
        <button class="knopf knopf--text warnend" data-tun="s-weg" data-id="${s.id}">Entfernen</button>
      </div>`;
  }

  // wartet oder läuft
  return h`
    <div class="zeile">
      <span class="inhalt">
        <span class="name">${s.titel ?? fokusname(s.fokus)}</span>
        <span class="unter klein leise">
          ${standtext(s.stand)}${s.stand === 'laeuft' ? h` · <span class="zahl">${s.fortschritt ?? 0}</span> %` : roh('')}
        </span>
        <span class="balken" aria-hidden="true">
          <span class="balken-fuellung" style="width:${s.stand === 'laeuft' ? (s.fortschritt ?? 0) : 4}%"></span>
        </span>
      </span>
    </div>`;
}

aufTun('p-zurueck', () => zeigePruefungen());

aufTun('s-ueben', async (knopf) => {
  const { starteDurchgang } = await import('./trainer.js');
  starteDurchgang(knopf.dataset.id);
});

aufTun('s-weg', async (knopf) => {
  const { error } = await saetze.loeschen(knopf.dataset.id);
  if (error) return melden(fehlertext(error));
  zeigePruefung(OFFEN.id);
});

aufTun('p-bearbeiten', async () => {
  const eingabe = await pruefungsblatt(OFFEN);
  if (!eingabe) return;
  const { error } = await pruefungen.umbenennen(OFFEN.id, eingabe.name);
  if (error) return melden(fehlertext(error));
  melden('Gesichert.');
  zeigePruefung(OFFEN.id);
});

aufTun('p-loeschen', async () => {
  if (!await fragen('Prüfung löschen?',
    `„${OFFEN.name}" wird mit allen Unterlagen, Fragen und Ergebnissen entfernt. Das lässt sich nicht rückgängig machen.`,
    'Löschen', true)) return;
  const { error } = await pruefungen.loeschen(OFFEN.id);
  if (error) return melden(fehlertext(error));
  melden('Gelöscht.');
  zeigePruefungen();
});

/* ---------------------------------------------------------------------
   Unterlagen innerhalb der Prüfung
   --------------------------------------------------------------------- */

aufTun('d-oeffnen', async (knopf) => {
  const id = knopf.dataset.id, titel = knopf.dataset.titel;
  const d = dialog(h`
    <h3>Unterlage</h3>
    <label class="feld abstand-oben">
      <span class="marke">Titel</span>
      <input type="text" id="d-titel" value="${titel}" maxlength="200">
    </label>
    <div class="dialogfuss">
      <button class="knopf knopf--still knopf--warnend" data-weg>Löschen</button>
      <button class="knopf knopf--still" data-zu>Abbrechen</button>
      <button class="knopf knopf--tragend" data-sichern>Sichern</button>
    </div>`);

  d.querySelector('[data-zu]').addEventListener('click', () => d.close());

  d.querySelector('[data-sichern]').addEventListener('click', async () => {
    const neu = d.querySelector('#d-titel').value.trim();
    d.close();
    if (!neu) return melden('Der Titel darf nicht leer sein.');
    const { error } = await unterlagen.umbenennen(id, neu);
    if (error) return melden(fehlertext(error));
    melden('Gesichert.');
    zeigePruefung(OFFEN.id);
  });

  d.querySelector('[data-weg]').addEventListener('click', async () => {
    d.close();
    if (!await fragen('Unterlage löschen?',
      `„${titel}" und alle daraus erzeugten Fragen werden entfernt.`, 'Löschen', true)) return;
    const { error } = await unterlagen.loeschen(id);
    if (error) return melden(fehlertext(error));
    melden('Gelöscht.');
    zeigePruefung(OFFEN.id);
  });
});

aufTun('d-neu', () => {
  const pruefung = OFFEN.id;
  const d = dialog(h`
    <h3>Unterlage hinzufügen</h3>
    <p class="neben abstand-oben">PDF, TXT oder Markdown. Der Text wird hier auf
      deinem Gerät gelesen; die Datei selbst wird nicht hochgeladen.</p>

    <input type="file" id="d-datei" accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown" hidden>
    <button class="knopf knopf--still knopf--breit abstand-oben" id="d-waehlen">Datei wählen</button>

    <div id="d-stand" class="abstand-oben" aria-live="polite"></div>

    <div class="dialogfuss">
      <button class="knopf knopf--still" data-zu>Abbrechen</button>
      <button class="knopf knopf--tragend" id="d-los" disabled>Hinzufügen</button>
    </div>`);

  let gewaehlt = null;
  const stand = d.querySelector('#d-stand');
  const los   = d.querySelector('#d-los');
  const feld  = d.querySelector('#d-datei');

  d.querySelector('[data-zu]').addEventListener('click', () => d.close());
  d.querySelector('#d-waehlen').addEventListener('click', () => feld.click());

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
      const seiten = await textGewinnen(gewaehlt, (i, n) => {
        stand.innerHTML = h`<p class="neben">Seite <span class="zahl">${i}</span> von <span class="zahl">${n}</span></p>`;
      });

      if (!seiten.length) {
        throw new Error('In dieser Datei steht kein auslesbarer Text. Bei eingescannten Seiten hilft nur eine Texterkennung vorab.');
      }

      stand.innerHTML = h`<p class="neben"><span class="zahl">${seiten.length}</span> Seiten mit Text · wird gespeichert …</p>`;

      const titel = gewaehlt.name.replace(/\.[^.]+$/, '').replace(/[_~]+/g, ' ').trim().slice(0, 200);
      const { data: dokument, error } = await unterlagen.anlegen(
        pruefung, titel, gewaehlt.name, spracheRaten(seiten));
      if (error) throw error;

      for (let i = 0; i < seiten.length; i += 40) {
        const { error: e2 } = await unterlagen.seitenSchreiben(dokument.id, seiten.slice(i, i + 40));
        if (e2) { await unterlagen.loeschen(dokument.id); throw e2; }
        stand.innerHTML = h`<p class="neben">Gespeichert: <span class="zahl">${Math.min(i + 40, seiten.length)}</span> von <span class="zahl">${seiten.length}</span></p>`;
      }

      d.close();
      melden(`„${titel}" hinzugefügt · ${seiten.length} Seiten`);
      zeigePruefung(pruefung);

    } catch (x) {
      stand.innerHTML = h`<div class="hinweis hinweis--fehler">${fehlertext(x)}</div>`;
      los.disabled = false;
      d.querySelector('[data-zu]').disabled = false;
    }
  });
});

/* ---------------------------------------------------------------------
   Einen Fragensatz bestellen

   Zwei Angaben, mehr nicht: worauf es ankommen soll und wie viele
   Fragen. Alles andere — welche Unterlagen, wie der Text zerlegt wird,
   welches Modell — entscheidet der Server. Je weniger der Nutzer
   einstellen muss, desto weniger kann er falsch einstellen.

   Der Knopf schließt den Dialog sofort. Er wartet ausdrücklich NICHT
   auf Fragen: die entstehen auf dem Server, und das dauert. Was hier
   quittiert wird, ist die Annahme des Auftrags.
   --------------------------------------------------------------------- */

aufTun('s-neu', async () => {
  const id = OFFEN.id;
  const name = OFFEN.name;
  let fokus = 'detailwissen';

  const d = dialog(h`
    <h3>Fragensatz erstellen</h3>
    <p class="neben abstand-oben">Für „${name}". Worauf soll es ankommen?</p>

    <div class="schwerpunkte schwerpunkte--dialog" id="d-fokus"></div>

    <div class="regler regler--dialog">
      <div class="ablesung">
        <span class="wert zahl" id="d-wert">–</span>
        <span class="klein leiser">höchstens <span class="zahl" id="d-max">–</span></span>
      </div>
      <input type="range" id="d-regler" min="5" max="5" value="5" step="1"
             aria-label="Anzahl der Fragen" disabled>
      <p class="begruendung klein leise" id="d-grund">Wird berechnet …</p>
    </div>

    <div id="d-fehler" aria-live="polite"></div>

    <div class="dialogfuss">
      <button class="knopf knopf--still" data-zu>Abbrechen</button>
      <button class="knopf knopf--tragend" id="d-los" disabled>Erstellen</button>
    </div>`);

  const zeichneFokus = () => {
    $('#d-fokus').innerHTML = FOKUSSE.map(([k, titel, unter]) => h`
      <button class="schwerpunkt" data-f="${k}" aria-pressed="${k === fokus ? 'true' : 'false'}">
        <span class="haken" aria-hidden="true">
          <svg width="12" height="9" viewBox="0 0 12 9" fill="none">
            <path d="M1 4.6 4.3 7.9 11 1.2" stroke="currentColor" stroke-width="1.9"
                  stroke-linecap="round" stroke-linejoin="round"/></svg>
        </span>
        <span class="inhalt"><span class="titel">${titel}</span>
        <span class="unter klein leise">${unter}</span></span>
      </button>`).join('');
    $$('#d-fokus .schwerpunkt').forEach((b) =>
      b.addEventListener('click', () => { fokus = b.dataset.f; zeichneFokus(); grenzeHolen(); }));
  };

  async function grenzeHolen() {
    const regler = d.querySelector('#d-regler');
    const { data: max, error } = await saetze.hoechstzahl(id, fokus);
    if (error) { d.querySelector('#d-grund').textContent = fehlertext(error); return; }

    regler.disabled = false;
    regler.max = String(max);
    if (Number(regler.value) > max) regler.value = String(max);
    if (Number(regler.value) < 5) regler.value = '5';
    d.querySelector('#d-max').textContent = String(max);
    d.querySelector('#d-wert').innerHTML = h`${regler.value}<span> Fragen</span>`;
    d.querySelector('#d-grund').innerHTML =
      h`Mehr wäre aus dem vorhandenen Text nicht seriös zu bilden.`;
    d.querySelector('#d-los').disabled = false;
  }

  zeichneFokus();
  grenzeHolen();

  d.querySelector('#d-regler').addEventListener('input', (e) => {
    d.querySelector('#d-wert').innerHTML = h`${e.target.value}<span> Fragen</span>`;
  });

  d.querySelector('[data-zu]').addEventListener('click', () => d.close());

  d.querySelector('#d-los').addEventListener('click', async () => {
    const los = d.querySelector('#d-los');
    los.disabled = true;
    los.textContent = 'Wird bestellt …';
    d.querySelector('[data-zu]').disabled = true;
    d.querySelector('#d-fehler').innerHTML = '';

    try {
      const ergebnis = await saetze.bestellen(
        id, fokus, Number(d.querySelector('#d-regler').value));
      d.close();
      verfolgen(ergebnis.satz);
      melden('Der Fragensatz wird erstellt. Du kannst weitermachen.');
      zeigePruefung(id);
    } catch (x) {
      d.querySelector('#d-fehler').innerHTML = h`<div class="hinweis hinweis--fehler">${x.message}</div>`;
      los.disabled = false;
      los.textContent = 'Erstellen';
      d.querySelector('[data-zu]').disabled = false;
    }
  });
});

/* ---------------------------------------------------------------------
   Mitlaufen

   Solange diese Ansicht offen ist und ein Satz entsteht, wird sie im
   Takt des Beobachters aufgefrischt. Der Beobachter ruft nicht hierher
   — er ruft ins Leere, und wer zuhört, reagiert.
   --------------------------------------------------------------------- */

document.addEventListener('quire:satz', (e) => {
  if (!OFFEN) return;
  if (e.detail?.pruefung && e.detail.pruefung !== OFFEN.id) return;
  if (location.hash.slice(1) !== 'pruefungen') return;
  if ($('#pd')) zeigePruefung(OFFEN.id);
});

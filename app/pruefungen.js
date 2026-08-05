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

/* ---------------------------------------------------------------------
   Die Liste
   --------------------------------------------------------------------- */

export async function zeigePruefungen() {
  document.body.classList.remove('body--tor');
  seite('pruefungen', 'Prüfungen', '', h`<div id="p-liste">${laedt()}</div>`);

  const [{ data: liste, error }, { data: profil }] = await Promise.all([
    pruefungen.liste(), konto.profil(),
  ]);
  if (error) {
    $('#p-liste').innerHTML = h`<div class="hinweis hinweis--fehler">${fehlertext(error)}</div>`;
    return;
  }

  const grenze = (profil?.tarif ?? 'basic') === 'premium' ? 20 : 2;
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
        (profil?.tarif ?? 'basic') === 'premium' ? 'Premium' : 'Basic'} sind ${grenze} Prüfungen möglich.</p>` : roh('')}`;
}

/* ---------------------------------------------------------------------
   Anlegen und umbenennen
   --------------------------------------------------------------------- */

function pruefungsblatt(vorhanden) {
  return new Promise((fertig) => {
    const d = dialog(h`
      <h3>${vorhanden ? 'Prüfung bearbeiten' : 'Neue Prüfung'}</h3>
      <label class="feld abstand-oben">
        <span class="marke">Name</span>
        <input type="text" id="p-name" maxlength="80" placeholder="z. B. Matheprüfung"
               value="${vorhanden?.name ?? ''}">
      </label>
      <label class="feld">
        <span class="marke">Notiz <span class="leiser">(freiwillig)</span></span>
        <input type="text" id="p-notiz" maxlength="200" placeholder="z. B. Klausur am 14. März"
               value="${vorhanden?.notiz ?? ''}">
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
      fertig({ name, notiz: d.querySelector('#p-notiz').value.trim() });
    });
  });
}

aufTun('p-neu', async () => {
  const eingabe = await pruefungsblatt(null);
  if (!eingabe) return;
  const { error } = await pruefungen.anlegen(eingabe.name, eingabe.notiz);
  if (error) return melden(fehlertext(error));
  melden(`„${eingabe.name}" angelegt.`);
  zeigePruefungen();
});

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

  seite('pruefungen', p.name, p.notiz ?? '', h`<div id="pd">${laedt()}</div>`,
        h`<button class="knopf knopf--text" data-tun="p-zurueck">Prüfungen</button>`);

  const [{ data: dok }, { data: satzliste }, { data: profil }] = await Promise.all([
    unterlagen.zuPruefung(id), saetze.zuPruefung(id), konto.profil(),
  ]);

  const grenzeDok = (profil?.tarif ?? 'basic') === 'premium' ? 20 : 1;

  // Nur fertige Sätze zeigen, und je Schwerpunkt den letzten — sonst
  // wächst die Liste bei jedem Durchgang um eine Zeile.
  const jeFokus = new Map();
  for (const s of satzliste ?? []) if (!jeFokus.has(s.fokus)) jeFokus.set(s.fokus, s);

  $('#pd').innerHTML = h`
    <div class="gruppe">
      <p class="rubrik">Unterlagen</p>
      ${dok?.length ? h`
        <div class="liste">
          ${dok.map((x) => h`
            <button class="zeile" data-tun="d-oeffnen" data-id="${x.id}" data-titel="${x.titel}">
              <span class="${lagenklasse(x.seiten)}" aria-hidden="true"></span>
              <span class="inhalt">
                <span class="name">${x.titel}</span>
                <span class="unter klein leise"><span class="zahl">${zahl(x.seiten)}</span> Seiten · ${seitFrist(x.erstellt_am)}</span>
              </span>
              ${PFEIL}
            </button>`)}
        </div>` : h`
        <div class="liste"><div class="zeile"><span class="inhalt">
          <span class="unter neben">Noch nichts hinterlegt. Ohne Unterlage gibt es nichts abzufragen.</span>
        </span></div></div>`}
      <button class="knopf knopf--still knopf--breit abstand-oben" data-tun="d-neu">
        Unterlage hinzufügen
      </button>
      <p class="klein leiser fussnote">
        Aus PDFs wird der Text auf diesem Gerät gelesen; gespeichert wird nur der Text.
        Im Tarif ${grenzeDok === 1 ? 'Basic ist eine Unterlage' : 'Premium sind 20 Unterlagen'} über alle Prüfungen hinweg möglich.
      </p>
    </div>

    ${jeFokus.size ? h`
      <div class="gruppe">
        <p class="rubrik">Bisher geübt</p>
        <div class="liste">
          ${[...jeFokus.values()].map((s) => h`
            <div class="zeile">
              <span class="inhalt">
                <span class="name">${fokusname(s.fokus)}</span>
                <span class="unter klein leise"><span class="zahl">${zahl(s.anzahl)}</span> Fragen · ${seitFrist(s.erstellt_am)}${
                  standtext(s.stand) ? ' · ' + standtext(s.stand) : ''}</span>
              </span>
            </div>`)}
        </div>
      </div>` : roh('')}

    <div class="gruppe">
      <div class="liste">
        <button class="zeile" data-tun="p-bearbeiten">
          <span class="inhalt"><span class="name">Namen und Notiz ändern</span></span>${PFEIL}
        </button>
        <button class="zeile" data-tun="p-loeschen">
          <span class="inhalt"><span class="name warnend">Prüfung löschen</span>
          <span class="unter klein leise">Mit allen Unterlagen und Ergebnissen</span></span>
        </button>
      </div>
    </div>`;
}

aufTun('p-zurueck', () => zeigePruefungen());

aufTun('p-bearbeiten', async () => {
  const eingabe = await pruefungsblatt(OFFEN);
  if (!eingabe) return;
  const { error } = await pruefungen.umbenennen(OFFEN.id, eingabe.name, eingabe.notiz);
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

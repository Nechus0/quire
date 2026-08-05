/* =====================================================================
   Quire · Text und Auszeichnung

   Die wichtigste Datei der ganzen App, was Sicherheit angeht.

   Alles, was in die Seite geschrieben wird, geht durch `h` — ein
   Vorlagenliteral, das jeden eingesetzten Wert von sich aus maskiert.
   Der Unterschied zu einem `esc()`, das man von Hand aufruft, ist
   entscheidend: hier kann man das Maskieren nicht vergessen. Man muss
   es ausdrücklich abschalten (`roh`), und danach kann man im Code
   danach suchen.

   Das ist nötig, weil in dieser App zwei Arten von fremdem Text
   auftauchen: der Titel, den ein Nutzer eintippt, und der Text, den ein
   Sprachmodell erzeugt. Beides ist unvertraut.
   ===================================================================== */

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

/* Kennzeichnet bereits fertiges, selbst erzeugtes HTML. Jede Verwendung
   von `roh` ist eine bewusste Entscheidung und im Code auffindbar. */
class Roh {
  constructor(s) { this.s = String(s); }
  toString() { return this.s; }
}

/* Idempotent: `roh` auf etwas anzuwenden, das schon fertig ist, ändert
   nichts. Sonst müsste jede Aufrufstelle wissen, was sie bekommt. */
export const roh = (s) => (s instanceof Roh ? s : new Roh(s));

/* `h` gibt selbst ein Roh zurück. Nur so lassen sich Vorlagen
   verschachteln, ohne dass die innere ein zweites Mal maskiert wird —
   der Fehler, der solchen Bausteinen sonst regelmäßig passiert.
   Beim Zuweisen an innerHTML greift toString(). */
export function h(teile, ...werte) {
  let aus = teile[0];
  for (let i = 0; i < werte.length; i++) {
    const w = werte[i];
    aus += (w instanceof Roh ? w.s
         : Array.isArray(w) ? w.map((x) => (x instanceof Roh ? x.s : esc(x))).join('')
         : esc(w));
    aus += teile[i + 1];
  }
  return new Roh(aus);
}

/* ---------------------------------------------------------------------
   Zahlen und Zeiten
   --------------------------------------------------------------------- */

export const zahl = (n) => new Intl.NumberFormat('de-DE').format(n ?? 0);

export const prozent = (a, b) => (b ? Math.round((a / b) * 100) : 0);

export function mmss(sekunden) {
  const s = Math.max(0, Math.round(sekunden));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export const datum = (iso) => iso
  ? new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })
  : '–';

export function seitFrist(iso) {
  if (!iso) return '';
  const tage = Math.round((Date.now() - new Date(iso).getTime()) / 86400000);
  if (tage === 0) return 'heute';
  if (tage === 1) return 'gestern';
  if (tage < 7)   return `vor ${tage} Tagen`;
  return datum(iso);
}

/* Ein Strich je zwanzig Seiten, höchstens zehn — die Lagenmarke.
   Die Zahl steckt in der Klasse, nicht in einem style-Attribut: die
   Content-Security-Policy verbietet Inline-CSS. */
export const lagenklasse = (seiten) =>
  `lagenmarke lagenmarke--${Math.min(10, Math.max(1, Math.ceil((seiten || 1) / 20)))}`;

export const fokusname = (f) => ({
  detailwissen:     'Detailwissen',
  textverstaendnis: 'Textverständnis',
  zusammenhaenge:   'Zusammenhänge',
  gemischt:         'Gemischt',
}[f] ?? f);

/* Eine Vorschau in der Sprache der Sache, nicht in Systemvokabular. */
export const standtext = (s) => ({
  wartet:      'In der Warteschlange',
  laeuft:      'Wird erstellt',
  fertig:      '',
  gescheitert: 'Nicht zustande gekommen',
}[s] ?? '');

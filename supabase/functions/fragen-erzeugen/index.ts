/* =====================================================================
   Quire · fragen-erzeugen

   Der einzige Ort, der den Modellschlüssel kennt, und die einzige Stelle,
   die in public.frage schreiben darf.

   Reihenfolge, und jeder Schritt hat einen Grund:

     1. JWT prüfen             (Supabase, vor diesem Code, verify_jwt)
     2. Nutzer AUS DEM JWT     nie aus dem Anfragekörper
     3. Eingaben streng prüfen unbekannte Felder fliegen raus
     4. bestellen()            atomar: Rate-Limit, Tarif, Eigentum,
                               Höchstzahl, Satz anlegen, Verbrauch buchen
     5. Text laden und kürzen  nur Seiten des Bestellers
     6. Modell rufen           System und Nutzertext getrennt
     7. Antwort NOCHMAL prüfen die Modellausgabe gilt als unvertraut
     8. schreiben              service_role, Besitzer aus dem JWT
   ===================================================================== */

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { fragenErzeugen, type Fokus, type RohFrage } from './modell.ts';

const FOKUSSE: Fokus[] = [
  'detailwissen', 'textverstaendnis', 'zusammenhaenge', 'gemischt',
];

/* Zeichenbudget für den Korpus. Rund 250 000 Zeichen entsprechen etwa
   60 000 Tokens — reichlich für Gemini Flash und weit unter jedem
   Minutenkontingent. Ist mehr Text da, wird gleichmäßig ausgedünnt statt
   vorne abgeschnitten: sonst kämen alle Fragen aus den ersten Kapiteln. */
const KORPUS_ZEICHEN = 250_000;

/* ---------------------------------------------------------------------
   Herkunft: niemals '*'. Eine Function mit Anmeldung und Wildcard-CORS
   lässt sich von jeder fremden Seite aus im Namen des angemeldeten
   Nutzers aufrufen.
   --------------------------------------------------------------------- */

function erlaubteHerkuenfte(): string[] {
  return (Deno.env.get('ERLAUBTE_HERKUNFT') ?? 'http://localhost:8788')
    .split(',').map((h) => h.trim()).filter(Boolean);
}

function kopfzeilen(herkunft: string | null): Record<string, string> {
  const erlaubt = erlaubteHerkuenfte();
  const treffer = herkunft && erlaubt.includes(herkunft) ? herkunft : erlaubt[0];
  return {
    'access-control-allow-origin': treffer,
    'access-control-allow-headers': 'authorization, content-type, apikey',
    'access-control-allow-methods': 'POST, OPTIONS',
    'vary': 'origin',
    'content-type': 'application/json; charset=utf-8',
  };
}

function raus(status: number, koerper: unknown, herkunft: string | null): Response {
  return new Response(JSON.stringify(koerper), {
    status, headers: kopfzeilen(herkunft),
  });
}

/* ---------------------------------------------------------------------
   Eingabeprüfung. Was hier nicht durchkommt, erreicht nichts.
   --------------------------------------------------------------------- */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

interface Bestellung { quellen: string[]; fokus: Fokus; anzahl: number }

function bestellungLesen(roh: unknown): Bestellung | string {
  if (typeof roh !== 'object' || roh === null) return 'Ungültige Anfrage.';
  const b = roh as Record<string, unknown>;

  if (!Array.isArray(b.quellen)) return 'Keine Unterlagen angegeben.';
  if (b.quellen.length < 1 || b.quellen.length > 20) return 'Zwischen einer und zwanzig Unterlagen.';
  const quellen = b.quellen.map(String);
  if (!quellen.every((q) => UUID.test(q))) return 'Ungültige Kennung einer Unterlage.';
  if (new Set(quellen).size !== quellen.length) return 'Eine Unterlage ist doppelt angegeben.';

  if (typeof b.fokus !== 'string' || !FOKUSSE.includes(b.fokus as Fokus)) {
    return 'Unbekannter Schwerpunkt.';
  }

  const anzahl = Number(b.anzahl);
  if (!Number.isInteger(anzahl) || anzahl < 5 || anzahl > 200) {
    return 'Die Anzahl liegt zwischen 5 und 200.';
  }

  return { quellen, fokus: b.fokus as Fokus, anzahl };
}

/* ---------------------------------------------------------------------
   Die Modellausgabe ist unvertraute Eingabe. Sie kommt zwar durch ein
   Schema, aber ein Schema prüft Typen, nicht Sinn — und schon gar nicht,
   ob jemand über das Lernmaterial etwas eingeschleust hat.
   --------------------------------------------------------------------- */

interface Belegstelle { dokument: string; seite: number }

interface FertigeFrage {
  frage: string; optionen: string[]; loesung: number;
  erlaeuterung: string; beleg: Belegstelle | null;
}

function fragenPruefen(roh: RohFrage[], belege: Belegstelle[]): FertigeFrage[] {
  const sauber = (s: unknown, max: number): string =>
    String(s ?? '')
      .replace(/[\u0000-\u001f\u007f]/g, ' ')   // Steuerzeichen
      // Zeichen neutralisieren statt Tags entfernen: /<[^>]*>/ verlangt ein
      // schliessendes >, ein angefangenes `<img src=x onerror=` ueberlebt
      // den Ausdruck also unveraendert.
      .replace(/[<>]/g, ' ')
      .trim()
      .slice(0, max);

  const fertig: FertigeFrage[] = [];

  for (const f of roh ?? []) {
    const frage = sauber(f?.frage, 2000);
    if (frage.length < 8) continue;

    if (!Array.isArray(f?.optionen) || f.optionen.length !== 4) continue;
    const optionen = f.optionen.map((o) => sauber(o, 500));
    if (optionen.some((o) => o.length === 0)) continue;
    if (new Set(optionen).size !== 4) continue;      // vier gleiche Antworten sind keine Frage

    const loesung = Number(f?.loesung);
    if (!Number.isInteger(loesung) || loesung < 0 || loesung > 3) continue;

    const nr = Number(f?.beleg);
    const beleg = Number.isInteger(nr) && nr >= 1 && nr <= belege.length
      ? belege[nr - 1] : null;

    fertig.push({ frage, optionen, loesung, erlaeuterung: sauber(f?.erlaeuterung, 3000), beleg });
  }
  return fertig;
}

/* ------------------------------------------------------------------- */

Deno.serve(async (anfrage: Request) => {
  const herkunft = anfrage.headers.get('origin');

  if (anfrage.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: kopfzeilen(herkunft) });
  }
  if (anfrage.method !== 'POST') {
    return raus(405, { fehler: 'Nur POST.' }, herkunft);
  }

  const geheim = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const url    = Deno.env.get('SUPABASE_URL');
  if (!geheim || !url) return raus(500, { fehler: 'Nicht eingerichtet.' }, herkunft);

  /* --- 2. Nutzer aus dem JWT, nicht aus dem Körper --- */

  const kopf = anfrage.headers.get('authorization') ?? '';
  const jwt  = kopf.startsWith('Bearer ') ? kopf.slice(7) : '';
  if (!jwt) return raus(401, { fehler: 'Nicht angemeldet.' }, herkunft);

  const dienst = createClient(url, geheim, { auth: { persistSession: false } });

  const { data: { user }, error: authFehler } = await dienst.auth.getUser(jwt);
  if (authFehler || !user) return raus(401, { fehler: 'Nicht angemeldet.' }, herkunft);

  // E-Mail-Bestätigung ist Pflicht: sonst legt jemand hundert Konten mit
  // erfundenen Adressen an und verbrennt das Kontingent.
  if (!user.email_confirmed_at) {
    return raus(403, {
      fehler: 'Bestätige zuerst deine E-Mail-Adresse. Wir haben dir einen Link geschickt.',
    }, herkunft);
  }

  /* --- 3. Eingaben --- */

  let koerper: unknown;
  try { koerper = await anfrage.json(); }
  catch { return raus(400, { fehler: 'Ungültige Anfrage.' }, herkunft); }

  const gelesen = bestellungLesen(koerper);
  if (typeof gelesen === 'string') return raus(400, { fehler: gelesen }, herkunft);
  const { quellen, fokus, anzahl } = gelesen;

  /* --- 4. Bestellen: alles in einer Datenbankanweisung --- */

  const { data: bestellt, error: bestellFehler } = await dienst
    .rpc('satz_bestellen', {
      p_nutzer: user.id, p_quellen: quellen, p_fokus: fokus, p_wunsch: anzahl,
    });

  if (bestellFehler) {
    console.error('bestellen', bestellFehler);
    return raus(500, { fehler: 'Der Satz konnte nicht angelegt werden.' }, herkunft);
  }

  const bestellung = Array.isArray(bestellt) ? bestellt[0] : bestellt;
  if (!bestellung?.erlaubt) {
    return raus(429, { fehler: bestellung?.grund ?? 'Nicht möglich.' }, herkunft);
  }

  const satzId    = bestellung.satz as string;
  const echteZahl = bestellung.anzahl as number;   // vom Server gedeckelt

  /* --- 5. Text laden. Nur Seiten des Bestellers: die Eigentumsprüfung
         ist in satz_bestellen bereits erfolgt, hier zählt sie noch
         einmal, weil ein zweiter Riegel nichts kostet. --- */

  try {
    const { data: seiten, error: seitenFehler } = await dienst
      .from('dokumentseite')
      .select('seite, text, dokument!inner(id, titel, besitzer)')
      .in('dokument', quellen)
      .eq('dokument.besitzer', user.id)
      .order('dokument', { ascending: true })
      .order('seite',    { ascending: true })
      .limit(4000);

    if (seitenFehler) throw seitenFehler;

    const brauchbar = (seiten ?? []).filter((s) => (s.text ?? '').length >= 400);
    if (!brauchbar.length) throw new Error('kein_text');

    // Gleichmäßig ausdünnen, statt vorne abzuschneiden.
    const gesamt = brauchbar.reduce((n, s) => n + s.text.length, 0);
    const schritt = gesamt > KORPUS_ZEICHEN
      ? Math.ceil(gesamt / KORPUS_ZEICHEN) : 1;
    const auswahl = brauchbar.filter((_, i) => i % schritt === 0);

    const flach = (t: string) => String(t).replace(/[<>"]/g, ' ');
    const belege: Belegstelle[] = [];
    const teile: string[] = [];
    for (const s of auswahl) {
      const dok = s.dokument as unknown as { id: string; titel: string };
      belege.push({ dokument: dok.id, seite: s.seite });
      // Die Abschnittsgrenze muss halten. Enthaelt eine Unterlage woertlich
      // `</abschnitt>` — in weisser Schrift auf weissem Grund unsichtbar,
      // fuer die Textgewinnung aber lesbar —, spraeche der Rest das Modell
      // sonst ausserhalb der Umrandung an.
      teile.push(
        `<abschnitt nr="${belege.length}" quelle="${flach(dok.titel)}" seite="${s.seite}">\n` +
        `${flach(s.text)}\n</abschnitt>`,
      );
    }

    /* --- 6. Modell --- */

    const antwort = await fragenErzeugen(teile.join('\n\n'), echteZahl, fokus);

    /* --- 7. Prüfen --- */

    const gepruefte = fragenPruefen(antwort.fragen, belege).slice(0, echteZahl);
    if (gepruefte.length < 3) throw new Error('zu_wenig_brauchbar');

    /* --- 8. Schreiben --- */

    const { error: schreibFehler } = await dienst.from('frage').insert(
      gepruefte.map((f, i) => ({
        satz: satzId,
        nr: i + 1,
        frage: f.frage,
        optionen: f.optionen,
        loesung: f.loesung,
        erlaeuterung: f.erlaeuterung,
        beleg_dokument: f.beleg?.dokument ?? null,
        beleg_seite:    f.beleg?.seite ?? null,
      })),
    );
    if (schreibFehler) throw schreibFehler;

    await dienst.from('satz').update({
      stand: 'fertig', anzahl: gepruefte.length, fertig_am: new Date().toISOString(),
    }).eq('id', satzId);

    await dienst.rpc('verbrauch_buchen', {
      p_nutzer: user.id,
      p_fragen: gepruefte.length,
      p_ein: antwort.tokens_ein,
      p_aus: antwort.tokens_aus,
    });

    return raus(200, { satz: satzId, fragen: gepruefte.length }, herkunft);

  } catch (fehler) {
    console.error('erzeugen', fehler);

    const kennung = fehler instanceof Error ? fehler.message : '';
    const text = kennung === 'kein_text'
      ? 'In diesen Unterlagen steht zu wenig Text.'
      : kennung === 'anbieter_kontingent'
      ? 'Das Kontingent beim Modellanbieter ist gerade erschöpft. Versuch es in ein paar Minuten noch einmal.'
      : kennung === 'kein_schluessel'
      ? 'Die Fragenerzeugung ist noch nicht eingerichtet.'
      : 'Die Fragen konnten nicht erzeugt werden. Der Satz wurde nicht angelegt.';

    await dienst.from('satz')
      .update({ stand: 'gescheitert', fehlertext: text })
      .eq('id', satzId);

    return raus(502, { fehler: text, satz: satzId }, herkunft);
  }
});

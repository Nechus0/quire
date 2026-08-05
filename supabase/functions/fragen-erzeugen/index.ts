/* =====================================================================
   Quire · fragen-erzeugen

   Der einzige Ort, der den Modellschlüssel kennt, und die einzige Stelle,
   die in public.frage schreiben darf.

   Diese Function antwortet SOFORT und arbeitet dann weiter. Der Grund
   ist nicht Bequemlichkeit: eine Anfrage, die eine Minute offen steht,
   hält den Browser fest, überlebt keinen Wechsel in eine andere App und
   scheitert am ersten schlechten Mobilfunkmast. Der Satz ist ein Auftrag,
   kein Aufruf.

     1. JWT prüfen             (Supabase, vor diesem Code, verify_jwt)
     2. Nutzer AUS DEM JWT     nie aus dem Anfragekörper
     3. Eingaben streng prüfen unbekannte Felder fliegen raus
     4. bestellen()            atomar: Rate-Limit, Tarif, Eigentum,
                               Höchstzahl, Satz anlegen, Verbrauch buchen
     5. 202 zurück             mit der Satznummer
     ---- ab hier im Hintergrund, EdgeRuntime.waitUntil ----
     6. Text laden             nur Seiten des Bestellers
     7. motor.satzErzeugen     Blöcke, Stapel, Prüfung, Entdopplung
     8. schreiben              service_role, Besitzer aus dem JWT
     9. Push                   „fertig", ohne den Inhalt zu verraten

   Was hier NICHT steht: wie das Modell heißt, wie viele Aufrufe ein Satz
   braucht, wie der Text zerlegt wird. Das ist motor.ts und modell.ts.
   ===================================================================== */

import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import type { Fokus } from './modell.ts';
import { satzErzeugen, type Seite } from './motor.ts';
import { melden as pushMelden } from './push.ts';

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

const FOKUSSE: Fokus[] = [
  'detailwissen', 'textverstaendnis', 'zusammenhaenge', 'gemischt',
];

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

/* Obergrenze für einen einzelnen Satz. Nicht die Datenbank setzt sie,
   sondern die Wanduhr von Supabase: 150 s im kostenlosen Plan, und die
   gilt auch für die Nacharbeit hinter waitUntil. Vierzig Fragen sind
   vier Stapel, eine Welle, rund 30 s. Sie sind zugleich die Länge, die
   als Lerneinheit noch sinnvoll ist — wer 200 Fragen am Stück
   durchklickt, lernt in der zweiten Hälfte nichts mehr. Größere Mengen
   entstehen über mehrere Sätze, nicht über einen längeren. */
const FRAGEN_JE_SATZ_MAX = 40;

interface Bestellung { pruefung: string; fokus: Fokus; anzahl: number }

/* Der Client nennt nur noch die Prüfung. Welche Dokumente verwendet
   werden, entscheidet die Datenbank — es gibt also keine Dokumentliste
   mehr, die sich unterschieben ließe. */
function bestellungLesen(roh: unknown): Bestellung | string {
  if (typeof roh !== 'object' || roh === null) return 'Ungültige Anfrage.';
  const b = roh as Record<string, unknown>;

  const pruefung = String(b.pruefung ?? '');
  if (!UUID.test(pruefung)) return 'Keine Prüfung angegeben.';

  if (typeof b.fokus !== 'string' || !FOKUSSE.includes(b.fokus as Fokus)) {
    return 'Unbekannter Schwerpunkt.';
  }

  const anzahl = Number(b.anzahl);
  if (!Number.isInteger(anzahl) || anzahl < 5 || anzahl > FRAGEN_JE_SATZ_MAX) {
    return `Die Anzahl liegt zwischen 5 und ${FRAGEN_JE_SATZ_MAX}.`;
  }

  return { pruefung, fokus: b.fokus as Fokus, anzahl };
}

/* Techniknamen bleiben im Log, der Nutzer bekommt einen Satz, aus dem
   hervorgeht, ob er etwas tun kann oder warten muss. */
const KLARTEXT: Record<string, string> = {
  kein_text:              'In diesen Unterlagen steht zu wenig Text.',
  kein_schluessel:        'Die Fragenerzeugung ist noch nicht eingerichtet.',
  anbieter_kontingent:    'Das Kontingent beim Modellanbieter ist gerade erschöpft. Versuch es in ein paar Minuten noch einmal.',
  anbieter_ueberlastet:   'Der Modellanbieter ist gerade überlastet. Versuch es in ein paar Minuten noch einmal.',
  anbieter_frist:         'Die Erzeugung hat zu lange gedauert. Versuch es mit weniger Fragen noch einmal.',
  anbieter_abgeschnitten: 'Die Antwort war zu lang. Versuch es mit weniger Fragen noch einmal.',
  zu_wenig_brauchbar:     'Aus diesen Unterlagen ließen sich zu wenige tragfähige Fragen bilden.',
  anbieter_netz:          'Der Modellanbieter war nicht erreichbar. Versuch es gleich noch einmal.',
  anbieter_fehler:        'Die Fragenerzeugung ist gerade gestört. Wir sehen uns das an.',
  anbieter_leer:          'Der Modellanbieter hat nichts geliefert. Versuch es noch einmal.',
  anbieter_unlesbar:      'Die Antwort des Modells war unbrauchbar. Versuch es noch einmal.',
};

/* ---------------------------------------------------------------------
   Die Nacharbeit

   Läuft nach der Antwort. Sie darf nicht werfen: eine unbehandelte
   Ablehnung hinter waitUntil beendet den Worker, und der Satz bliebe
   für immer auf „läuft" stehen.
   --------------------------------------------------------------------- */

async function arbeiten(
  dienst: SupabaseClient,
  nutzer: string, satzId: string, quellen: string[],
  fokus: Fokus, echteZahl: number, pruefungsname: string,
): Promise<void> {
  const begonnen = Date.now();
  try {
    await dienst.from('satz').update({ stand: 'laeuft', fortschritt: 0 }).eq('id', satzId);

    const { data: roh, error: seitenFehler } = await dienst
      .from('dokumentseite')
      .select('seite, text, dokument!inner(id, titel, besitzer)')
      .in('dokument', quellen)
      .eq('dokument.besitzer', nutzer)      // zweiter Riegel, kostet nichts
      .order('dokument', { ascending: true })
      .order('seite',    { ascending: true })
      .limit(4000);

    if (seitenFehler) throw seitenFehler;

    const seiten: Seite[] = (roh ?? []).map((s) => {
      const dok = s.dokument as unknown as { id: string; titel: string };
      return { dokument: dok.id, titel: dok.titel, seite: s.seite, text: s.text ?? '' };
    });

    /* Der Fortschritt ist eine Anzeige, kein Zustand: geht eine dieser
       Aktualisierungen verloren, ändert das am Ergebnis nichts. Deshalb
       ohne await und mit verschlucktem Fehler. */
    const ergebnis = await satzErzeugen(seiten, echteZahl, fokus, (fertig, gesamt) => {
      dienst.from('satz')
        .update({ fortschritt: Math.round((fertig / gesamt) * 100) })
        .eq('id', satzId)
        .then(() => {}, () => {});
    });

    if (ergebnis.fragen.length < 3) throw new Error('zu_wenig_brauchbar');

    const { error: schreibFehler } = await dienst.from('frage').insert(
      ergebnis.fragen.map((f, i) => ({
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
      stand: 'fertig',
      geliefert: ergebnis.fragen.length,
      fortschritt: 100,
      fertig_am: new Date().toISOString(),
    }).eq('id', satzId);

    // Denk-Tokens werden wie Ausgabe abgerechnet, also gehören sie in
    // dieselbe Spalte. Wer sie getrennt buchte, unterschätzte die Kosten.
    await dienst.rpc('verbrauch_buchen', {
      p_nutzer: nutzer,
      p_fragen: ergebnis.fragen.length,
      p_ein: ergebnis.tokens_ein,
      p_aus: ergebnis.tokens_aus + ergebnis.tokens_denk,
    });

    console.log('satz', JSON.stringify({
      satz: satzId, fokus, bestellt: echteZahl,
      geliefert: ergebnis.fragen.length,
      seiten_gesamt: seiten.length,
      stapel: `${ergebnis.stapel_ok}/${ergebnis.stapel}`,
      ein: ergebnis.tokens_ein, aus: ergebnis.tokens_aus, denk: ergebnis.tokens_denk,
      ms: Date.now() - begonnen,
      fehler: ergebnis.fehler,
    }));

    /* Im Text steht nichts über den Inhalt. Eine Push-Meldung liegt beim
       Vermittler zwischengespeichert und erscheint auf einem gesperrten
       Bildschirm — das Fach reicht, das Thema nicht. */
    await pushMelden(dienst, nutzer, {
      titel: 'Fragensatz fertig',
      text: `${pruefungsname}: ${ergebnis.fragen.length} Fragen warten.`,
      satz: satzId,
    });

  } catch (fehler) {
    console.error('erzeugen', satzId, fehler);

    const kennung = fehler instanceof Error ? fehler.message : '';
    const text = KLARTEXT[kennung]
      ?? 'Die Fragen konnten nicht erzeugt werden. Der Satz wurde nicht angelegt.';

    /* Zwei Felder, zwei Leser. `fehlertext` sagt dem Nutzer, ob er etwas
       tun kann. `diagnose` sagt dem Betreiber, was tatsächlich passiert
       ist — und ist für den Client nicht lesbar, weil Fremdmeldungen
       gern Kontingentstände und Textausschnitte mitbringen. */
    const detail = (fehler as { detail?: string })?.detail
      ?? (fehler instanceof Error ? `${fehler.name}: ${fehler.message}` : String(fehler));

    await dienst.from('satz')
      .update({
        stand: 'gescheitert', fehlertext: text, fortschritt: 0,
        diagnose: `${kennung || 'unbekannt'} | ${String(detail).slice(0, 900)}`,
      })
      .eq('id', satzId)
      .then(() => {}, () => {});

    await pushMelden(dienst, nutzer, {
      titel: 'Fragensatz nicht zustande gekommen',
      text, satz: satzId,
    }).catch(() => {});
  }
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
  const { pruefung, fokus, anzahl } = gelesen;

  /* --- 4. Bestellen: alles in einer Datenbankanweisung --- */

  const { data: bestellt, error: bestellFehler } = await dienst
    .rpc('satz_bestellen', {
      p_nutzer: user.id, p_pruefung: pruefung, p_fokus: fokus, p_wunsch: anzahl,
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
  const echteZahl = Math.min(bestellung.anzahl as number, FRAGEN_JE_SATZ_MAX);
  const quellen   = (bestellung.quellen ?? []) as string[];

  const { data: p } = await dienst
    .from('pruefung').select('name').eq('id', pruefung).single();

  /* --- 5. Sofort antworten, dann arbeiten --- */

  EdgeRuntime.waitUntil(
    arbeiten(dienst, user.id, satzId, quellen, fokus, echteZahl, p?.name ?? 'Prüfung'),
  );

  return raus(202, { satz: satzId, anzahl: echteZahl }, herkunft);
});

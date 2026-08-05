/* =====================================================================
   Quire · Push

   Eine Meldung an das Gerät, wenn der Fragensatz fertig ist. Das ist der
   einzige Zweck; Quire schickt nichts anderes.

   Was hier NICHT hineingehört: Inhalte. Der Text einer Push-Meldung
   liegt beim Vermittler (Apple, Google, Mozilla) zwischengespeichert und
   erscheint auf einem gesperrten Bildschirm. Also steht darin nur, DASS
   etwas fertig ist — nie, worum es ging.

   Grenzen, die man kennen muss:

   · Auf dem iPhone gibt es Push nur, wenn die Seite über „Zum
     Home-Bildschirm" installiert wurde. In Safari als Reiter lässt Apple
     keine Benachrichtigungen zu. Das ist eine Entscheidung von Apple,
     kein Fehler dieser App.
   · Ein Endpunkt kann veralten. Antwortet der Vermittler mit 404 oder
     410, ist das Gerät weg — die Zeile wird gelöscht, nicht wiederholt.
   ===================================================================== */

import * as webpush from 'jsr:@negrel/webpush@0.5.0';
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';

interface Geraet {
  id: string;
  endpunkt: string;
  p256dh: string;
  geheim: string;
}

/* Der Server wird einmal je Worker gebaut, nicht je Meldung: der
   Schlüsselimport ist Kryptographie und kostet Zeit. */
let server: webpush.ApplicationServer | null = null;

async function anwendungsserver(
  dienst: SupabaseClient,
): Promise<webpush.ApplicationServer | null> {
  if (server) return server;

  /* Der private Schlüssel liegt in `abrechnung` — einem Schema, das
     PostgREST nicht ausliefert und in dem keine einzige Richtlinie
     Lesen erlaubt. Nur die service_role dieser Function kommt heran.
     Eine Function-Secret wäre noch eine Spur besser, weil sie in keinem
     Datenbank-Abzug steht; der Unterschied ist klein, aber er ist da. */
  const { data, error } = await dienst.rpc('vapid_holen');
  if (error || !data?.privateKey) {
    console.error('vapid', error ?? 'kein Schlüssel');
    return null;
  }

  const schluessel = await webpush.importVapidKeys(
    { publicKey: data.publicKey, privateKey: data.privateKey },
    { extractable: false },
  );

  server = await webpush.ApplicationServer.new({
    contactInformation: `mailto:${Deno.env.get('PUSH_KONTAKT') ?? 'post@quire.app'}`,
    vapidKeys: schluessel,
  });
  return server;
}

export async function melden(
  dienst: SupabaseClient, nutzer: string, nachricht: unknown,
): Promise<void> {
  const { data: geraete } = await dienst
    .from('pushgeraet')
    .select('id, endpunkt, p256dh, geheim')
    .eq('besitzer', nutzer);

  if (!geraete?.length) return;

  const srv = await anwendungsserver(dienst);
  if (!srv) return;

  await Promise.allSettled((geraete as Geraet[]).map(async (g) => {
    try {
      const empfaenger = srv.subscribe({
        endpoint: g.endpunkt,
        keys: { p256dh: g.p256dh, auth: g.geheim },
      });
      await empfaenger.pushTextMessage(JSON.stringify(nachricht), {});
      await dienst.from('pushgeraet')
        .update({ zuletzt_ok: new Date().toISOString() }).eq('id', g.id);
    } catch (e) {
      const text = String((e as Error)?.message ?? e);
      // 404/410 heißt: dieses Gerät gibt es nicht mehr. Aufräumen statt
      // bis in alle Ewigkeit dagegen zu klopfen.
      if (/40[49]/.test(text) || /gone|not found/i.test(text)) {
        await dienst.from('pushgeraet').delete().eq('id', g.id);
      } else {
        console.error('push', text.slice(0, 200));
      }
    }
  }));
}

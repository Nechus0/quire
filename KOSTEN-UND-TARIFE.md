# Quire · Was ein Fragensatz kostet, und was daraus für Tarife folgt

Stand 5. August 2026. Alle Tokenzahlen in diesem Dokument sind gemessen,
nicht geschätzt — sie stammen aus `abrechnung.verbrauch`, das die
Edge Function nach jedem Satz mit den Werten aus `usageMetadata`
fortschreibt.

---

## 1. Die Messung

Zwei Testprüfungen im Konto `kosten@quire.test`:

| | Unterlagen | Seiten | Zeichen |
|---|---|---|---|
| Messung klein | 1 | 1 | 1 305 |
| Messung groß | 10 | 1 500 | 1 702 782 |

Gemessene Läufe:

| Lauf | Fragen bestellt | geliefert | Dauer | Eingabe-Tokens | Ausgabe-Tokens |
|---|---|---|---|---|---|
| klein, 1 Seite | 5 | 5 | 6,8 s | ~1 000 | ~750 |
| groß, 1 500 Seiten | 10 | 10 | 12,0 s | 8 475 | 1 520 |
| groß, 1 500 Seiten | 20 | 20 | 7,6 s | 16 956 | 3 038 |
| groß, 1 500 Seiten | 40 | 39 | 12,0 s | 33 900 | 6 080 |

**Die wichtigste Beobachtung: die Dauer hängt nicht an der Menge der
Unterlagen.** Ein Dokument mit einer Seite und zehn Dokumente mit
zusammen 1 500 Seiten liegen beide bei rund zehn Sekunden. Das ist kein
Zufall, sondern die Bauart: der Motor liest nie den ganzen Korpus,
sondern zieht eine gleichmäßige Stichprobe von rund zweieinhalb
Abschnitten je Frage. Was die Dauer bestimmt, ist die Zahl der Fragen —
und auch die nur in Stufen, weil je zehn Fragen ein eigener Aufruf ist
und vier davon nebeneinander laufen.

Daraus die Formel, die auf 0,3 % genau passt:

```
Stapel        k = ceil(Fragen / 10)
Abschnitte    A = 2,5 × Fragen        (begrenzt durch vorhandene Seiten)

Eingabe-Tokens  =  k × 700  +  A × Tokens_je_Seite
Ausgabe-Tokens  =  152 × Fragen
```

`700` ist der Systemauftrag, der in jedem Aufruf mitläuft. `152` ist die
gemessene Größe einer fertigen Frage mit vier Optionen und Erläuterung
auf Deutsch.

Meine Testseiten haben 1 135 Zeichen. Eine echte, dicht gesetzte
Skriptseite hat eher 2 200 — das sind rund **600 Tokens je Seite**. Mit
diesem konservativen Wert rechne ich weiter.

---

## 2. Das Modell und sein Preis

Zwei Dinge waren beim Nachrechnen unangenehm zu entdecken:

**`gemini-flash-latest` ist eine Preisfalle.** Der Alias zeigt inzwischen
auf Gemini 3.6 Flash: 1,50 $ je Million Eingabe-Tokens statt 0,25 $. Die
App lief also bis heute auf einem Modell, das das Sechsfache kostet, ohne
dass irgendwo eine Entscheidung dafür gefallen wäre. Das Modell ist jetzt
fest eingetragen.

**Die 2.5er-Reihe ist für neue Konten gesperrt.** `gemini-2.5-flash` und
`gemini-2.5-flash-lite` — die beiden günstigsten Modelle in jeder
öffentlichen Preistabelle — antworten mit
`404 … no longer available to new users`. Sie stehen zwar noch in der
Modellliste, lassen sich aber nicht mehr aufrufen. Das war die Ursache
des Fehlschlags, den du vorhin gesehen hättest.

Was übrig bleibt und tatsächlich funktioniert:

| Modell | Eingabe $/M | Ausgabe $/M | 40-Fragen-Satz |
|---|---|---|---|
| **Gemini 3.1 Flash-Lite** | **0,25** | **1,50** | **0,025 $** |
| Gemini 3.5 Flash-Lite | 0,30 | 2,50 | 0,034 $ |
| Gemini 3.6 Flash | 1,50 | 7,50 | 0,140 $ |

Quire läuft auf 3.1 Flash-Lite. Der Wechsel auf ein anderes Modell ist
eine Umgebungsvariable (`GEMINI_MODELL`), keine Codeänderung.

---

## 3. Kosten je Fragensatz

Bei 600 Tokens je Seite, 3.1 Flash-Lite, Kurs 1 $ = 0,867 €:

| Fragen | Aufrufe | Eingabe | Ausgabe | Kosten $ | Kosten € |
|---|---|---|---|---|---|
| 10 | 1 | 15 700 | 1 520 | 0,0062 | 0,54 ct |
| 20 | 2 | 31 400 | 3 040 | 0,0124 | 1,07 ct |
| 40 | 4 | 62 800 | 6 080 | 0,0248 | 2,15 ct |

**Rund 0,05 Cent je Frage.** Ein voller 40-Fragen-Satz kostet gut zwei
Cent, egal ob dahinter 50 oder 1 500 Seiten liegen.

Das ist der Punkt, an dem die Tarifgestaltung einfach wird: **die Menge
der hochgeladenen Seiten kostet fast nichts.** Speicher für Text ist
billig (eine 200-Seiten-Unterlage sind 440 KB), und der Korpus wird nie
vollständig an das Modell geschickt. Was Geld kostet, ist die Zahl der
erzeugten Fragen. Also sollten die Seiten großzügig und die Fragensätze
gedeckelt sein — nicht umgekehrt.

---

## 4. Vorschlag für die Tarife

Preise inklusive 19 % Umsatzsteuer, Zahlungsgebühr mit 0,25 € + 1,5 %
gerechnet (Stripe, EU-Karte).

### Frei — 0 €

| | |
|---|---|
| Prüfungen | 1 |
| Unterlagen | 1, bis 60 Seiten |
| Fragen je Satz | 20 |
| Fragensätze | **3 im Monat** |

Modellkosten bei Vollauslastung: **0,03 €**. Speicher: 0,13 MB.

Warum drei und nicht sechs: bei sechs Sätzen kostet ein aktiver
Gratis-Nutzer 6,48 ct im Monat, und bei 10.000 davon braucht es
**105 zahlende Abos**, um allein das zu decken. Bei drei Sätzen sind es
**68**. Ein Drittel weniger Aufwand bis zur schwarzen Null, für ein
Kontingent, das ohnehin nur zum Ausprobieren gedacht ist. Drei Sätze zu
20 Fragen sind 60 Fragen im Monat — genug, um die App zu beurteilen, zu
wenig für eine Klausurphase.

### Lernen — 4,99 € im Monat oder 39 € im Jahr

| | |
|---|---|
| Prüfungen | 5 |
| Unterlagen | 10, bis 250 Seiten je Unterlage |
| Fragen je Satz | 40 |
| Fragensätze | 60 im Monat (rund 2 am Tag) |

| | Vollauslastung | realistisch (20 Sätze) |
|---|---|---|
| Modellkosten | 1,29 € | 0,43 € |
| Netto nach Steuer und Gebühr | 3,04 € | 3,04 € |
| **Deckungsbeitrag** | **1,75 €** | **2,61 €** |

### Examen — 9,99 € im Monat oder 79 € im Jahr

| | |
|---|---|
| Prüfungen | 20 |
| Unterlagen | 40, bis **600 Seiten** je Unterlage — ganze Lehrbücher |
| Fragen je Satz | 40 |
| Fragensätze | 150 im Monat (rund 5 am Tag) |

| | Vollauslastung | realistisch (60 Sätze) |
|---|---|---|
| Modellkosten | 3,23 € | 1,29 € |
| Netto nach Steuer und Gebühr | 7,17 € | 7,17 € |
| **Deckungsbeitrag** | **3,94 €** | **5,88 €** |

150 Sätze zu 40 Fragen sind 6 000 Fragen im Monat. Wer die tatsächlich
durcharbeitet, sitzt zweieinhalb Stunden am Tag in der App — das ist die
Obergrenze dessen, was jemand in einer Examensphase schafft, und keine
Grenze, gegen die man versehentlich läuft.

### Warum monatlich und nicht täglich

Die Datenbank deckelt heute **je Tag** (`max_saetze_tag`). Das passt
schlecht zum Nutzungsmuster: Lernen ist schubweise. Wer am Samstag acht
Stunden durcharbeitet und Montag gar nicht, läuft gegen eine Grenze, die
über den Monat gerechnet großzügig wäre.

**Umgesetzt.** `tarifgrenzen()` liefert jetzt `max_saetze_monat`, und
`satz_bestellen()` prüft dagegen. Die Stundengrenze (fünf Sätze) bleibt
als Missbrauchsschutz unverändert — die gehört auf ein kurzes Fenster.

Die vollständige Rechnung mit Deckungsbeiträgen, Break-even und
Szenarien steht in `BUSINESSPLAN.md`.

---

## 5. Was sonst noch Geld kostet

| Posten | Kosten | Ab wann |
|---|---|---|
| Cloudflare Pages | 0 € | bleibt frei für statische Seiten |
| Supabase Free | 0 € | 500 MB Datenbank, 2 Projekte |
| Supabase Pro | 25 $ ≈ 21,68 €/Monat | ab rund 10 vollen Examen-Konten |
| Supabase Speicher darüber | 0,125 $/GB/Monat | ab 8 GB |
| Domain | ~12 € im Jahr | nötig für den Mailversand |
| Steuerberater | ~720 € im Jahr | ab dem ersten Umsatz |
| Rechtstexte | 300 € einmalig | vor dem Start |

**Der Speicher ist der Engpass, nicht die API.** Text ist billig, aber
600-Seiten-Bücher summieren sich:

| Tarif | Speicher je Konto | passt auf 8 GB |
|---|---|---|
| Frei | 0,1 MB | 65 000 Konten |
| Lernen | 5,2 MB | 1 560 Konten |
| **Examen** | **50,4 MB** | **163 Konten** |

Das ist kein Problem — 1 000 volle Examen-Konten kosten 4,47 € im Monat
an Zusatzspeicher —, aber es ist die Zahl, die man im Blick behalten
muss, nicht die Modellrechnung.

**Break-even:** rund 83 € Fixkosten im Monat sind mit **31 zahlenden
Jahresabos** gedeckt. Mit 10 000 Gratis-Nutzern werden daraus **68**.
Die vollständigen Szenarien stehen in `BUSINESSPLAN.md`.

---

## 6. Zwei Dinge, die vor dem ersten echten Nutzer erledigt sein müssen

**Der Gemini-Freitarif ist für fremde Daten nicht zulässig.** Googles
Bedingungen zu den Unpaid Services sagen ausdrücklich: keine sensiblen,
vertraulichen oder persönlichen Daten, und Menschen dürfen die Inhalte
zur Qualitätssicherung lesen. Für deine eigenen Tests ist das in
Ordnung. Sobald jemand anderes ein Skript hochlädt, ist es das nicht
mehr. Der bezahlte Tarif (Tier 1) hat diese Klausel nicht — dafür muss
im Google-Konto eine Zahlungsart hinterlegt sein. Die Preise oben sind
die des bezahlten Tarifs.

**Der Mailversand braucht eine eigene Domain.** Siehe den Abschnitt zur
Zustellbarkeit in `ANLEITUNG.md`.

---

## 7. Wenn sich der Preis ändert

Der Motor bucht Ein- und Ausgabe-Tokens je Konto und Tag mit. Die Kosten
lassen sich damit jederzeit gegen die tatsächliche Nutzung nachrechnen,
statt gegen ein Modell aus diesem Dokument:

```sql
select tag,
       sum(saetze)                       as saetze,
       sum(fragen)                       as fragen,
       sum(tokens_ein)                   as ein,
       sum(tokens_aus)                   as aus,
       round((sum(tokens_ein) * 0.25 + sum(tokens_aus) * 1.50) / 1e6, 4)
                                         as dollar
  from abrechnung.verbrauch
 group by tag
 order by tag desc;
```

Steigt der Preis oder wird das Modell abgekündigt — was diese Woche
zweimal passiert ist —, ist der Wechsel eine Umgebungsvariable. Die
Alternative Anthropic ist in `modell.ts` bereits ausprogrammiert und
wartet nur auf `ANBIETER=anthropic`.

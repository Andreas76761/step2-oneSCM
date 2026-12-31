# ADR-133 Aufwandsvorschau für KI-Stapelaufträge

**Status:** akzeptiert, umgesetzt in Etappe 130 (erweitert ADR-124, ADR-129)

## Kontext
Vor dem Start einer Stapelübersetzung war nicht erkennbar, wie groß der Auftrag ist und was er beim KI-Dienst ungefähr kostet.

## Entscheidung
- Die Vorschauen der Kapitel- und FAQ-Stapelübersetzung liefern zusätzlich `estimate`: Zahl der KI-Aufrufe, Zeichen, geschätzte Eingabe- und Ausgabe-Token und – wenn `LLM_PRICE_INPUT_PER_MTOK`/`LLM_PRICE_OUTPUT_PER_MTOK` gesetzt sind (wie bei der KI-Nutzung) – geschätzte Kosten in `LLM_PRICE_CURRENCY`.
- **Faustregel:** ~4 Zeichen je Token, je Aufruf ein fester Anteil für Anweisungen und Begriffe (250 Token), Ausgabe ~1,2 × Eingabetext. Kapitel: übersetzbare Absätze der aktuellen Freigaben plus Titel; FAQ: je Eintrag Frage und Antwort. Bei externem Dienst ausgenommene Einträge mit personenbezogenen Daten zählen nicht mit.
- Die Oberfläche zeigt die Zeile „Aufwand: …“ in beiden Stapelkarten, ausdrücklich als Schätzung.

## Konsequenzen
- Größere Aufträge lassen sich vor dem Start einschätzen; die tatsächliche Nutzung steht weiter unter „KI-Nutzung“.

# 10. Offene Funktionen: Abgleich mit den oneSCM-Artefakten (Stand v0.132, 02.01.2027)

Abgeglichen wurden die zwölf oneSCM-Artefakte aus [docs/07](07-bestehende-artefakte.md). Vier davon wurden seit der ersten Auswertung geändert: Screenarchiv (23.10.), Ticket-Cockpit (v3.0, 19.10.), Releaseletter-Prüfer und Screenshot-Studio (18.10.). Grundlage ist der Stand der App v0.43.0 und des Arbeitsordners (`tools/handbuch-ordner`). Die Artefakte wurden nur gelesen.

Beispieldaten in DokuPress, im Screenarchiv (Belege) und im Screenshot-Studio sind **erfunden**. Personenbezogene Daten aus den Artefakten sind hier nicht übernommen.

- **Aufwand:** **S** ≤ 1 Tag · **M** 2–4 Tage · **L** ≥ 1 Woche
- **Empfehlung:** **übernehmen** · **optional** · **später** · **nein**

Alle Vorschläge gelten mit der Vorgabe „Daten bleiben lokal“. KI nur über einen lokalen bzw. selbst betriebenen Dienst, Prüfungen sonst regelbasiert.

## 10.1 Schon in der App (Grammatik, Stil, Übersetzung)

| Bereich | Vorhanden | Seit |
|---|---|---|
| Schreibstil, regelbasiert (Deutsch) | 17 Regeln:<br>• langer Satz, Passiv, Futur und Vergangenheit (Präsens-Pflicht)<br>• Füllwort, Umgangssprache, unklare Anweisung, Nominalstil, Unpersönlich<br>• doppeltes Wort, Zeichensetzung, Großschreibung<br>• Rechtschreibung (Fehlerliste), Abkürzung, Terminologie, Anrede Sie/du<br>• eigene Formulierungsregeln „vermeiden → ersetzen“ (= Negativliste)<br>Korrektur per Klick und für ganze Kapitel, Verlauf je Kapitel, Regelbibliotheken für mehrere Projekte | ADR-040, ADR-044 |
| Anleitungs-Check | zwölf Prüfpunkte als Muss/Soll mit Punkten, Warnhinweis-Schema (Signalwort, Gefahr, Folge, Vermeidung), Mindestwert als Freigabebedingung | ADR-051, ADR-083, ADR-092 |
| Kapitelanweisung | „wichtig“ und „nicht beschreiben“ mit Vorrang für Generator, KI und Check | ADR-096 |
| KI-Umformulierung | Beleg je Satz, Prüfung auf neue Zahlen und Datenschutz, Ton über Redaktionshinweis | ADR-013 |
| Terminologie | bevorzugt/vermeiden, Definition (Glossar), feste Übersetzung je Sprache, Begriffskandidaten aus Tickets | Grundfunktion, ADR-083 (F-12) |
| Übersetzung | 11 Zielsprachen (EN, FR, ES, IT, NL, PL, CS, PT, SK, KO, MS), KI-Übersetzung mit Satz-Zuordnung. Prüfungen:<br>• Zahlen, Struktur, Platzhalter, Formatierung<br>• Signalwörter, feste Begriffe<br>„veraltet“, sobald die deutsche Freigabe neuer ist; Freigabe je Sprache; FAQ-Übersetzungen; Übersetzungswünsche aus der Leseransicht | ADR-020, ADR-083 |
| Arbeitsordner | `GRAMMATIK.md` (Rechtschreibung, Zeichensetzung, Zahlen), `TONALITAET.md`, `SYNONYME.csv`, `FEHLERLISTE.csv`, Agent sprach-lektor, IV Translation mit Glossar, Übersetzungsspeicher (CSV) und Länderreview je Sprache | Etappe 27 ff. |

## 10.2 Grammatik – offen

| ID | Funktion | Herkunft | Stand in der App | Aufwand | Empfehlung |
|---|---|---|---|---|---|
| G-01 | **Hausregeln aus `GRAMMATIK.md` als Prüfregeln** – deutsche Anführungszeichen „…“ (G-Z1), Halbgeviertstrich mit Leerzeichen (G-Z2), Menüpfad mit › (G-Z3), kein Punkt nach Überschrift (G-Z4), Zahlen bis zwölf ausschreiben (G-N1), Tausenderpunkt/Dezimalkomma (G-N2), geschütztes Leerzeichen vor Einheit und % (G-N3), Datum TT.MM.JJJJ (G-N4), Zeitraum mit Halbgeviertstrich (G-N6), Produktname „oneSCM“ (G-R1) | Arbeitsordner, Wortliste Screenarchiv | nicht geprüft (nur im Arbeitsordner beschrieben) | M | **umgesetzt in Etappe 44 (ADR-097)** |
| G-02 | **Leerzeichen-Regeln:** mehrfache Leerzeichen, Leerzeichen vor Satzzeichen, wiederholte Satzzeichen, fehlendes Satzende | Releaseletter-Prüfer | teilweise (Zeichensetzung) | S | **war bereits vorhanden (Regel „Zeichensetzung“)** |
| G-03 | **Rechtschreib-Fehlerliste erweitern** (52 DE/EN-Einträge wie „Standart“) und **Fachbegriffe-Whitelist** (82 Begriffe: oneSCM, VIN, BTO …), Import/Export | Releaseletter-Prüfer | teilweise (eigene Liste, keine Whitelist, kein Import) | S | **umgesetzt in Etappe 44 (ADR-097)** |
| G-04 | **Lokale Grammatikprüfung mit LanguageTool** (selbst betrieben, Deutsch und Englisch): Kongruenz, Kommasetzung, Groß-/Kleinschreibung über Regeln hinaus | DokuPress-Konzept (F-11) | nicht vorhanden | M | **umgesetzt in Etappe 55 (ADR-108) – Java-Dienst ohne Docker (Entscheidung 24.10.2026)** |
| G-05 | **Fehlerliste in der App** – gefundene Sprachfehler mit Fundstelle, Korrektur, Kategorie, Status; Abgleich mit `FEHLERLISTE.csv` des Arbeitsordners | Arbeitsordner (sprach-lektor) | nicht vorhanden (nur als Datei) | M | **umgesetzt in Etappe 50 (ADR-103)** |
| G-06 | **Englische Texte prüfen:** a/an, „i“ → „I“, Satzanfang, Tippfehler (für Releaseletter EN und Übersetzungen) | Releaseletter-Prüfer | nicht vorhanden – Schreibstil nur Deutsch | S | **umgesetzt in Etappe 44 (ADR-097)** |
| G-07 | **KI-Lektorat mit Diff:** Korrekturen gelb markiert, beim Überfahren das Original, Übernahme je Kapitel oder alle | Ticket-Cockpit v3.0 | teilweise (KI-Vorschlag je Absatz mit Vergleich, Stil-Korrektur je Kapitel) | S | **umgesetzt in Etappe 51 (ADR-104)** |

## 10.3 Sprachstil – offen

| ID | Funktion | Herkunft | Stand in der App | Aufwand | Empfehlung |
|---|---|---|---|---|---|
| S-01 | **Lesbarkeitswerte je Kapitel und Rolle:** LIX (unter 40 leicht, 40–50 mittel, über 50 schwer), Flesch-Amstad (mindestens 60 für Endanwender, 40 für Admin/Service), Ø Wörter je Satz (höchstens 15), Anteil langer Sätze (> 25), Passivanteil; als Soll-Werte im Anleitungs-Check | Werkstatt V4, Checkliste (Multi-Agent-Gate) | teilweise (lange Sätze, Passiv einzeln; kein Lesbarkeitsindex) | S | **umgesetzt in Etappe 44 (ADR-097)** |
| S-02 | **Tonalität je Produktart bzw. Zielgruppe:** sachlich (Handbuch), freundlich, formell, knapp; sechs Rollenprofile mit eigener Tonalität; gilt für Prüfung und KI-Vorschläge | Ticket-Cockpit, Checkliste, `TONALITAET.md` | teilweise (nur Anrede Sie/du und freier Redaktionshinweis) | M | **umgesetzt in Etappe 49 (ADR-102)** |
| S-03 | **Wortliste je Sprache** „falsch → richtig (Sprache)“, z. B. Dealer→Händler (de), Händler→Dealer (en), OneSCM→oneSCM; Prüfung „Text passt nicht zur Sprache des Labels“ | Screenarchiv | teilweise (eigene Regeln nur Deutsch; feste Übersetzung je Sprache) | S | **umgesetzt in Etappe 44 (ADR-097) – ohne Prüfung „Text passt nicht zur Sprache“ (mit U-02)** |
| S-04 | **„Fix-Sprache“ je Begriff:** Begriff überall immer deutsch oder immer englisch (UI-Begriff), Anweisung an KI und Prüfung | Ticket-Cockpit v2.96 | teilweise (feste Übersetzung je Sprache; kein „immer so lassen“) | S | **umgesetzt in Etappe 44 (ADR-097); Schreibweisen entschieden am 08.11.2026, umgesetzt in Etappe 111 (ADR-128)** |
| S-05 | **Textvarianten je Kapitel:** Endanwender, Fachtext, Kurzfassung (Management, ~¼ Länge) | Ticket-Cockpit | teilweise (Quick Guide, One Pager, Lesefassung) | M | **umgesetzt in Etappe 52 (ADR-105)** |
| S-06 | **Regelbasiertes Schreiben (tekom), ASD-STE100, Vale** als zuschaltbare Regelsätze | Checkliste | nicht vorhanden | L | **umgesetzt in Etappe 56 (ADR-109):** Regelbasiertes Schreiben, STE-Grundregeln (ohne Wörterbuch), Vale-Stile (existence, substitution, occurrence) |
| S-07 | **Kapitelbewertung mit fünf Kriterien** (Sprache, Ziel, Tonalität, Quellenabgleich, Fakten) und Ampel | Wissenssuche | teilweise (Anleitungs-Check, Schreibstil, Evidenz getrennt) | S | **umgesetzt in Etappe 50 (ADR-103)** |
| S-08 | **Bildunterschriften-Regeln:** 1–2 Sätze, max. 200 Zeichen, UI-Begriffe wörtlich, keine Füller („Hier sieht man“) | Screenshot-Studio | teilweise (Bildunterschrift Pflicht, keine Stilprüfung) | S | **umgesetzt in Etappe 44 (ADR-097)** |

## 10.4 Übersetzung – offen

| ID | Funktion | Herkunft | Stand in der App | Aufwand | Empfehlung |
|---|---|---|---|---|---|
| U-01 | **Übersetzungsspeicher (Translation Memory):** bereits übersetzte und freigegebene Sätze wiederverwenden (100 % und ähnliche Treffer), Pflege und Export | DokuPress-Audit (F-31), Arbeitsordner (`SPEICHER.csv`) | nicht vorhanden | L | **umgesetzt in Etappe 48 (ADR-101)** |
| U-02 | **Weitere Prüfungen:** Längenverhältnis außerhalb 0,55–1,8 bzw. ±30 %, deutsche Wörter im Zieltext (Fehler), Werte/IDs/Daten nur auf einer Seite | Releaseletter-Prüfer, Checkliste | teilweise (Zahlen, Platzhalter, Struktur, Signalwörter, feste Begriffe) | S | **umgesetzt in Etappe 48 (ADR-101)** |
| U-03 | **Länderreview als Arbeitsschritt:** Prüferin bzw. Prüfer je Sprache/Markt, Kommentare, „zurück an Übersetzung“, Freigabe durch das Land; MQM-Fehlerpunkte (≤ 5 je 1 000 Wörter) | Checkliste, Arbeitsordner (`REVIEW.md`) | teilweise (eine Freigabe je Sprache) | M | **umgesetzt in Etappe 48 (ADR-101)** |
| U-04 | **Glossar je Sprache** als eigene Sicht und Export (CSV/Excel) für Übersetzer, Import zurück | Ticket-Cockpit, Releaseletter-Prüfer (287 EN→DE), Arbeitsordner (`GLOSSAR.csv`) | teilweise (feste Übersetzung im Begriff gespeichert) | S | **umgesetzt in Etappe 48 (ADR-101)** |
| U-05 | **XLIFF bzw. Excel hin und zurück** für externe Übersetzungsbüros (Segmente mit ID, Rückimport mit Prüfung) | DokuPress, Checkliste | nicht vorhanden | M | **umgesetzt in Etappe 48 (ADR-101)** |
| U-06 | **Rückübersetzung von Sicherheitshinweisen** (Stichprobe 10 %) | Checkliste | nicht vorhanden | S | **umgesetzt in Etappe 48 (ADR-101)** |
| U-07 | **Weitere Sprachen:** Hindi, Türkisch, Ungarisch, Rumänisch, Japanisch, Chinesisch, Arabisch, Schweizer Varianten de-CH/fr-CH | Screenarchiv (22 Sprach-Labels), Ticket-Cockpit (HI), Releaseletter-Prüfer (TR) | 11 Sprachen | S je Sprache | **teilweise umgesetzt in Etappe 48 (ADR-101): de-CH, fr-CH; weitere Märkte offen** |
| U-08 | **Übersetzung der Rahmentexte** in Export und Druck (Deckblatt, Kopf-/Fußzeile, Verzeichnisse, „Gültig ab“, „Historie“) | Screenarchiv | teilweise (Leseransicht und Abschnittstitel übersetzt) | S | **umgesetzt in Etappe 48 (ADR-101)** |
| U-09 | **Releaseletter DE↔EN** übersetzen und prüfen | Ticket-Cockpit, Releaseletter-Prüfer | teilweise (Releaseletter mit Prüfregeln, Übersetzung nicht angebunden) | S | **umgesetzt in Etappe 48 (ADR-101)** |
| U-10 | **Übersetzung von Bildern:** Hinweis, wenn für eine Sprache keine Bildvariante existiert | Screenarchiv | teilweise (Varianten, Deckungsmatrix) | S | **umgesetzt in Etappe 48 (ADR-101)** |

## 10.5 Weitere offene Funktionen

| ID | Funktion | Herkunft | Stand | Aufwand | Empfehlung |
|---|---|---|---|---|---|
| W-01 | **Kapitelanweisung für Handbuch-Varianten** (eigene Anweisung je Variantenkapitel bzw. Gliederungsknoten, zusätzlich zur Anweisung des Quellkapitels) | eigener Befund (ADR-096) | offen | S | **umgesetzt in Etappe 44 (ADR-097)** |
| W-02 | **Plausibilität Text ↔ Quellen je Aussage** (belegt, unbelegt, Widerspruch, fehlend) mit Wert 0–100 | Ticket-Cockpit v2.91 | teilweise (Beleg je Satz, Evidenz) | S | **umgesetzt in Etappe 50 (ADR-103)** |
| W-03 | **Ticket-Einstufung** genehmigt / in Prüfung / intern / Background; intern und Background fließen nicht ins Handbuch, Background nur in die Lückenanalyse | Ticket-Cockpit | teilweise (Bug = intern im Release-Abgleich) | S | **umgesetzt in Etappe 49 (ADR-102)** |
| W-04 | **Releaseletter-Entwurf aus Projektvergleich** (geänderte Bilder, Kapitel und Funktionen eines Release) | Screenarchiv | teilweise (Releaseletter aus Tickets, Historie seit v0.43) | M | **umgesetzt in Etappe 49 (ADR-102)** |
| W-05 | **Vorher/Nachher-Belege** mit Schieberegler (Anlass, Änderung, Wirkung) | Screenarchiv | teilweise (Bildfassungen) | S | **umgesetzt in Etappe 53 (ADR-106)** |
| W-06 | **Word zurücklesen:** in Word überarbeitete Exporte mit Kriterium „Fertig, wenn …“ wieder einlesen und als Änderung vorschlagen | Screenarchiv | teilweise (Word-Import als Quelle) | M | **umgesetzt in Etappe 51 (ADR-104)** |
| W-07 | **Ausgabe als PowerPoint** und Klickstrecke als BPMN | Screenarchiv, Screenshot-Studio, Wissenssuche | nicht vorhanden | M | **umgesetzt in Etappe 53 (ADR-106)** |
| W-08 | **Interne Kommentare**, die nie exportiert werden; Drei-Spalten-Editor (Stand, Verbesserungen, neu) | Ticket-Cockpit v3.0 | teilweise (Diskussion je Absatz, Versionsvergleich) | S | **umgesetzt in Etappe 51 (ADR-104)** |
| W-09 | **Zukunfts-Inhalte:** eingebaut, aber erst ab Release X veröffentlicht | DokuPress | teilweise („gültig ab“ seit v0.43, ohne Ausblenden) | S | **umgesetzt in Etappe 49 (ADR-102)** |
| W-10 | **Zwischenbilder** für kurze Zustände (Menü, Dialog) aus Videos | Screenshot-Studio | teilweise (Standbilder bei Änderung) | S | **umgesetzt in Etappe 53 (ADR-106)** |
| W-11 | **Textbausteine (Single Sourcing)** | Werkstatt V4 (F-19) | offen | L | **umgesetzt in Etappe 54 (ADR-107)** |
| W-12 | **Vier Prüferprofile** (fachlich, Redaktion, Compliance, Endanwender) mit lokalem Modell | Ticket-Cockpit (F-10) | teilweise | M | **umgesetzt in Etappe 52 (ADR-105)** |

## 10.6 Vorschlag für die nächsten Etappen

1. **Etappe 44 – Grammatik und Sprachstil (✅ umgesetzt, ADR-097):**
   - G-01, G-02, G-03 und G-06 (Hausregeln, Leerzeichen, Fehlerliste/Whitelist, Englisch);
   - S-01 (Lesbarkeitswerte im Check), S-03, S-04 (Wortliste je Sprache, Fix-Sprache), S-08 (Bildunterschriften);
   - W-01 (Anweisung für Varianten).
2. **Etappe 45 – Pipeline, Backlog, Intern (✅ umgesetzt, ADR-098):** neuer Wunsch des Auftraggebers, vor der Übersetzung eingeschoben.
3. **Etappe 48 – Übersetzung (✅ umgesetzt, ADR-101):** U-01 … U-10; Sprachen de-CH und fr-CH, Austausch per XLIFF 1.2 und Excel (Entscheidungen 24.10.2026).
   Ursprünglich geplant:
   - U-02 (weitere Prüfungen), U-04 (Glossar je Sprache), U-08 (Rahmentexte), U-09 (Releaseletter EN);
   - U-03 (Länderreview);
   - danach U-01 (Übersetzungsspeicher).
4. **Etappe 49 – Tonalität, Ticket-Einstufung, Projektvergleich, Zukunfts-Inhalte (✅ umgesetzt, ADR-102):** S-02, W-03, W-04, W-09.
5. **Etappe 50 – Kapitelbewertung, Plausibilität, Fehlerliste (✅ umgesetzt, ADR-103):** S-07, W-02, G-05.
6. **Etappe 51 – Überarbeitung: Word zurücklesen, KI-Lektorat, interne Kommentare (✅ umgesetzt, ADR-104):** W-06, G-07, W-08.
7. **Etappe 52 – Textvarianten und Prüferprofile (✅ umgesetzt, ADR-105):** S-05, W-12.
8. **Etappe 53 – Vorher/Nachher, PowerPoint und BPMN, Zwischenbilder (✅ umgesetzt, ADR-106):** W-05, W-07, W-10.
9. **Etappe 54 – Textbausteine, schnellere Übersicht (✅ umgesetzt, ADR-107):** W-11.
10. **Etappe 55 – LanguageTool lokal, Ansprechperson je Markt (✅ umgesetzt, ADR-108):** G-04, O-09 (Entscheidungen 24.10.2026).
11. **Etappe 56 – Regelsätze, Benachrichtigung zum Länderreview (✅ umgesetzt, ADR-109):** S-06; Hinweis an Ansprechperson und Vertretung (offener Punkt aus Etappe 55).
12. **Etappe 57 – UI-Begriffe in der Terminologie (✅ umgesetzt, ADR-110):** „MO-Prüfungen“ im Fließtext, „MO Checks“ in Menüpfaden und Anführungszeichen (Entscheidung 24.10.2026); SYNONYME.csv übernehmen.
13. **Etappe 58 und 59 – Professionelle Icons (✅ umgesetzt, ADR-111):** Lucide statt Emoji in der ganzen Oberfläche (Wunsch des Auftraggebers vom 24.10.2026).
14. **Etappe 60 – Designvorlagen (✅ umgesetzt, ADR-112):** Quick Reference Guide und Handbuch-Kapitel nach den gelieferten Mustern (Wunsch des Auftraggebers vom 24.10.2026). PDF direkt im Design folgt in Etappe 61.
15. **Etappe 61 – PDF im Design (✅ umgesetzt, ADR-113):** lokaler Browser druckt die Vorlagen ohne Netz.
16. **Etappe 62 – Designvorlagen anpassen (✅ umgesetzt, ADR-114):** Farben, Schriften, Logo-Position je Vorlage (Wahl des Auftraggebers vom 24.10.2026).
17. **Etappe 63 – Designvorlagen als Word (✅ umgesetzt, ADR-115).**
18. **Etappe 64 – Designvorlagen als PowerPoint (✅ umgesetzt, ADR-116):** Wahl des Auftraggebers vom 24.10.2026.
19. **Etappe 65 – Lesestil „Handbuch-Kapitel“ (✅ umgesetzt, ADR-117).**
20. **Etappe 66 – Barrierefreies PDF mit Prüfbericht (✅ umgesetzt, ADR-118):** Wahl des Auftraggebers vom 24.10.2026.
21. **Etappe 67 – Kontexthilfe im Lesestil (✅ umgesetzt, ADR-119).**
22. **Etappe 68 – Barrierefreiheit für Word und PowerPoint (✅ umgesetzt, ADR-120):** Prüfbericht wie beim PDF.
23. **Etappe 69 – Barrierefreiheit HTML (✅ umgesetzt, ADR-121):** Prüfbericht auch für den HTML-Export.
24. **Etappe 70 – Icons für Rollen, Sparten und Label-Gruppen (✅ umgesetzt, ADR-122):** Lucide statt Emoji (Entscheidung vom 25.10.2026).
25. **Etappe 71 – Feinschliff nach Sichtprüfung (✅ umgesetzt):** Designvorlagen am Bildschirm, Boxbeschriftung, Schweregrade auf Deutsch.
26. **Etappe 72 – Oberfläche durchgängig auf Deutsch (✅ umgesetzt):** Status mit deutscher Bezeichnung, automatische Seitenprüfung (T-391).
27. **Etappe 73 – Barrierefreiheit aller Seiten (✅ umgesetzt):** axe über alle 77 Seiten (T-392).
28. **Etappe 74 – alle E2E-Tests auch lokal grün (✅ umgesetzt):** T-202 wählt Absätze über die Kopfzeile aus.
29. **Etappe 75 – dunkler Modus geprüft (✅ umgesetzt):** axe über alle 77 Seiten auch im dunklen Modus (T-393).
30. **Etappe 76 – Smartphone-Breite geprüft (✅ umgesetzt):** alle Seiten bei 390 px ohne waagerechtes Scrollen (T-394).
31. **Etappe 77 – Tastaturbedienung geprüft (✅ umgesetzt):** Sprunglink zuerst, sichtbarer und nicht verdeckter Fokus auf allen Seiten (T-395).
32. **Etappe 78 – Vergrößerung und Textabstände geprüft (✅ umgesetzt):** 320 px ohne waagerechtes Scrollen, kein abgeschnittener Text bei vergrößerten Abständen (T-396).
33. **Etappe 79 – Hinweise ohne Ortsangaben (✅ umgesetzt):** „Wählen Sie unter „Inhalt“ ein Kapitel“ statt „links“, in allen Sprachen (T-397).
34. **Etappe 80 – Kontrast von Eingabefeldern und Fokusrahmen (✅ umgesetzt):** mindestens 3:1, hell und dunkel (T-398).
35. **Etappe 81 – Statusmeldungen für Screenreader (✅ umgesetzt):** Live-Regionen von Anfang an vorhanden, Fehler als Alarm (T-400).
36. **Etappe 82 – Seitentitel (✅ umgesetzt):** eigener Titel je Seite, Detailseiten mit Kapitel bzw. Gliederung (T-401).
37. **Etappe 83 – Sichtbare Beschriftung im Namen (✅ umgesetzt):** Name für Screenreader und Sprachsteuerung enthält den sichtbaren Text (T-402).
38. **Etappe 84 – Dialoge und Erklärungen per Tastatur (✅ umgesetzt):** Fokus bleibt beim Tippen im Feld, Esc schließt, Fokus zurück zum Auslöser; Glossar-Erklärung mit der Maus erreichbar (T-403).
39. **Etappe 85 – Ohne Ziehbewegung (✅ umgesetzt):** alle Werkzeuge des Screenshot-Editors auch mit zwei Klicks (T-404).
40. **Etappe 86 – Gesperrte Schaltflächen erklärt (✅ umgesetzt):** „Noch nötig: …“ neben jeder gesperrten Hauptschaltfläche, verknüpft für Screenreader (T-405).
41. **Etappe 87 – Gliederung jeder Seite (✅ umgesetzt):** Überschriften und Bereiche nach den axe-Regeln „best-practice“ und eigener Prüfung (T-406).
42. **Etappe 88 – Code-Review der Etappen 79–87 (✅ umgesetzt):** zehn Funde behoben, Tests erweitert.
43. **Etappe 89 – Code-Review der Etappen 70–78 (✅ umgesetzt):** neun Funde behoben, einer begründet belassen.
44. **Etappe 90 – Code-Review der Etappen 60–69 (✅ umgesetzt):** neun Funde behoben, einer schon mit Etappe 89 erledigt.
45. **Etappe 91 – Code-Review der Etappen 55–59 (✅ umgesetzt):** neun Funde behoben, einer begründet belassen.
46. **Etappe 92 – Code-Review der Etappen 48–54 (✅ umgesetzt):** neun Funde behoben; der zehnte (Lektorat) war schon über die Projektprüfung der Pfadparameter abgesichert.
47. **Etappe 93 – Code-Review der Etappen 42–47 (✅ umgesetzt):** acht Funde behoben, zwei waren mit Etappe 92 schon erledigt.
48. **Etappe 94 – Hinweise aus dem Review der Etappen 42–47 (✅ umgesetzt):** vier von fünf behoben, einer begründet belassen.
49. **Etappe 95 – Code-Review der Etappen 27–41 (✅ umgesetzt):** neun Funde behoben, einer mit Etappe 92 schon erledigt.
50. **Etappe 96 – Code-Review der Etappen 17–26 (✅ umgesetzt):** zehn Funde behoben.
51. **Etappe 97 – zweites Code-Review der Etappen 11–16 (✅ umgesetzt):** sechs Funde behoben, zwei waren schon erledigt, zwei begründet belassen.
52. **Etappe 98 – zweites Code-Review der Etappen 2–10 (✅ umgesetzt):** neun Funde behoben, einer war schon erledigt, einer begründet belassen.
53. **Etappe 99 – zweites Code-Review der Etappe 1 (✅ umgesetzt):** neun Funde behoben, einer begründet belassen. Damit sind alle Etappen bis 87 nachträglich mit dem heutigen Verfahren geprüft.
54. **Etappe 100 – Sparten, Regelwerk, Kapitel „Intern“ und „In Planung“ (✅ umgesetzt, ADR-123):** Wünsche vom 08.11.2026 mit den Entscheidungen aus der Rückfrage.
55. **Etappe 101 – Code-Review von Etappe 100 (✅ umgesetzt):** sieben Funde behoben, einer begründet belassen.
56. **Etappe 102 – Code-Review der Korrekturen aus den Etappen 97–99 (✅ umgesetzt):** fünf Funde behoben, zwei begründet belassen.
57. **Etappe 103 – Code-Review der Korrekturen aus den Etappen 95 und 96 (✅ umgesetzt):** drei Funde behoben, zwei ohne Auswirkung.
58. **Etappe 104 – Code-Review der Korrekturen aus den Etappen 92–94 (✅ umgesetzt):** vier Funde behoben, einer begründet belassen.
59. **Etappe 105 – Code-Review der Korrekturen aus den Etappen 88–91 (✅ umgesetzt):** vier Funde behoben, einer begründet belassen. Damit sind alle Korrekturen der Review-Etappen 88–100 selbst nachgeprüft.
60. **Etappe 106 – Zusammenführung mit main (✅ umgesetzt):** die auf main zusammengeführte Etappe 27 (FAQ-Stapelübersetzung, Übersetzungswunsch mit Begründung, Wochenübersicht mit Übersetzungen, Sprachnamen grammatisch) ist übernommen.
61. **Etappe 107 – Code-Review der aus main übernommenen Etappe 27 (✅ umgesetzt):** vier Funde behoben.
62. **Etappe 108 – Code-Review der Korrekturen aus den Etappen 101–107 (✅ umgesetzt):** vier Funde behoben, einer begründet belassen.
63. **Etappe 109 – Sicherheitshinweise in Entwicklungswerkzeugen (✅ umgesetzt):** vitest, vite, minimatch aktualisiert; s3rver ohne Korrektur belassen.
64. **Etappe 110 – GitHub-Actions auf Node 24 (✅ umgesetzt):** CI und Release-Pipeline, T-451.
65. **Etappe 111 – Schreibweisen aus S-04 (✅ umgesetzt, ADR-128):** Kulanzfrist, Fahrgestellnummer, Status FI-Beleg, Belegart, Systemnamen wie in der Oberfläche; Varianten in Groß-/Kleinschreibung.
66. **Etappe 112 – Code-Review der Etappen 109–111 (✅ umgesetzt):** ein Fund behoben.
67. **Etappe 113 – Code aufgeräumt (✅ umgesetzt):** toter Code, gemeinsame Bausteine, große Seiten zerlegt – ohne Änderung an Funktionen.
68. **Etappe 114 – Code aufgeräumt, Teil 2 (✅ umgesetzt):** Schreibstil und Kapitelwerkstatt zerlegt – ohne Änderung an Funktionen.
69. **Etappe 115 – Abhängigkeiten aktualisiert (✅ umgesetzt):** innerhalb der Hauptversionen; pdfjs-dist bewusst bei 5.4.
70. **Etappe 116 – PDF-Import mit pdf.js 6, Mindestversion Node 22.13 (✅ umgesetzt):** Node 20 wird nicht mehr unterstützt.
71. **Etappe 117 – Testwerkzeuge aktualisiert (✅ umgesetzt):** vitest 5. Playwright 1.65 und der Testjob auf ubuntu-latest sind zurückgestellt: Unter Chromium 159 scheitert in der CI die Barrierefreiheitsprüfung der Seite mit Vorschau-iframe (T-367); es bleibt Playwright 1.56 auf Ubuntu 24.04.
72. **Etappe 118 – Playwright 1.65 nachgezogen (✅ umgesetzt):** Ursache der Etappe 117: axe kehrte im Vorschau-iframe ohne Skripte (`sandbox=""`) unter Chromium 159 nicht zurück. T-367 prüft die Seite ohne das iframe und den Vorschau-Inhalt als eigene Seite; CI wieder auf ubuntu-latest.
73. **Etappe 119 – better-sqlite3 13 (✅ umgesetzt):** N-API mit Binärdateien im Paket; Windows-Paket ohne `prebuild-install`, nicht mehr an Node 22 gebunden.
74. **Etappe 120 – OpenTelemetry 3, Mindestversion Node 22.15 (✅ umgesetzt):** Entscheidung vom 21.11.2026; T-454 prüft Mindestversion gegen Installationsskripte, Doku und alle Laufzeit-Abhängigkeiten.
75. **Etappe 121 – eslint 10.15 (✅ umgesetzt):** in Etappe 115 zurückgestellt, weil das Update damals die minimatch-Overrides durcheinanderbrachte; eslint bringt minimatch 11 jetzt selbst mit.
76. **Etappe 122 – @fastify/multipart 10 (✅ umgesetzt):** Sicherheitskorrekturen der 10er-Linie für alle Uploads.
77. **Etappe 123 – vite 8 (✅ umgesetzt):** Rolldown, plugin-react 6; `vendor`-Chunk über `codeSplitting.groups`. Bewusst nicht aktualisiert: TypeScript 7 (typescript-eslint unterstützt es noch nicht), uuid 14 (reines ESM, wird nur für exceljs per Override gehalten).
78. **Etappe 124 – Code-Review der Etappen 113–123 (✅ umgesetzt):** drei Funde behoben (Installation ohne C++-Werkzeuge, Datumsanzeige, Importzyklus); T-456.
79. **Etappe 125 – TypeScript 6.0, Doku nachgetragen (✅ umgesetzt):** Umsetzungsstand F-01 … F-31 in docs/07.
80. **Etappe 126 – Container-Image ohne C++-Werkzeuge (✅ umgesetzt):** Dockerfile ohne python3/make/g++, `npm ci --ignore-scripts`; T-457.
81. **Etappe 127 – Abhängigkeiten innerhalb der Hauptversionen (✅ umgesetzt):** 19 Pakete, ohne Code-Änderung.
82. **Etappe 128 – Code-Review der Etappen 124–127 (✅ umgesetzt):** drei Funde behoben; T-266 erweitert.
83. **Etappen 129–131 – Zusammenführung mit main (✅ umgesetzt):** Kapitel-Stapelübersetzung, Sammelfreigaben, Wunsch mit Termin und Erinnerung, Aufwandsvorschau und tatsächliche KI-Nutzung.
84. **Etappe 132 – Länderreview in der Kapitel-Sammelfreigabe (✅ umgesetzt):** offene oder zurückgegebene Reviews sind schon in der Prüfliste gesperrt (T-468).
85. **Weiter offen:** U-07 (weitere Märkte und Sprachen – am 25.10.2026 vorerst zurückgestellt).

## 10.7 Offene Entscheidungen

1. **LanguageTool:** entschieden am 24.10.2026 – lokal als Java-Dienst ohne Docker (G-04, umgesetzt in Etappe 55).
2. **Sprachen:** de-CH und fr-CH entschieden am 24.10.2026. Weitere Märkte (Hindi und Türkisch stehen in den Artefakten) am 25.10.2026 vorerst zurückgestellt.
3. **Übersetzungsbüros:** entschieden am 24.10.2026 – Austausch per XLIFF 1.2 und Excel (U-05, umgesetzt).
4. **Schreibweise:** „MO-Prüfungen“ im Fließtext, „MO Checks“ als UI-Begriff – entschieden am 24.10.2026 (ADR-110). Übrige Begriffe entschieden am 08.11.2026 (ADR-128): Kulanzfrist, Fahrgestellnummer, Status FI-Beleg, Belegart, Systemnamen wie in der Oberfläche (Nemesis, VeDoc, CoFiCo, oneERP).

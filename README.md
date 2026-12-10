# Matchday

Aufstellungsplaner fürs Kicker-Team (Rookie Liga). Mobile-first Web-App, läuft als einzelner Docker-Container – auch auf dem Raspberry Pi.

- **Team**: Spieler anlegen, Vorlieben per Schieberegler (Position hinten/vorne, Einzel/Doppel/Goalie, früh/spät, Pause), Chemie zu anderen Spielern.
- **Spieltag**: Spieler auswählen → Begegnung & Wahlspiele festlegen → Ernst/Spaß-Regler → Aufstellung generieren. Danach einzelne Positionen tauschen, Spiele sperren, neu generieren, speichern, teilen.
- **Statistik**: gespeicherte Spieltage, Einsätze pro Person, häufigste Doppel, noch nie gespielte Paarungen.

Keine externen Abhängigkeiten: Node-Server ohne npm-Pakete, Daten in einer JSON-Datei (`/data/matchday.json`), Frontend ohne Build-Schritt.

## Starten

Das Image wird bei jedem Merge auf `main` gebaut und als `ghcr.io/001marlon/matchday` veröffentlicht (amd64 und arm64, läuft also auch auf dem Raspberry Pi). `docker-compose.yml` in einen Ordner legen, dann dort:

```bash
mkdir -p data
docker compose up -d
```

Die App läuft dann auf Host-Port `8200`. `data/` muss dem Benutzer mit UID 1000 gehören, weil der Container als `node` (UID 1000) läuft.

Updates:

```bash
docker compose pull && docker compose up -d
```

Die Daten in `data/` bleiben erhalten.

### Team-Passwort

Liegt in `.env` neben der `docker-compose.yml` (nicht mit ins Image, Rechte `600`):

```bash
echo 'MATCHDAY_PASSWORD=dein-team-passwort' > .env && chmod 600 .env
docker compose up -d
```

Ist es gesetzt, zeigt die App eine Login-Seite, auf der nur das Passwort abgefragt wird. Nach dem Login bleibt das Gerät ein Jahr angemeldet (signiertes Cookie). Abmelden geht unter *Team → Einstellungen → Zugang*. Wird das Passwort geändert, sind alle Geräte abgemeldet. Nach 10 Fehlversuchen in 15 Minuten wird ein Gerät kurz gesperrt. Ohne Passwort ist die App offen.

### Sicherung

In der App unter *Team → Einstellungen → Daten* gibt es „Sicherung herunterladen“ (JSON) und „Sicherung einspielen“. Alternativ die Datei `data/matchday.json` sichern.

## Spielformat

Die Reihenfolge der Spiele (Doppel / Einzel / Goalie / Wahlspiel) ist unter *Team → Einstellungen → Spielformat* frei einstellbar. Ein **Wahlspiel** wird am Spieltag als 1× Doppel, 2× Einzel oder 2× Goalie gespielt; pro Wahlspiel wird festgelegt, ob Heim oder Gast wählt. Wählt euer Team, kann die App die beste Variante automatisch bestimmen.

Die Voreinstellung ist nur ein Platzhalter (je Hälfte 7 Positionen, davon 2 Wahlspiele) und sollte an die echten Rookie-Liga-Regeln angepasst werden.

## Wie die Aufstellung entsteht

Der Optimierer (`public/js/optimizer.js`) läuft im Browser und probiert per Simulated Annealing einige zehntausend Varianten durch. Bewertet werden:

| Faktor | Ernst | Spaß |
| --- | --- | --- |
| Positionswunsch hinten/vorne im Doppel | stark | schwächer |
| Chemie der Doppelpartner | stark | schwächer |
| Vorliebe Einzel/Doppel/Goalie, früh/spät | mittel | schwächer |
| Pausenbedarf (Spiele direkt hintereinander) | ja | ja |
| Gleichmäßige Verteilung der Spiele | nach Vorliebe | möglichst gleich |
| Neue Doppel-Paarungen, auch über frühere Spieltage | – | stark |
| Jede Person probiert verschiedene Spieltypen/Positionen | – | Bonus |
| Zufall (jede Generierung etwas anders) | minimal | deutlich |

Harte Regeln: niemand zweimal im selben Spiel, Verfügbarkeit („nur 1. Hälfte“ o. ä.), optionales Spiele-Limit pro Person, gesperrte Spiele bleiben unverändert.

## Entwicklung

```bash
node server.js            # http://localhost:8080, Daten in ./data
node --test test/*.test.mjs
```

Umgebungsvariablen: `PORT` (8080), `DATA_DIR` (`./data`), `MATCHDAY_PASSWORD` (leer = aus).

## Änderungen einbringen

Auf `main` wird nicht direkt gepusht. Jede Änderung kommt über einen eigenen Branch und einen Pull Request:

```bash
git switch -c feature/kurze-beschreibung   # oder bugfix/...
git push -u origin feature/kurze-beschreibung
```

- `.github/workflows/ci.yml` läuft bei jedem Pull Request: Syntax-Check, Tests und ein Probe-Build des Docker-Images. Erst wenn alles grün ist, lässt sich der PR mergen.
- `.github/workflows/deploy.yml` läuft nach dem Merge auf `main`: Tests, dann Image für amd64 und arm64 bauen und nach `ghcr.io/001marlon/matchday` pushen (Tags `latest` und `sha-<commit>`).
- `.github/rulesets/main.json` ist die Branch-Regel für `main` (nur per Pull Request, CI muss grün sein, kein Force-Push, nicht löschbar). Einspielen unter *Settings → Rules → Rulesets → New ruleset → Import a ruleset*.

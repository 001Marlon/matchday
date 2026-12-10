# Matchday

Aufstellungsplaner fürs Kicker-Team (Rookie Liga). Mobile-first Web-App, läuft als einzelner Docker-Container – auch auf dem Raspberry Pi.

- **Team**: Spieler anlegen, Vorlieben per Schieberegler (Position hinten/vorne, Einzel/Doppel/Goalie, früh/spät, Pause), Chemie zu anderen Spielern.
- **Spieltag**: Spieler auswählen → Begegnung & Wahlspiele festlegen → Ernst/Spaß-Regler → Aufstellung generieren. Danach einzelne Positionen tauschen, Spiele sperren, neu generieren, speichern, teilen.
- **Statistik**: gespeicherte Spieltage, Einsätze pro Person, häufigste Doppel, noch nie gespielte Paarungen.

Keine externen Abhängigkeiten: Node-Server ohne npm-Pakete, Daten in einer JSON-Datei, Frontend ohne Build-Schritt. Das Image gibt es für `linux/amd64` und `linux/arm64` (z. B. Raspberry Pi 4/5).

## Installation

### Docker Compose (empfohlen)

Einen Ordner anlegen, z. B. `matchday/`, und darin eine `docker-compose.yml` mit diesem Inhalt:

```yaml
services:
  matchday:
    image: ghcr.io/001marlon/matchday:latest
    container_name: matchday
    restart: unless-stopped
    ports:
      - "8080:8080"
    environment:
      TZ: Europe/Berlin
      # Team-Passwort für die Login-Seite, steht in .env neben dieser Datei.
      # Leer = kein Login.
      MATCHDAY_PASSWORD: ${MATCHDAY_PASSWORD:-}
    volumes:
      - ./data:/data
```

Dann im selben Ordner:

```bash
mkdir -p data
echo 'MATCHDAY_PASSWORD=dein-team-passwort' > .env && chmod 600 .env   # optional
docker compose up -d
```

Die App läuft danach unter `http://<server>:8080`.

### Docker

```bash
mkdir -p data
docker run -d --name matchday --restart unless-stopped \
  -p 8080:8080 \
  -e TZ=Europe/Berlin \
  -e MATCHDAY_PASSWORD=dein-team-passwort \
  -v "$(pwd)/data:/data" \
  ghcr.io/001marlon/matchday:latest
```

### Aus dem Quellcode

Braucht Node.js 20 oder neuer, sonst nichts:

```bash
git clone https://github.com/001Marlon/matchday.git
cd matchday
node server.js            # http://localhost:8080, Daten in ./data
```

### Hinweise

- **Datenordner:** Der Container läuft als Benutzer `node` (UID 1000). Der eingehängte Ordner `data/` muss diesem Benutzer gehören, sonst kann nichts gespeichert werden: `sudo chown 1000:1000 data`.
- **Reverse Proxy:** Die App braucht nur eine HTTP-Weiterleitung auf Port 8080. Liefert der Proxy HTTPS aus, wird das Login-Cookie automatisch als `Secure` gesetzt.

## Konfiguration

| Variable | Standard | Bedeutung |
| --- | --- | --- |
| `MATCHDAY_PASSWORD` | leer | Team-Passwort. Leer = App ohne Login offen. |
| `PORT` | `8080` | Port im Container |
| `DATA_DIR` | `/data` (im Image), sonst `./data` | Ablage für `matchday.json` |
| `TZ` | UTC | Zeitzone |

### Team-Passwort

Ist `MATCHDAY_PASSWORD` gesetzt, zeigt die App eine Login-Seite, auf der nur das Passwort abgefragt wird. Nach dem Login bleibt das Gerät ein Jahr angemeldet (signiertes Cookie). Abmelden geht unter *Team → Einstellungen → Zugang*. Wird das Passwort geändert, sind alle Geräte abgemeldet. Nach 10 Fehlversuchen in 15 Minuten wird ein Gerät kurz gesperrt.

## Update

```bash
docker compose pull && docker compose up -d
```

Die Daten in `data/` bleiben dabei erhalten. Jeder Merge auf `main` veröffentlicht ein neues `latest`. Wer eine feste Version will, nimmt statt `latest` den Tag `sha-<commit>`.

## Sicherung

Alles steckt in `data/`: `matchday.json` (Team, Spieler, Spieltage), `matchday.json.bak` (Stand beim letzten Start) und `session.key` (für die Logins). Diesen Ordner sichern genügt.

In der App gibt es außerdem unter *Team → Einstellungen → Daten* „Sicherung herunterladen“ (JSON) und „Sicherung einspielen“.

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
npm test
```

## Änderungen einbringen

Auf `main` wird nicht direkt gepusht. Jede Änderung kommt über einen eigenen Branch und einen Pull Request:

```bash
git switch -c feature/kurze-beschreibung   # oder bugfix/...
git push -u origin feature/kurze-beschreibung
```

- `.github/workflows/ci.yml` läuft bei jedem Pull Request: Syntax-Check, Tests und ein Probe-Build des Docker-Images. Erst wenn alles grün ist, lässt sich der PR mergen.
- `.github/workflows/deploy.yml` läuft nach dem Merge auf `main`: Tests, dann Image für amd64 und arm64 bauen und nach `ghcr.io/001marlon/matchday` pushen (Tags `latest` und `sha-<commit>`).
- `.github/rulesets/main.json` ist die Branch-Regel für `main` (nur per Pull Request, CI muss grün sein, kein Force-Push, nicht löschbar). Einspielen auf GitHub unter *Settings → Rules → Rulesets*: rechts oben beim Button *New ruleset* den Pfeil öffnen, *Import a ruleset* wählen.

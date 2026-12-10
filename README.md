<p align="center">
  <img src="docs/images/banner.png" alt="Matchday – der Aufstellungsplaner für Kicker-Teams" width="100%">
</p>

<p align="center">
  <a href="https://github.com/001Marlon/matchday/actions/workflows/deploy.yml"><img src="https://img.shields.io/github/actions/workflow/status/001Marlon/matchday/deploy.yml?branch=main&style=flat-square&label=deploy&labelColor=202421&color=B7D95C" alt="Deploy"></a>
  <a href="https://github.com/001Marlon/matchday/pkgs/container/matchday"><img src="https://img.shields.io/badge/ghcr.io-001marlon%2Fmatchday-B7D95C?style=flat-square&logo=docker&logoColor=E8ECE7&labelColor=202421" alt="Container image"></a>
  <img src="https://img.shields.io/badge/platform-amd64%20%7C%20arm64-9AA49B?style=flat-square&labelColor=202421" alt="Plattformen">
  <img src="https://img.shields.io/badge/node-%E2%89%A520-9AA49B?style=flat-square&logo=nodedotjs&logoColor=E8ECE7&labelColor=202421" alt="Node ≥ 20">
  <img src="https://img.shields.io/badge/dependencies-0-9AA49B?style=flat-square&labelColor=202421" alt="Keine Abhängigkeiten">
</p>

<p align="center">
  <a href="#schnellstart"><b>Schnellstart</b></a> ·
  <a href="#funktionen"><b>Funktionen</b></a> ·
  <a href="#screenshots"><b>Screenshots</b></a> ·
  <a href="#installation"><b>Installation</b></a> ·
  <a href="#so-entsteht-die-aufstellung"><b>Wie es funktioniert</b></a>
</p>

---

Vor jedem Ligaspiel die gleiche Frage: **Wer spielt wann, mit wem, hinten oder vorne?** Matchday beantwortet sie in ein paar Sekunden. Ihr legt euer Team einmal mit seinen Vorlieben an, wählt vor dem Spieltag aus, wer da ist, und bekommt eine Aufstellung, die zu allen passt. Wahlweise streng nach Stärken oder mit möglichst viel Abwechslung.

Matchday ist eine schlanke, mobile Web-App zum Selbsthosten. Ein Container, eine JSON-Datei, keine Datenbank, keine Cloud, kein Konto.

## Inhalt

- [Funktionen](#funktionen)
- [Screenshots](#screenshots)
- [Schnellstart](#schnellstart)
- [Installation](#installation)
  - [Docker Compose](#docker-compose-empfohlen)
  - [Docker](#docker)
  - [Aus dem Quellcode](#aus-dem-quellcode)
- [Konfiguration](#konfiguration)
- [Update und Sicherung](#update-und-sicherung)
- [Spielformat](#spielformat)
- [So entsteht die Aufstellung](#so-entsteht-die-aufstellung)
- [Projektaufbau](#projektaufbau)
- [Entwicklung](#entwicklung)

## Funktionen

<table>
<tr>
<td width="33%" valign="top">

### Team

- Spieler mit wenigen Klicks anlegen
- Vorlieben per Schieberegler: **hinten ↔ vorne**, Einzel, Doppel, Goalie, früh oder spät im Spiel, Pausenbedarf
- **Chemie** zwischen zwei Spielern, damit eingespielte Duos zusammen aufgestellt werden

</td>
<td width="33%" valign="top">

### Spieltag

- Anwesende auswählen, Vorlieben nur für heute anpassen (z. B. „muss früher gehen“)
- Gegner, Heim/Auswärts und **Wahlspiele** festlegen (Doppel, 2× Einzel oder 2× Goalie, oder automatisch)
- **Ernst ↔ Spaß**: beste Aufstellung oder möglichst viele neue Doppel
- Tauschen, sperren, neu würfeln, speichern, teilen

</td>
<td width="33%" valign="top">

### Statistik

- Alle gespeicherten Spieltage zum Nachschlagen
- Einsätze pro Person: Doppel, Einzel, Goalie, hinten/vorne
- Häufigste Doppel und Paarungen, die noch nie zusammen gespielt haben
- Sicherung als JSON herunterladen und wieder einspielen

</td>
</tr>
</table>

Außerdem: optionaler **Team-Login** mit nur einem Passwort, auf dem Homescreen als App nutzbar, für das Handy am Kickertisch gebaut und auf dem Desktop mit Seitenleiste.

## Screenshots

<p align="center">
  <img src="docs/images/showcase.png" alt="Ablauf: Spielerprofil, Auswahl, Modus, fertige Aufstellung" width="100%">
</p>

<table>
<tr>
<td width="50%" align="center"><img src="docs/images/team.png" alt="Teamübersicht" width="300"><br><sub><b>Team</b> · Vorlieben und Duos auf einen Blick</sub></td>
<td width="50%" align="center"><img src="docs/images/stats.png" alt="Statistik" width="300"><br><sub><b>Statistik</b> · wer wie oft und wo gespielt hat</sub></td>
</tr>
</table>

<details>
<summary><b>Desktop-Ansicht</b></summary>
<br>
<img src="docs/images/desktop.png" alt="Matchday auf dem Desktop" width="100%">
</details>

<sub>Alle Namen in den Screenshots sind erfunden.</sub>

## Schnellstart

```bash
mkdir matchday && cd matchday && mkdir data
docker run -d --name matchday -p 8080:8080 -v "$(pwd)/data:/data" ghcr.io/001marlon/matchday:latest
```

Dann `http://localhost:8080` öffnen. Für den Dauerbetrieb ist [Docker Compose](#docker-compose-empfohlen) bequemer.

## Installation

Das Image `ghcr.io/001marlon/matchday` wird bei jedem Merge auf `main` gebaut, für `linux/amd64` und `linux/arm64`. Es läuft also auch auf einem Raspberry Pi 4 oder 5.

### Docker Compose (empfohlen)

Einen Ordner anlegen, darin eine `docker-compose.yml`:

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

Braucht nur Node.js 20 oder neuer, es gibt keine npm-Pakete zu installieren:

```bash
git clone https://github.com/001Marlon/matchday.git
cd matchday
node server.js            # http://localhost:8080, Daten in ./data
```

> [!NOTE]
> Der Container läuft als Benutzer `node` (UID 1000). Der eingehängte Ordner `data/` muss diesem Benutzer gehören, sonst kann Matchday nichts speichern: `sudo chown 1000:1000 data`

> [!TIP]
> Hinter einem Reverse Proxy (Caddy, Traefik, nginx, NetBird …) genügt eine einfache HTTP-Weiterleitung auf Port 8080. Kommt die Anfrage per HTTPS an, wird das Login-Cookie automatisch als `Secure` gesetzt.

## Konfiguration

| Variable | Standard | Bedeutung |
| --- | --- | --- |
| `MATCHDAY_PASSWORD` | *leer* | Team-Passwort. Leer = App ohne Login offen. |
| `PORT` | `8080` | Port im Container |
| `DATA_DIR` | `/data` im Image, sonst `./data` | Ablage für die Daten |
| `TZ` | `UTC` | Zeitzone |

### Team-Passwort

Ist `MATCHDAY_PASSWORD` gesetzt, zeigt Matchday eine Login-Seite, die nur nach dem Passwort fragt. Einen Benutzernamen gibt es nicht.

- Nach dem Login bleibt das Gerät **ein Jahr** angemeldet (signiertes, `HttpOnly` Cookie).
- Abmelden: *Team → Einstellungen → Zugang*.
- Neues Passwort setzen: Alle Geräte werden abgemeldet.
- Nach 10 Fehlversuchen in 15 Minuten wird ein Gerät kurz gesperrt.

## Update und Sicherung

```bash
docker compose pull && docker compose up -d
```

Die Daten in `data/` bleiben bei Updates erhalten. `latest` folgt immer dem neuesten Stand von `main`. Wer eine feste Version will, nimmt statt `latest` den Tag `sha-<commit>`.

Alles Wichtige liegt in `data/`, diesen Ordner zu sichern genügt:

| Datei | Inhalt |
| --- | --- |
| `matchday.json` | Team, Spieler, Spielformat, Spieltage |
| `matchday.json.bak` | Stand beim letzten Start |
| `session.key` | Schlüssel für die Logins |

In der App gibt es außerdem unter *Team → Einstellungen → Daten* „Sicherung herunterladen“ und „Sicherung einspielen“.

## Spielformat

Die Reihenfolge der Spiele (Doppel, Einzel, Goalie, Wahlspiel) ist unter *Team → Einstellungen → Spielformat* frei einstellbar.

Ein **Wahlspiel** wird am Spieltag als 1× Doppel, 2× Einzel oder 2× Goalie gespielt. Pro Wahlspiel wird festgelegt, ob Heim oder Gast entscheidet. Entscheidet euer Team, kann Matchday die beste Variante selbst bestimmen („Auto“).

> [!IMPORTANT]
> Die Voreinstellung (je Hälfte 7 Positionen, davon 2 Wahlspiele) ist ein Platzhalter. Passt sie an die Regeln eurer Liga an.

## So entsteht die Aufstellung

Der Optimierer ([`public/js/optimizer.js`](public/js/optimizer.js)) läuft direkt im Browser. Er probiert per *Simulated Annealing* einige zehntausend Varianten durch und braucht dafür auf dem Handy unter einer Sekunde. Der Regler **Ernst ↔ Spaß** verschiebt die Gewichte:

| Faktor | Ernst | Spaß |
| --- | :---: | :---: |
| Positionswunsch hinten/vorne im Doppel | stark | schwächer |
| Chemie der Doppelpartner | stark | schwächer |
| Vorliebe Einzel/Doppel/Goalie, früh/spät | mittel | schwächer |
| Pausenbedarf (Spiele direkt hintereinander) | ja | ja |
| Gleichmäßige Verteilung der Spiele | nach Vorliebe | möglichst gleich |
| Neue Doppel, auch über frühere Spieltage | – | stark |
| Jede Person probiert verschiedene Spieltypen | – | Bonus |
| Zufall (jede Generierung etwas anders) | minimal | deutlich |

**Harte Regeln**, die nie gebrochen werden: niemand zweimal im selben Spiel, Verfügbarkeit („nur 1. Hälfte“), optionales Spiele-Limit pro Person, gesperrte Spiele bleiben, wie sie sind.

Wer danach von Hand tauscht, bekommt die Änderung sofort zu sehen. Das Spiel wird automatisch gesperrt und bleibt beim Neu-Generieren erhalten. Passt eine Änderung nicht zu einer Vorliebe, erscheint ein dezenter Hinweis.

## Projektaufbau

```text
server.js              HTTP-Server, API, Login, JSON-Speicher (nur Node-Bordmittel)
public/
  index.html           App-Hülle
  login.html           Login-Seite
  css/app.css          Design-System und alle Komponenten
  js/
    app.js             Router und Event-Delegation
    store.js           Zustand und API-Aufrufe
    optimizer.js       Aufstellungs-Optimierer
    views/             Team, Spieler, Spieltag, Aufstellung, Statistik, Einstellungen
test/                  Tests für den Optimierer (node --test)
Dockerfile             node:22-alpine, läuft als Benutzer node
.github/               CI, Deploy nach ghcr.io, Branch-Regel für main
```

Kein Framework, kein Build-Schritt, keine Abhängigkeiten: Was im Repo liegt, läuft so im Browser.

## Entwicklung

```bash
node server.js     # http://localhost:8080, Daten in ./data
npm test           # Optimierer-Tests
```

Auf `main` wird nicht direkt gepusht. Jede Änderung kommt über einen eigenen Branch und einen Pull Request:

```bash
git switch -c feature/kurze-beschreibung   # oder bugfix/...
git push -u origin feature/kurze-beschreibung
```

| Workflow | Wann | Was |
| --- | --- | --- |
| [`ci.yml`](.github/workflows/ci.yml) | jeder Pull Request | Syntax-Check, Tests, Probe-Build des Images mit Start-Test |
| [`deploy.yml`](.github/workflows/deploy.yml) | Merge auf `main` | Tests, Image für amd64 + arm64 bauen, nach `ghcr.io` pushen |

Die Branch-Regel für `main` liegt in [`.github/rulesets/main.json`](.github/rulesets/main.json): nur per Pull Request, CI muss grün sein, kein Force-Push, nicht löschbar. Einspielen unter *Settings → Rules → Rulesets*, beim Button *New ruleset* den Pfeil öffnen und *Import a ruleset* wählen.

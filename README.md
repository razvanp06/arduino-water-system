# Site – Sistem automat de udare (Arduino Mega 2560)

Un site care arată în timp real starea sistemului de udare: valoarea senzorului, dacă solul trebuie udat, starea releului/LED-ului, pragul, istoricul, statistici și jurnalul de evenimente. Toate datele sunt salvate într-o **bază de date Postgres (Neon)**.

## Cum circulă datele

```
Senzor → Arduino Mega ──USB──> bridge (pe calculator) ──HTTPS──> site pe Vercel ──> baza de date Postgres
                     <──USB── pragul nou  <────────────────── pragul salvat pe site
```

Arduino Mega nu are internet, deci un program mic (**bridge**, din `bridge/`) rulează pe calculatorul la care e conectat prin USB. Bridge-ul:

1. citește ce afișează Arduino pe serial (aceleași valori pe care le vedeai în Serial Monitor);
2. le trimite la site la fiecare 2 secunde, iar o schimbare de stare (uscat ↔ umed) o trimite imediat;
3. primește înapoi pragul salvat pe site și, dacă e diferit, îl trimite la Arduino.

Arduino-ul decide singur când pornește releul, deci sistemul merge și fără calculator sau internet. Site-ul doar afișează ce se întâmplă.

> Cât timp rulează bridge-ul, **Serial Monitor din Arduino IDE trebuie să fie închis**, fiindcă doar un program poate folosi portul o dată. Bridge-ul afișează oricum valorile în terminal.

## Baza de date

Tabelele se creează automat la prima cerere (vezi `lib/db.js`):

| Tabel | Ce conține |
|---|---|
| `readings` | fiecare citire: `value` (0–1023), `threshold` (pragul folosit de Arduino), `watering` (releu pornit?), `created_at` |
| `settings` | un singur rând cu `dry_threshold`, pragul dorit, care se poate schimba de pe site |
| `events` | jurnal: `arduino_online`, `watering_on`, `watering_off`, `threshold_changed` |

Citirile mai vechi de 30 de zile se șterg automat.

## API

| Metodă | Rută | Rol |
|---|---|---|
| `POST` | `/api/readings` | bridge-ul trimite o citire (necesită `INGEST_KEY`) și primește înapoi pragul |
| `GET` | `/api/status?range=10m\|1h\|24h\|7d` | tot ce afișează pagina |
| `GET` / `PUT` | `/api/settings` | citire / schimbare prag (`PUT` necesită `ADMIN_PASSWORD`) |

## Sketch-ul Arduino

Sunt două variante:

- **Sketch-ul actual** (cel care face doar `Serial.println(value)`) merge fără modificări. Site-ul calculează singur „uscat/umed” pe baza pragului. Nu poți schimba pragul de pe site, pentru că sketch-ul nu ascultă pe serial.
- **`arduino/udare_web/udare_web.ino`** e același sketch cu două adăugiri: trimite `valoare,releu,prag` (de exemplu `87,1,100`) și acceptă un prag nou pe serial. Cu el, site-ul arată starea reală a releului și poate schimba pragul.

Dacă la Testul 2 se dovedește că releul e activ pe LOW și inversezi HIGH/LOW, site-ul rămâne corect. El arată dacă *udarea* e pornită, nu nivelul pinului.

## Publicare pe Vercel

1. Urcă folderul `site` pe GitHub. Folderele `bridge/` și `arduino/` nu se publică pe Vercel (sunt excluse prin `.vercelignore`).
2. Pe [vercel.com](https://vercel.com): **Add New → Project**, alegi repo-ul și apeși Deploy. Framework-ul (Next.js) e detectat automat.
3. În proiect: **Storage → Create Database → Neon (Postgres)** → Connect. Asta setează automat `DATABASE_URL`.
4. **Settings → Environment Variables**, adaugi:
   - `INGEST_KEY`: un șir lung și aleator (de exemplu rezultatul comenzii `openssl rand -hex 24`)
   - `ADMIN_PASSWORD`: parola pentru schimbarea pragului de pe site
5. **Deployments → Redeploy**, ca să se aplice variabilele.

## Pornirea bridge-ului (pe calculatorul cu Arduino)

```bash
cd bridge
npm install
cp .env.example .env      # completezi SITE_URL (adresa de pe Vercel) și INGEST_KEY
npm start                 # cu Arduino real (portul e detectat automat)
npm run simulate          # fără Arduino, cu date simulate (bun pentru test sau prezentare)
```

Pe Linux, utilizatorul trebuie să fie în grupul `dialout` ca să poată citi portul (`/dev/ttyACM0`). Dacă portul nu e găsit automat, pune `SERIAL_PORT=/dev/ttyACM0` (pe Windows `SERIAL_PORT=COM3`) în `bridge/.env`.

## Rulare locală (opțional)

```bash
docker run -d --name udare-pg -e POSTGRES_PASSWORD=pg -p 55432:5432 postgres:17
cp .env.example .env.local   # DATABASE_URL=postgres://postgres:pg@localhost:55432/postgres
npm install
npm run dev                  # http://localhost:3000
cd bridge && SITE_URL=http://localhost:3000 npm run simulate
```

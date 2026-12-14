# OpenCode Wrapped

OpenCode kullan?m ge?mi?ini **Spotify Wrapped** tarz?nda bir y?ll?k hikayeye d?n??t?ren, tamamen lokal ?al??an k???k bir uygulama.

Bu proje, yereldeki OpenCode ge?mi?ini okur ve ?unlar? i?eren ??k bir HTML "Wrapped" sayfas? ?retir:
- y?l i?i toplam saat / aktif g?n / prompt say?s?
- en ?ok kullan?lan model
- en ?ok kullan?lan ara?lar (tool usage)
- en yo?un g?n / en uzun oturum
- saatlere g?re ?al??ma al??kanl???
- "receipts" (please/thanks/pushback vb.)
- OpenCode ki?ilik kart?
- payla??labilir **1080x1920** ?zet kart

> Her ?ey bilgisayar?nda ?al???r. Hi?bir veri upload edilmez.

## ?rnek G?rseller

| Kapak | Receipts | Personality | Top Tools |
|---|---|---|---|
| ![Cover](docs/cover.png) | ![Receipts](docs/receipts.png) | ![Personality](docs/personality.png) | ![Tools](docs/tools.png) |

> Not: G?rseller ?rnek ama?l?d?r. Sen ?al??t?r?nca kartlar kendi OpenCode istatistiklerine g?re olu?ur.

## Nas?l ?al???r?

Uygulama OpenCode'un yerel SQLite veritaban?n? okur:

- Windows: `C:\Users\<kullan?c?>\.local\share\opencode\opencode.db`
- Genel: `~/.local/share/opencode/opencode.db`

Bu DB i?indeki session / message / part kay?tlar?ndan y?l bazl? istatistik ??kar?r ve tek dosyal?k bir HTML raporu olu?turur.

## Gereksinimler

- **Node.js 22+ ?nerilir** (script `node:sqlite` kullan?r)
  - Node 18/20 baz? kurulumlarda `node:sqlite` i?ermeyebilir.
- OpenCode kurulu ve daha ?nce kullan?lm?? olmal? (lokal DB olu?mu? olmal?)
- Git (klonlamak i?in)

Node kontrol?:

```bash
node --version
```

## Kurulum

### 1) Repoyu klonla

```bash
git clone https://github.com/bnmert0/opencode-wrapped.git
cd opencode-wrapped
```

### 2) (Opsiyonel) ??kt? klas?r?n? kontrol et

Varsay?lan ??kt? klas?r?: `~/opencode-wrapped/`

?stersen `--out` ile ?zel klas?r verebilirsin.

## ?al??t?rma

### En basit kullan?m

```bash
node scripts/wrapped.mjs
```

Bu komut:
- mevcut y?l? baz al?r
- OpenCode DB'sini okur
- `~/opencode-wrapped/opencode-wrapped-<YIL>.html` ve `.json` ?retir
- taray?c?da a?ar (Windows/macOS/Linux)

### ?nerilen kullan?m (?zel isim + ?zel ??kt?)

```bash
node scripts/wrapped.mjs --year 2026 --name "Ad?n" --out ./out --no-open
```

### Parametreler

- `--year <YIL>`: Hangi y?l?n wrapped'? ?retilecek (varsay?lan: bulundu?un y?l)
- `--name <?S?M>`: Kapak/kart ?zerinde g?r?necek isim (varsay?lan: git user / OS kullan?c? ad?)
- `--out <KLAS?R>`: ??kt? klas?r? (varsay?lan: `~/opencode-wrapped/`)
- `--no-open`: Olu?turduktan sonra taray?c?da otomatik a?ma

### ?rnekler

```bash
# 2026 wrapped
node scripts/wrapped.mjs --year 2026

# Otomatik a?madan ?ret
node scripts/wrapped.mjs --year 2025 --no-open

# ??kt?y? proje i?ine yaz
node scripts/wrapped.mjs --year 2026 --out ./out
```

## ??kt?lar

?al??t?r?nca iki dosya olu?ur:

- `opencode-wrapped-<YIL>.html` ? Hikaye sayfas? (tek dosya, payla?mas? kolay)
- `opencode-wrapped-<YIL>.json` ? Ham istatistik ?zeti

?rnek:

```text
out/
  opencode-wrapped-2026.html
  opencode-wrapped-2026.json
```

HTML dosyas?n? ?ift t?klay?p tekrar a?abilirsin.

## Ortam De?i?kenleri

### `OPENCODE_DB`

OpenCode DB yolu farkl?ysa elle verebilirsin:

**Windows (PowerShell):**
```powershell
$env:OPENCODE_DB="C:\Users\KULLANICI\.local\share\opencode\opencode.db"
node scripts/wrapped.mjs --year 2026
```

**macOS / Linux:**
```bash
OPENCODE_DB="$HOME/.local/share/opencode/opencode.db" node scripts/wrapped.mjs --year 2026
```

## Gizlilik

- Veriler **lokalden** okunur.
- Hi?bir ?ey bir sunucuya g?nderilmez.
- ?retilen HTML dosyas? lokale kaydedilir.
- Payla?madan ?nce kendi ??kt?n? g?zden ge?irmen yine de iyi olur.

## Proje Yap?s?

```text
.
?? assets/
?  ?? template.html          # Wrapped aray?z ?ablonu (HTML/CSS/JS)
?  ?? ais-logo-*.png         # Logo dosyalar?
?? docs/                     # README ?rnek g?rselleri
?? scripts/
?  ?? wrapped.mjs            # Ana script (OpenCode DB -> JSON + HTML)
?  ?? common.mjs             # Ortak yard?mc? fonksiyonlar
?? README.md
?? LICENSE
```

## GitHub'a Y?kleme

Bu klas?r? kendi GitHub repona koymak i?in:

```bash
git init
git add .
git commit -m "feat: add opencode wrapped"
git branch -M main
git remote add origin https://github.com/KULLANICI_ADIN/opencode-wrapped.git
git push -u origin main
```

GitHub'da ?nce bo? bir repo olu?tur (README'siz), sonra yukar?daki komutlar? ?al??t?r.

## S?k Sorunlar

### `No OpenCode database found...`
OpenCode DB bulunamad? demektir. Kontrol et:

```powershell
# Windows PowerShell
Test-Path "$env:USERPROFILE\.local\share\opencode\opencode.db"
```

E?er dosya ba?ka yerdaysa `OPENCODE_DB` env de?i?keni ile yolu ver.

### `node:sqlite` / SQLite hatas?
Node s?r?m?n eski olabilir. Node 22+ kurup tekrar dene:

```bash
node --version
```

### "No OpenCode sessions from <year> were found..."
Se?ti?in y?lda kay?t yok olabilir. Bir ?nceki y?l? dene:

```bash
node scripts/wrapped.mjs --year 2025
```

### Sayfa a??lmad?
`--no-open` kulland?ysan normaldir. ??kt?daki HTML yolunu taray?c?da a?:
- `.../opencode-wrapped-2026.html`

## Notlar

- "Value / de?er" alan?, bilinen model fiyatlar?na g?re **yakla??k** hesaplan?r; ger?ek faturan de?ildir.
- ?cretsiz/bilinmeyen modeller i?in maliyet 0 g?r?nebilir.
- Bu proje, Wrapped tarz? y?ll?k ?zet fikrinden esinlenerek OpenCode i?in uyarlanm??t?r.

## Lisans

MIT. `assets/` i?indeki AIS logosu AI Automation Society markas?d?r ve MIT lisans? kapsam?na girmez.

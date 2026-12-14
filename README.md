# OpenCode Wrapped

OpenCode kullanım geçmişini **Spotify Wrapped** tarzında bir yıllık hikayeye dönüştüren, tamamen lokal çalışan küçük bir uygulama.

Bu proje, yereldeki OpenCode geçmişini okur ve şunları içeren şık bir HTML "Wrapped" sayfası üretir:
- yıl içi toplam saat / aktif gün / prompt sayısı
- en çok kullanılan model
- en çok kullanılan araçlar (tool usage)
- en yoğun gün / en uzun oturum
- saatlere göre çalışma alışkanlığı
- "receipts" (please/thanks/pushback vb.)
- OpenCode kişilik kartı
- paylaşılabilir **1080x1920** özet kart

> Her şey bilgisayarında çalışır. Hiçbir veri upload edilmez.

## Örnek Görseller

| Kapak | Receipts | Personality | Top Tools |
|---|---|---|---|
| ![Cover](docs/cover.png) | ![Receipts](docs/receipts.png) | ![Personality](docs/personality.png) | ![Tools](docs/tools.png) |

> Not: Görseller örnek amaçlıdır. Sen çalıştırınca kartlar kendi OpenCode istatistiklerine göre oluşur.

## Nasıl Çalışır?

Uygulama OpenCode'un yerel SQLite veritabanını okur:

- Windows: `C:\Users\<kullanıcı>\.local\share\opencode\opencode.db`
- Genel: `~/.local/share/opencode/opencode.db`

Bu DB içindeki session / message / part kayıtlarından yıl bazlı istatistik çıkarır ve tek dosyalık bir HTML raporu oluşturur.

## Gereksinimler

- **Node.js 22+ önerilir** (script `node:sqlite` kullanır)
  - Node 18/20 bazı kurulumlarda `node:sqlite` içermeyebilir.
- OpenCode kurulu ve daha önce kullanılmış olmalı (lokal DB oluşmuş olmalı)
- Git (klonlamak için)

Node kontrolü:

```bash
node --version
```

## Kurulum

### 1) Repoyu klonla

```bash
git clone https://github.com/bnmert0/opencode-wrapped.git
cd opencode-wrapped
```

### 2) (İsteğe bağlı) Çıktı klasörünü kontrol et

Varsayılan çıktı klasörü: `~/opencode-wrapped/`

İstersen `--out` ile özel klasör verebilirsin.

## Çalıştırma

### Windows için tek tık (bilgisi olmayanlar için)

1. Bu projeyi indirin (GitHub'da **Code > Download ZIP** veya `git clone`)
2. ZIP ise klasöre çıkarın
3. `calistir.bat` dosyasına çift tıklayın

`calistir.bat` Node.js kontrolü yapar, wrapped'i üretir ve çıktı klasörünü açılabilir hale getirir.

> Not: Node.js yoksa önce https://nodejs.org/ adresinden Node.js 22+ kurun.

### En basit kullanım (terminal)

```bash
node scripts/wrapped.mjs
```

Bu komut:
- mevcut yılı baz alır
- OpenCode DB'sini okur
- `~/opencode-wrapped/opencode-wrapped-<YIL>.html` ve `.json` üretir
- tarayıcıda açar (Windows/macOS/Linux)

### Önerilen kullanım (özel isim + özel çıktı)

```bash
node scripts/wrapped.mjs --year 2026 --name "Adın" --out ./out --no-open
```

### Parametreler

- `--year <YIL>`: Hangi yılın wrapped'ı üretilecek (varsayılan: bulunduğun yıl)
- `--name <İSİM>`: Kapak/kart üzerinde görünecek isim (varsayılan: git user / OS kullanıcı adı)
- `--out <KLASÖR>`: Çıktı klasörü (varsayılan: `~/opencode-wrapped/`)
- `--no-open`: Oluşturduktan sonra tarayıcıda otomatik açma

### Örnekler

```bash
# 2026 wrapped
node scripts/wrapped.mjs --year 2026

# Otomatik açmadan üret
node scripts/wrapped.mjs --year 2025 --no-open

# Çıktıyı proje içine yaz
node scripts/wrapped.mjs --year 2026 --out ./out
```

## Çıktılar

Çalıştırınca iki dosya oluşur:

- `opencode-wrapped-<YIL>.html` → Hikaye sayfası (tek dosya, paylaşması kolay)
- `opencode-wrapped-<YIL>.json` → Ham istatistik özeti

Örnek:

```text
out/
  opencode-wrapped-2026.html
  opencode-wrapped-2026.json
```

HTML dosyasını çift tıklayıp tekrar açabilirsin.

## Ortam Değişkenleri

### `OPENCODE_DB`

OpenCode DB yolu farklıysa elle verebilirsin:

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
- Hiçbir şey bir sunucuya gönderilmez.
- Üretilen HTML dosyası lokale kaydedilir.
- Paylaşmadan önce kendi çıktını gözden geçirmen yine de iyi olur.

## Proje Yapısı

```text
.
├─ assets/
│  ├─ template.html          # Wrapped arayüz şablonu (HTML/CSS/JS)
│  └─ ais-logo-*.png         # Logo dosyaları
├─ docs/                     # README örnek görselleri
├─ scripts/
│  ├─ wrapped.mjs            # Ana script (OpenCode DB -> JSON + HTML)
│  └─ common.mjs             # Ortak yardımcı fonksiyonlar
├─ README.md
└─ LICENSE
```

## GitHub'a Yükleme

Bu klasörü kendi GitHub repona koymak için:

```bash
git init
git add .
git commit -m "feat: add opencode wrapped"
git branch -M main
git remote add origin https://github.com/KULLANICI_ADIN/opencode-wrapped.git
git push -u origin main
```

GitHub'da önce boş bir repo oluştur (README'siz), sonra yukarıdaki komutları çalıştır.

## Sık Sorunlar

### `No OpenCode database found...`
OpenCode DB bulunamadı demektir. Kontrol et:

```powershell
# Windows PowerShell
Test-Path "$env:USERPROFILE\.local\share\opencode\opencode.db"
```

Eğer dosya başka yerdaysa `OPENCODE_DB` env değişkeni ile yolu ver.

### `node:sqlite` / SQLite hatası
Node sürümün eski olabilir. Node 22+ kurup tekrar dene:

```bash
node --version
```

### "No OpenCode sessions from <year> were found..."
Seçtiğin yılda kayıt yok olabilir. Bir önceki yılı dene:

```bash
node scripts/wrapped.mjs --year 2025
```

### Sayfa açılmadı
`--no-open` kullandıysan normaldir. Çıktıdaki HTML yolunu tarayıcıda aç:
- `.../opencode-wrapped-2026.html`

## Notlar

- "Value / değer" alanı, bilinen model fiyatlarına göre **yaklaşık** hesaplanır; gerçek faturan değildir.
- Ücretsiz/bilinmeyen modeller için maliyet 0 görünebilir.
- Bu proje, Wrapped tarzı yıllık özet fikrinden esinlenerek OpenCode için uyarlanmıştır.

## Lisans

MIT. `assets/` içindeki AIS logosu AI Automation Society markasıdır ve MIT lisansı kapsamına girmez.

# Serenity Cafe — web sitesi

Serenity Cafe'nin (Harbiye, Defne / Hatay) tanıtım ve yasal metin sitesi. Uygulama mağazalarına verilen **gizlilik politikası**, **hesap silme** ve **kullanım koşulları** adresleri bu sitededir.

- Vite + React 19 + TypeScript + Tailwind CSS v4
- Tüm sayfalar build sırasında **statik HTML** olarak üretilir. Tarayıcıya JavaScript gönderilmez; sayfalar JS kapalıyken de eksiksiz çalışır.
- Çerez, analitik ve reklam izleyicisi yoktur. Yazı tipleri (Playfair Display, Manrope) `@fontsource` paketlerinden kendi sunucumuzdan yüklenir.

## Kurulum ve geliştirme

```bash
npm install
npm run dev        # http://localhost:5174 (geliştirmede sayfalar tarayıcıda çizilir)
npm run dev:panel  # yönetim paneli: http://localhost:5173/serenity-p/
npm run build      # tsc + vite build + SSR build + scripts/prerender.mjs → dist/, ardından panel → dist/serenity-p/
npm run preview    # dist/ klasörünü http://localhost:4173 adresinde sunar
```

Node 20 veya üstü gerekir.

## Yönetim paneli (`/serenity-p/`)

Kafe yönetim paneli bu projenin içindedir: kaynak `panel/`, yapılandırma `vite.panel.config.ts`, yayın adresi
`/serenity-p/`. Ortam değişkenleri (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`) proje kökündeki `.env.local`
dosyasından okunur; şablon `.env.example`. Ayrıntılar: [`panel/README.md`](panel/README.md).
`npm run check:rpc` panelin veritabanı çağrılarını `../serentycafe-app/supabase` şemasıyla karşılaştırır.

## Sayfalar

| Yol | Sayfa |
|---|---|
| `/` | Ana sayfa (hikâye, imza ürünler, Huzur Kartı, uygulama, ziyaret, SSS) |
| `/menu/` | Menü (fiyatlar bilgi amaçlıdır) |
| `/uygulama/` | Uygulama tanıtımı ve mağaza düğmeleri |
| `/iletisim/` | İletişim, KVKK başvurusu, işletme bilgileri |
| `/kullanim-kosullari/` | Kullanım Koşulları |
| `/gizlilik-politikasi/` | Gizlilik Politikası |
| `/kvkk-aydinlatma-metni/` | KVKK Aydınlatma Metni |
| `/acik-riza-metni/` | Açık Rıza ve Ticari Elektronik İleti Metni |
| `/cerez-politikasi/` | Çerez Politikası |
| `/topluluk-kurallari/` | Topluluk Kuralları |
| `/hesap-silme/` | Hesap Silme (Google Play "Hesap silme URL'si") |
| `/app-download` | QR/afiş bağlantısı: telefona göre mağazaya yönlendirir |

Build ayrıca `sitemap.xml`, `robots.txt` ve `404.html` üretir.

## Yayından önce doldurulacaklar (`site.config.mjs`)

Sitedeki tüm işletme ve şirket bilgileri tek dosyadan gelir: **`site.config.mjs`**. `null` bırakılan alanlar sitede ve yasal metinlerde kırmızı kesik çerçeveli **"[… girilecek]"** işaretiyle görünür ve her build'de büyük bir uyarı yazdırılır.

| Alan | Açıklama |
|---|---|
| `company.legalName` | Vergi levhasındaki tam ticari unvan (şahıs işletmesiyse ad soyad) |
| `company.address` | Tebligata elverişli açık adres |
| `company.taxOffice`, `company.taxNumber` | Vergi dairesi ve numarası |
| `company.email` | KVKK başvuruları ve hesap silme talepleri için e-posta (ör. `kvkk@serenitycafetr.com`) |
| `company.phone` | Şirket telefonu (şu an kafe telefonu) |
| `siteUrl` | Alan adı (`https://serenitycafetr.com`); canonical, sitemap ve yasal metinler buradan beslenir |
| `app.appStoreUrl`, `app.googlePlayUrl` | Mağaza bağlantıları (aşağıya bakın) |

Mağaza incelemesine göndermeden önce `npm run build` çıktısında uyarı kalmadığından emin olun.

## Mağaza bağlantıları

Bağlantılar `null` iken düğmeler **"Yakında"** yazar ve `/app-download` → `/uygulama/` yönlenir. Uygulama yayımlanınca:

1. `site.config.mjs` → `app.appStoreUrl` ve `app.googlePlayUrl` alanlarını doldurun.
2. `npm run build` ile yeniden derleyin. `/app-download/` sayfası telefonu tanıyıp mağaza uygulamasına yönlendirir (`public/app-download.js`).

Mağaza formlarına verilecek adresler:

- Gizlilik politikası URL'si (App Store ve Google Play): `https://<alan-adı>/gizlilik-politikasi/`
- Hesap silme URL'si (Google Play → Veri güvenliği): `https://<alan-adı>/hesap-silme/`
- Kullanım koşulları / EULA: `https://<alan-adı>/kullanim-kosullari/`
- Destek URL'si (App Store): `https://<alan-adı>/iletisim/`

## Yasal metinler ve güncelleme süreci

Metinler `src/content/legal/<slug>.md` dosyalarındadır. Biçim **mobil uygulamayla ortaktır** (uygulamanın Supabase seed betiği aynı dosyaları ve aynı `site.config.mjs`'i okur):

```
---
slug: gizlilik-politikasi
title: Gizlilik Politikası
version: 1.0
updated: 2026-12-10
---
```

Gövde düz CommonMark'tır (`##`/`###` başlıklar, paragraflar, `-` ve `1.` listeleri, `**kalın**`, `[bağlantı](adres)`); HTML ve tablo kullanılmaz. Şirket bilgileri yer tutucuyla yazılır ve build sırasında doldurulur: `{{company.legalName}}`, `{{company.address}}`, `{{company.email}}`, `{{company.phone}}`, `{{company.taxOffice}}`, `{{company.taxNumber}}`, `{{siteUrl}}`, `{{app.name}}`. Bilinmeyen bir yer tutucu build'i durdurur. Değeri eksik bir yer tutucu bir bağlantının adresindeyse (ör. `mailto:{{company.email}}`) bağlantı kaldırılır, yalnızca işaret metni kalır.

Bir metni değiştirirken:

1. `.md` dosyasını düzenleyin.
2. Frontmatter'da **`version`** değerini artırın (küçük düzeltme 1.0 → 1.1, esaslı değişiklik 1.x → 2.0) ve **`updated`** tarihini (YYYY-MM-DD) güncelleyin. Sitede "Son güncelleme" ve sürüm buradan gösterilir.
3. `npm run legal:check` ile özeti görün, `npm run build` ile siteyi üretin.
4. Mobil uygulamanın seed betiğini çalıştırarak aynı sürümü veritabanına yükleyin. Kullanım Koşulları veya Gizlilik Politikası esaslı biçimde değiştiyse, metinde yazdığı gibi kullanıcılara uygulama içinde/e-postayla önceden duyurun.

### Uygulama tarafı için yardımcı: `scripts/legal.mjs`

Saf Node modülüdür (TypeScript/Vite gerektirmez):

```js
import { loadLegalDocs } from "../serentycafe-landing/scripts/legal.mjs";

const docs = loadLegalDocs();
// [{ slug, title, version, updated, markdown }]  — yer tutucular doldurulmuş, sıralı
```

Ayrıca `missingConfigFields()`, `fillPlaceholders(markdown)`, `parseFrontmatter(source)`, `LEGAL_DIR`, `LEGAL_ORDER` dışa aktarılır. `loadLegalDocs({ config, dir })` ile farklı bir config veya klasör verilebilir.

## Cloudflare Workers'a yayınlama

Site ve panel tek Worker'dır (`serenty-landing`). Ayarlar `wrangler.jsonc` dosyasındadır.

Git bağlantılı yayın (Workers Builds) → Worker → **Settings → Build**:

1. **Root directory:** `serentycafe-landing` (depo kökü bu klasörse boş bırakın)
2. **Build command:** `npm run build`
3. **Deploy command:** `npx wrangler deploy`
4. **Build variables:** `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (yalnız panel kullanır; derleme sırasında pakete girer, çalışma zamanı değişkeni olarak eklemek yetmez).
5. **R2 bucket:** Cloudflare → R2 → **Create bucket** → adı `serenity-media` (konum: Automatic). Worker'a `wrangler.jsonc` → `r2_buckets` ile `MEDIA` adıyla bağlanır; S3 erişim anahtarı gerekmez, oluşturmayın.
6. **Domains & Routes:** `serenitycafetr.com` ve `www.serenitycafetr.com` (alan adı `site.config.mjs` → `siteUrl` ile aynı olmalı).

Elle yayın: `npx wrangler login`, ardından `npm run deploy`. Yerelde Cloudflare davranışıyla deneme: `npm run build && npm run cf:dev`.

- Sitenin güvenlik ve önbellek başlıkları `public/_headers` dosyasındadır (HSTS, CSP, X-Frame-Options, Permissions-Policy, nosniff, Referrer-Policy).
- `/serenity-p` istekleri `worker/index.js` kodundan geçer: bilinmeyen panel adresleri panelin `index.html`'ine düşer, panele kendi güvenlik başlıkları (Supabase bağlantısına izin veren CSP, `X-Robots-Tag: noindex`) eklenir.
- Bulunamayan site adreslerinde `404.html` gösterilir.
- Görseller (R2, `worker/media.js`): panel `POST /serenity-p/api/media?module=…&id=…` ile yükler (oturum token'ı + `has_panel_perm(modül, düzenleme)` yetkisi; panel görseli ≤1280px WebP'ye ~280 KB hedefle sıkıştırır, sunucu sınırı 2 MB, yalnız JPG/PNG/WebP, tür dosyanın baytlarından doğrulanır). Herkes `https://serenitycafetr.com/media/<modül>/<dosya>` adresinden okur (1 yıl önbellek). Eski Supabase Storage (`public-media`) görselleri çalışmaya devam eder.
- R2 bakımı (`worker/media-gc.js`): Supabase her ayın 1'i veritabanında geçen görsel listesini `POST /serenity-p/api/media/gc`'ye gönderir (başlık `x-gc-secret` = Worker sırrı **`MEDIA_GC_SECRET`**, Settings → Variables and Secrets). Kullanılmayan görsel ~2 ay sonra silinir; ayrıntı: mobil projede `docs/SUPABASE_SETUP.md` → "Görsel bakımı".

## Dosya yapısı

```
site.config.mjs            işletme, şirket, uygulama ve menü bilgileri (tek kaynak)
wrangler.jsonc             Cloudflare Worker ayarları
worker/index.js            panel (/serenity-p) yönlendirmesi ve başlıkları
worker/media.js            görsel yükleme/sunma (Cloudflare R2)
worker/media-gc.js         R2 bakımı: kullanılmayan görselleri temizler (Supabase cron, ayda bir)
public/_headers            sitenin güvenlik ve önbellek başlıkları
scripts/legal.mjs          yasal metin yükleyici (site + mobil seed)
scripts/markdown.mjs       bağımlılıksız Markdown → HTML
scripts/store-links.mjs    mağaza bağlantıları (/app-download)
scripts/prerender.mjs      sayfaları statik HTML'e çevirir
src/content/legal/*.md     yasal metinler
src/content/faq.ts         SSS (FAQPage JSON-LD de buradan)
src/pages/                 sayfalar
src/components/            Layout (header/footer), ortak bileşenler
src/seo.ts                 <head>, JSON-LD, sitemap, robots
src/styles.css             Tailwind tema tokenları ve yasal metin stilleri
public/img/                webp görseller
```

## Görseller

`public/img/home` ve `public/img/products` altındaki fotoğraflar mobil uygulamadaki temsili görsellerdir (CC0 / kamu malı; kaynaklar uygulamadaki `assets/home/CREDITS.md` ve `assets/products/CREDITS.md`). **Yayından önce kafenin kendi fotoğraflarıyla değiştirilmesi önerilir.** Oyun afişleri (`public/img/games`) Serenity Cafe tarafından sağlanmıştır; afişlerdeki karakterlerin lisans notları uygulama deposundaki `README.md` dosyasındadır (Çekirdek Avı'nın tanuki karakteri için yazardan kullanım teyidi alınmalıdır). Paylaşım görseli `public/og.jpg` (1200×630) ve ikonlar (`favicon.png`, `apple-touch-icon.png`, `icon-192/512.png`) kafe logosundan üretilmiştir.

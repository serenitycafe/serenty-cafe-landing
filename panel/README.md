# Serenity Cafe — Yönetim Paneli

> Panel, tanıtım sitesiyle aynı projededir (`serentycafe-landing`). Kaynak bu `panel/` klasöründedir;
> yayında **`/serenity-p/`** adresinde açılır (ör. `https://serenitycafetr.com/serenity-p/`).
> Tüm komutlar `serentycafe-landing` kökünden çalıştırılır. Aşağıdaki sayfa yolları (`/kasa`, `/qr-ekran` …)
> bu adrese göredir: `/serenity-p/kasa/`, `/serenity-p/qr-ekran/`.

Serenity Cafe (Harbiye, Defne / Hatay) sadakat uygulamasının web yönetim paneli.
Kasa QR ekranı, müşteri ekranı, müşteriler, sadakat, menü, kampanyalar, içerik, Günün Çarkı, oyunlar,
bildirimler, görüş & öneri, yasal metinler, ayarlar ve panel kullanıcıları buradan yönetilir.

- **Teknoloji:** Vite + React 19 + react-router 6 + @supabase/supabase-js + lucide-react + qrcode
- **Arka uç:** `serentycafe-app/supabase` (migrations, edge functions). Panel yalnız bu sözleşmeyi kullanır;
  veritabanı tarafında değişiklik gerekmez.
- **Fontlar:** Playfair Display + Manrope, `public/fonts` altında barındırılır (OFL lisansları aynı klasörde).

## Kurulum

```bash
cd serentycafe-landing
cp .env.example .env.local  # VITE_SUPABASE_ANON_KEY değerini doldur
npm install
npm run dev:panel           # http://localhost:5173/serenity-p/
```

Diğer komutlar:

| Komut | Ne yapar |
| --- | --- |
| `npm run build` | Siteyi `dist/`, ardından paneli `dist/serenity-p/` klasörüne derler |
| `npm run build:panel` | Yalnız paneli derler (`vite.panel.config.ts`) |
| `npm run check:rpc` | Paneldeki her `rpc()`, `from()`, CRUD sütunu ve edge function çağrısını `../serentycafe-app/supabase` ile karşılaştırır |

`check:rpc` farklı bir yoldaki şemaya karşı da çalışır: `SUPABASE_DIR=/yol/supabase npm run check:rpc`.

## Ortam değişkenleri

| Değişken | Açıklama |
| --- | --- |
| `VITE_SUPABASE_URL` | Supabase proje adresi (`https://bgvviteiakcdmssfsfvt.supabase.co`) |
| `VITE_SUPABASE_ANON_KEY` | Supabase **anon / publishable** anahtarı |

`VITE_` önekli değişkenler tarayıcı paketine gömülür; bu yüzden yalnız herkese açık anahtar kullanılır.
**service_role anahtarını asla panele koyma.** Güvenlik RLS politikaları ve panel yetkileriyle sağlanır.
Değişkenler eksikse panel açılışta yapılandırma hatası ekranı gösterir.

## İlk yönetici

1. Uygulamadan (ya da Supabase Auth panelinden) bir hesap oluştur.
2. Supabase SQL düzenleyicisinde:

```sql
update public.profiles set role = 'admin' where email = 'ornek@alanadi.com';
```

3. Bu hesapla panele giriş yap. Diğer personeli **Panel kullanıcıları** sayfasından ekle
   (şifre en az 10 karakter; büyük harf, küçük harf ve rakam).

## Yayın (Cloudflare Workers)

Panel, sitenin Cloudflare Worker'ıyla (`serenty-landing`) birlikte yayınlanır; ayrı proje gerekmez.
Kurulum adımları için üst klasördeki `README.md` → "Cloudflare Workers'a yayınlama" bölümüne bakın.

- `VITE_SUPABASE_URL` ve `VITE_SUPABASE_ANON_KEY` **derleme** değişkeni olarak tanımlanmalıdır (Workers Builds → Settings → Build).
- `worker/index.js`, `/serenity-p/*` adreslerini panelin `index.html` dosyasına düşürür ve panele özel güvenlik
  başlıklarını (CSP `script-src 'self'`, `X-Frame-Options: DENY`, HSTS, `X-Robots-Tag: noindex`) ekler.
  Sitenin sıkı CSP'si (`connect-src 'self'`) panele uygulanmaz; panel Supabase'e bağlanabilir.

### Edge function CORS — `PANEL_ORIGINS`

`panel-users` ve `send-notification` fonksiyonları tarayıcıdan çağrılır ve yalnız izinli kökenleri kabul eder.
Panelin yayın adresini Supabase secret olarak ekle (virgülle ayrılmış, sonda `/` olmadan):

```bash
supabase secrets set PANEL_ORIGINS="https://serenitycafetr.com,http://localhost:5173"
```

Tanımlı değilse yalnız `http://localhost:5173` ve `http://localhost:4173` kabul edilir; canlı panelde
kullanıcı oluşturma, şifre sıfırlama, hesap silme ve bildirim gönderme CORS hatası verir.

## Kasa ve müşteri ekranı

- **Kasa QR (`/kasa`)**: yaprak sayısı (1–10) ve isteğe bağlı not seçilir → `issue_qr_token` tek kullanımlık QR üretir.
  Süre dolunca ya da müşteri okutunca yeni QR kendiliğinden gelir. Okutma Realtime ile anında görünür;
  **ücretsiz kahve** ve **kupon** kullanımları büyük uyarıyla gösterilir (“Bu kahve için ücret alma” / “İndirimi uygula”).
  Telefonu olmayan ya da QR okutamayan müşteri için **Üye numarasıyla işlem** kutusu vardır.
- **Müşteri ekranı (`/qr-ekran`)**: “Müşteri ekranı” düğmesi ikinci monitörde (Presentation API ya da yeni pencere)
  açar. Bu sayfa Supabase'e bağlanmaz; QR'ı yalnız kasa sekmesinden `postMessage` ile alır.

## Modüller ve yetkiler

Yönetici (`role = 'admin'`) her şeyi görür. Personel (`role = 'staff'`) yalnız kendisine verilen modülleri görür;
her modül için **Görüntüle** ya da **Düzenle** verilebilir. Yetkiler sunucuda (`has_panel_perm`) denetlenir;
panel yalnız menüyü ve düğmeleri buna göre gizler.

| Modül | Sayfa | Görüntüle | Düzenle |
| --- | --- | --- | --- |
| `dashboard` | Gösterge paneli `/` | Günün özeti, bekleyen işler | — |
| `qr` | Kasa QR `/kasa` | Üye özeti, son işlemler | QR üretme, üye numarasıyla yaprak / ücretsiz kahve / kupon |
| `activity` | Kasa hareketleri `/hareketler` | Hareket listesi, CSV | — |
| `customers` | Müşteriler `/musteriler` | Liste, müşteri detayı | Yaprak / kahve düzeltme, kupon tanımlama, pasifleştirme |
| `loyalty` | Sadakat `/sadakat` | Seviyeler, rozetler, ayarlar | Seviye/rozet CRUD, `loyalty.*` `referral.*` `gift.*` ayarları |
| `analytics` | Analiz `/analiz` | Raporlar, CSV | — |
| `menu` | Menü `/menu` | Kategoriler, ürünler, öneriler | CRUD, görsel yükleme |
| `campaigns` | Kampanyalar `/kampanyalar` | Kampanyalar, fırsatlar | CRUD, görsel yükleme |
| `content` | İçerik `/icerik` | Journal, hikâyeler, işletme bilgileri | CRUD, `business.*` `home.*` ayarları |
| `wheel` | Günün Çarkı `/cark` | Ödüller, çark raporu | Ödül CRUD, `wheel.*` ayarları |
| `games` | Oyunlar `/oyunlar` | Liderlik tabloları, ödül geçmişi | Oyun düzenleme, ay birincilerini ödüllendirme, `games.*` ayarları |
| `notifications` | Bildirimler `/bildirimler` | Geçmiş, istatistik | Taslak, zamanlama, gönderim |
| `feedback` | Görüş & öneri `/gorus` | Konuşmalar | Yanıtlama, kapatma, atama |
| `legal` | Yasal metinler `/yasal` | Metinler | Metin düzenleme, `legal.terms_version` |
| `settings` | Ayarlar `/ayarlar` | Tüm ayarlar | Her ayarı düzenleme, yeni anahtar ekleme |
| `audit` | Denetim kaydı `/denetim` | İşlem kaydı | — |
| — | Panel kullanıcıları `/panel-kullanicilari` | Yalnız yönetici | Kullanıcı ekleme/silme, rol, yetki, şifre |

Ayar anahtarlarının modülü `public.setting_module()` ile belirlenir: `loyalty.* referral.* gift.*` → sadakat,
`wheel.*` → çark, `games.*` → oyunlar, `home.* business.*` → içerik, `legal.*` → yasal, diğerleri → ayarlar.

## Notlar

- Yasal metinlerin kanonik kopyaları aynı projedeki web sitesindedir (`src/content/legal`); panelde yapılan değişikliği
  siteye de taşı. Koşullarda esaslı değişiklikte `legal.terms_version` değerini artır — uygulama yeniden onay ister.
- Alkollü içecek ve tütün ürünleri (bira, nargile vb.) çarkta, kampanyada ya da bildirimde ödül/promosyon olarak
  kullanılamaz (4207 sayılı Kanun, mağaza kuralları).
- Kampanya türündeki bildirimlerin push'u yalnız pazarlama izni (ETK) veren müşterilere gider.

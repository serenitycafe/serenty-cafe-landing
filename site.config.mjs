// =============================================================================
// Serenity Cafe — site bilgileri (tek kaynak)
// =============================================================================
// Sitedeki TÜM işletme bilgileri, şirket (veri sorumlusu) kimliği, mağaza
// bağlantıları ve menü buradan gelir. Yasal metinlerdeki {{...}} yer tutucuları
// da buradan doldurulur (scripts/legal.mjs). Mobil uygulamanın Supabase seed
// betiği de aynı dosyayı okur. Değiştirdikten sonra `npm run build` yeterli.
//
// ⚠️  `null` bırakılan şirket alanları sitede ve yasal metinlerde
//     "[… girilecek]" işaretiyle görünür ve build sırasında UYARI verir.
//     Mağaza incelemesine göndermeden ÖNCE hepsini doldurun.
//     `mersis` ve `kep` için kayıt yoksa "" (boş metin) yazın: "—" olarak görünür.
// =============================================================================

export default {
  // Alan adı henüz teyit edilmedi. Değişirse burada güncelleyin
  // (canonical, sitemap, OG etiketleri ve yasal metinler buradan beslenir).
  siteUrl: "https://serenitycafe.com.tr",

  // Uygulama bilgileri
  app: {
    name: "Serenity Cafe",
    iosBundleId: "com.serenitycafe.app",
    androidPackage: "com.serenitycafe.app",
    // Mağaza bağlantıları henüz yok. null iken düğmeler "Yakında" yazar ve
    // /app-download → /uygulama/ yönlenir. Doldurduktan sonra: `npm run sync:vercel`
    // Örnek: "https://apps.apple.com/tr/app/serenity-cafe/id1234567890"
    appStoreUrl: null,
    // Örnek: "https://play.google.com/store/apps/details?id=com.serenitycafe.app"
    googlePlayUrl: null,
  },

  // Veri sorumlusu / işletmeci kimliği — yasal metinlerin tamamında kullanılır.
  company: {
    // Vergi levhasındaki TAM ünvan. Şahıs işletmesi: "Ad Soyad" ; şirket: "… Ltd. Şti."
    legalName: null,
    // Tabelada / uygulamada görünen ad
    tradeName: "Serenity Cafe",
    // Tebligata elverişli açık adres (mahalle, cadde/sokak, no, posta kodu, ilçe/il)
    address: null,
    taxOffice: null,
    taxNumber: null,
    mersis: null, // MERSİS no; şahıs işletmesiyse "" yazın
    email: null, // KVKK başvuruları ve hesap silme talepleri bu adrese gelir (ör. kvkk@serenitycafe.com.tr)
    kep: null, // KEP adresi; yoksa "" yazın
    phone: "0551 706 31 31",
  },

  // Kafe (ziyaretçi bilgileri)
  business: {
    name: "Serenity Cafe",
    slogan: "Keyfin en huzurlu hali.",
    neighborhood: "Harbiye Mah.",
    district: "Defne",
    city: "Hatay",
    address: "Harbiye Mah., Defne / Hatay",
    phone: "0551 706 31 31",
    phoneTel: "tel:+905517063131",
    mapsUrl: "https://maps.google.com/?q=Serenity+Cafe+Harbiye+Defne+Hatay",
    instagramUrl: "https://www.instagram.com/serentycafe/",
    instagramHandle: "serentycafe",
    hours: [
      { label: "Hafta içi", days: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"], open: "08:00", close: "00:00" },
      { label: "Hafta sonu", days: ["Saturday", "Sunday"], open: "09:00", close: "01:00" },
    ],
  },

  // Sadakat programı (uygulamadaki ayarlarla aynı olmalı)
  loyalty: {
    leavesPerFreeCoffee: 8,
    couponValidDays: 7,
    giftNoteMaxLength: 80,
    minimumAge: 13,
    inactiveAccountYears: 3,
    tiers: [
      { name: "Filiz", min: 0 },
      { name: "Defne", min: 15 },
      { name: "Zeytin", min: 40 },
      { name: "Çınar", min: 80 },
    ],
  },

  // ---------------------------------------------------------------------------
  // MENÜ — uygulamadaki örnek menüden (src/data/index.js → PRODUCTS).
  // Fiyatlar TL ve bilgi amaçlıdır; güncel fiyatlar kafededir.
  // photo: public/img/products/<photo>.webp
  // ---------------------------------------------------------------------------
  menu: [
    {
      id: "hot",
      title: "Sıcak Kahveler",
      items: [
        { id: "p1", name: "Serenity Latte", price: 135, photo: "p1", signature: true, desc: "Çift shot espresso, ipeksi süt köpüğü ve hafif vanilya. Evimizin imzası." },
        { id: "p2", name: "Flat White", price: 125, photo: "p2", desc: "Yoğun ristretto ve ince mikro köpük." },
        { id: "p3", name: "Türk Kahvesi", price: 85, photo: "p3", desc: "Közde pişmiş, yanında lokum ve su ile." },
        { id: "p4", name: "Americano", price: 105, photo: "p4", desc: "Espresso ve sıcak su, sade ve dengeli." },
        { id: "p5", name: "Fıstıklı Latte", price: 150, photo: "p5", signature: true, desc: "Antep fıstığı sosu, espresso ve süt. Üzerinde fıstık kırığı." },
        { id: "p6", name: "Mocha", price: 140, photo: "p6", desc: "Belçika çikolatası, espresso ve süt köpüğü." },
      ],
    },
    {
      id: "cold",
      title: "Soğuk İçecekler",
      items: [
        { id: "p7", name: "Iced Latte", price: 140, photo: "p7", desc: "Buz, espresso ve soğuk süt. Yaz klasiği." },
        { id: "p8", name: "Cold Brew", price: 145, photo: "p8", desc: "18 saat soğuk demleme, düşük asidite." },
        { id: "p9", name: "Matcha Iced Latte", price: 155, photo: "p9", desc: "Seremoni matcha, buz ve süt." },
        { id: "p10", name: "Ev Yapımı Limonata", price: 110, photo: "p10", desc: "Taze sıkım limon ve nane, Harbiye esintisi." },
        { id: "p11", name: "Nar Ekşili Soda", price: 95, photo: "p11", signature: true, desc: "Hatay narı ve maden suyu." },
      ],
    },
    {
      id: "tea",
      title: "Çay & Bitki",
      items: [
        { id: "p12", name: "İnce Belli Çay", price: 35, photo: "p12", desc: "Taze demlenmiş Rize çayı." },
        { id: "p13", name: "Defne & Ihlamur", price: 75, photo: "p13", signature: true, desc: "Defne yaprağı ve ıhlamur ile sakinleştirici bitki çayı." },
      ],
    },
    {
      id: "dessert",
      title: "Tatlılar",
      items: [
        { id: "p14", name: "Künefe", price: 180, photo: "p14", signature: true, desc: "Hatay usulü, taze peynir ve kadayıf; yanında kaymak." },
        { id: "p15", name: "San Sebastian", price: 165, photo: "p15", desc: "Yanık cheesecake, akışkan iç." },
        { id: "p16", name: "Tiramisu", price: 155, photo: "p16", desc: "Mascarpone kreması ve espresso emdirilmiş kedi dili." },
        { id: "p17", name: "Brownie & Dondurma", price: 145, photo: "p17", desc: "Sıcak brownie, vanilyalı dondurma." },
      ],
    },
    {
      id: "food",
      title: "Kahvaltı & Atıştırmalık",
      items: [
        { id: "p18", name: "Tereyağlı Kruvasan", price: 95, photo: "p18", desc: "Fransız tereyağıyla günlük pişen kruvasan." },
        { id: "p19", name: "Serenity Kahvaltı Tabağı", price: 420, photo: "p19", signature: true, desc: "Hatay peynirleri, zeytin, cevizli biber, bal-kaymak, sıcaklar." },
        { id: "p20", name: "Avokadolu Tost", price: 175, photo: "p20", desc: "Ekşi maya ekmek, avokado ezmesi, poşe yumurta." },
      ],
    },
  ],
};

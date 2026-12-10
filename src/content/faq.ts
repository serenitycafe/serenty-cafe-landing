import { business, loyalty } from "../site";

/** Ana sayfadaki sık sorulan sorular (FAQPage JSON-LD de buradan üretilir). Düz metin. İşletme bilgileri o anki veriden. */
export function faq(): { q: string; a: string }[] {
  const hours = business.hours.map((h) => `${h.label} ${h.time}`).join(", ");
  return [
  {
    q: "Serenity Cafe nerede?",
    a: `Harbiye Mahallesi'nde, Defne / Hatay'dayız. Google Haritalar'da "Serenity Cafe Harbiye" diye aratabilir ya da bizi ${business.phone} numarasından arayabilirsiniz.`,
  },
  {
    q: "Çalışma saatleriniz nedir?",
    a: `${hours}. Bayram ve özel günlerdeki değişiklikleri Instagram hesabımızdan (@${business.instagramHandle}) duyururuz.`,
  },
  {
    q: "Huzur Kartı nasıl çalışır?",
    a: `Uygulamayı indirip ücretsiz üye olursunuz. Her kahvede kasadaki QR kodu uygulamayla okutursunuz ve 1 yaprak kazanırsınız. ${loyalty.leavesPerFreeCoffee} yaprak tamamlandığında 1 kahve bizden.`,
  },
  {
    q: "Uygulama ücretli mi? Uygulamadan sipariş verebilir miyim?",
    a: "Uygulama tamamen ücretsizdir ve içinde satın alma yoktur. Sipariş ve ödeme kafede yapılır; uygulama sadakat kartı, kuponlar, oyunlar ve menü için kullanılır.",
  },
  {
    q: "Günün Çarkı nedir?",
    a: `Üyeler 24 saatte bir kez çarkı çevirip indirim kuponu kazanır. Kuponlar ${loyalty.couponValidDays} gün geçerlidir ve kasadaki QR kod okutularak kullanılır.`,
  },
  {
    q: "Oyunlarda ödül var mı?",
    a: "Uygulamadaki altı mini oyunun her birinin aylık liderlik tablosu vardır. Her oyunda ayın birincisi ücretsiz bir kahve kazanır. Tablolar her ayın başında sıfırlanır.",
  },
  {
    q: "Ücretsiz kahvemi bir arkadaşıma hediye edebilir miyim?",
    a: "Evet. Uygulamada arkadaşınızın 6 haneli üye kodunu girerek kazandığınız ücretsiz kahveyi ona gönderebilir, isterseniz kısa bir not ekleyebilirsiniz.",
  },
  {
    q: "Hesabımı nasıl silerim?",
    a: "Uygulamada Profil → Hesap → Hesabımı sil adımlarını izleyip onaylamanız yeterli. Uygulamaya erişemiyorsanız e-postayla da talep edebilirsiniz; ayrıntılar Hesap Silme sayfasındadır.",
  },
];
}

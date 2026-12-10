import { BookOpen, Gamepad2, Gift, Heart, Leaf, ShieldCheck, Ticket, Trash2, Trophy, UserPlus } from "lucide-react";
import { Layout } from "../components/Layout";
import { PageHeader } from "../components/PageHeader";
import { ButtonLink, Eyebrow, Img, SectionTitle, StoreButtons } from "../components/ui";
import { GAMES } from "../content/app";
import { loyalty } from "../site";

const STEPS = [
  { title: "İndir ve üye ol", text: "E-posta, Apple veya Google hesabınla birkaç saniyede ücretsiz üye ol." },
  { title: "Kasadaki QR'ı okut", text: "Ödeme sırasında kasadaki QR kodu uygulamayla okut. Her kahve 1 yaprak." },
  { title: "Kartını doldur", text: `${loyalty.leavesPerFreeCoffee} yaprak tamamlanınca 1 ücretsiz kahve hesabına tanımlanır.` },
  { title: "Keyfini çıkar", text: "Ücretsiz kahveni yine QR'ı okutarak kullan ya da bir arkadaşına hediye et." },
];

const FEATURES = [
  { Icon: Leaf, title: "Huzur Kartı", text: `Her kahve 1 yaprak, ${loyalty.leavesPerFreeCoffee} yaprak 1 kahve. Kahve geçmişini ve kalan yaprak sayını her an gör.` },
  {
    Icon: Trophy,
    title: "Üyelik seviyeleri",
    text: `${loyalty.tiers.map((t) => `${t.name} (${t.min}+)`).join(", ")}. Topladıkça seviyen yükselir; ayrıcalıklar uygulamada duyurulur.`,
  },
  { Icon: Ticket, title: "Günün Çarkı", text: `24 saatte bir çevir, indirim kuponu kazan. Kuponlar ${loyalty.couponValidDays} gün geçerli ve tek kullanımlık.` },
  { Icon: Gamepad2, title: "Serenity Arcade", text: "Altı mini oyun, her biri için aylık liderlik tablosu. Her oyunda ayın birincisi ücretsiz bir kahve kazanır." },
  { Icon: Gift, title: "Arkadaşına kahve", text: `Ücretsiz kahveni üye koduyla bir arkadaşına gönder, ${loyalty.giftNoteMaxLength} karaktere kadar not ekle.` },
  { Icon: UserPlus, title: "Davet et", text: "Davet kodunu arkadaşlarınla paylaş; davet ödülleri uygulamada duyurulur." },
  { Icon: Heart, title: "Menü ve favoriler", text: "Menüye göz at, sevdiğin ürünleri favorilerine ekle, kampanyaları kaçırma." },
  { Icon: BookOpen, title: "Serenity Journal", text: "Demleme rehberleri, yeni kavrumlar ve kafedeki etkinlikler." },
];

const PRIVACY = [
  "Reklam ve uygulamalar arası takip yok; verilerin satılmaz.",
  "Konum, rehber ve fotoğraflarına erişilmez.",
  "Kamera yalnızca kasadaki QR kodu okutmak için açılır; görüntü kaydedilmez.",
  "Kampanya mesajları yalnızca onay verirsen gönderilir; Profil → Bildirimler'den kapatabilirsin.",
  "Hesabını uygulama içinden tek adımda silebilirsin: Profil → Hesap → Hesabımı sil.",
];

export default function AppPage() {
  return (
    <Layout current="/uygulama/">
      <PageHeader
        crumb="Uygulama"
        eyebrow="iOS ve Android · Ücretsiz"
        title={
          <>
            Serenity Cafe <em className="text-green">uygulaması</em>
          </>
        }
        intro={
          <>
            <p>Sadakat kartın, günlük kuponların, mini oyunların ve kafenin tüm haberleri tek yerde. Uygulamada satış veya ödeme yoktur; siparişini kafede verirsin.</p>
            <StoreButtons className="mt-8" />
            <p className="mt-4 text-[14px]">Uygulama mağazalarda yayımlandığında bağlantılar burada olacak.</p>
          </>
        }
      />

      <section aria-labelledby="steps-title" className="bg-oat">
        <div className="mx-auto max-w-6xl px-5 py-20 md:px-8">
          <Eyebrow>Nasıl çalışır</Eyebrow>
          <SectionTitle id="steps-title">Dört adımda bir kahve bizden</SectionTitle>
          <ol className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s, i) => (
              <li key={s.title} className="rounded-[18px] bg-cream p-6">
                <span className="font-display text-[34px] leading-none text-gold-text">0{i + 1}</span>
                <h3 className="mt-4 text-[17px] font-bold text-olive">{s.title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-muted">{s.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section aria-labelledby="features-title" className="mx-auto max-w-6xl px-5 py-20 md:px-8 md:py-28">
        <Eyebrow>Özellikler</Eyebrow>
        <SectionTitle id="features-title">Uygulamada neler var</SectionTitle>
        <ul className="mt-12 grid gap-x-10 gap-y-12 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map(({ Icon, title, text }) => (
            <li key={title}>
              <span className="flex size-12 items-center justify-center rounded-[14px] bg-oat text-green">
                <Icon className="size-6" strokeWidth={1.75} aria-hidden="true" />
              </span>
              <h3 className="mt-4 text-[17px] font-bold text-olive">{title}</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-muted">{text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="arcade-title" className="px-3 md:px-8">
        <div className="mx-auto max-w-6xl rounded-[24px] bg-forest px-6 py-14 text-cream md:px-14 md:py-20">
          <Eyebrow tone="dark">Serenity Arcade</Eyebrow>
          <SectionTitle id="arcade-title" tone="dark">
            Her ay, her oyunda bir şampiyon
          </SectionTitle>
          <p className="mt-5 max-w-2xl text-[17px] leading-relaxed text-on-dark-muted">
            Liderlik tabloları her ayın başında sıfırlanır. Tabloda adın "Ad S." biçiminde görünür. Hile ve otomasyon tespit edilirse ödül iptal
            edilir; ayrıntılar Kullanım Koşulları'nda.
          </p>
          <ul className="mt-10 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
            {GAMES.map((g) => (
              <li key={g.id}>
                <Img src={`/img/games/${g.id}.webp`} kind="game" alt={`${g.name} oyun afişi`} className="aspect-[3/4] w-full rounded-[18px]" />
                <p className="mt-3 text-[15px] font-bold">{g.name}</p>
                <p className="text-[13px] text-on-dark-muted">{g.tagline}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section aria-labelledby="privacy-title" className="mx-auto grid max-w-6xl grid-cols-1 gap-12 px-5 py-20 md:grid-cols-12 md:px-8 md:py-28">
        <div className="md:col-span-5">
          <Eyebrow>Gizlilik</Eyebrow>
          <SectionTitle id="privacy-title">Verilerin sende güvende</SectionTitle>
          <div className="mt-8 flex flex-wrap gap-3">
            <ButtonLink href="/gizlilik-politikasi/">
              <ShieldCheck className="size-4" aria-hidden="true" /> Gizlilik Politikası
            </ButtonLink>
            <ButtonLink href="/hesap-silme/" variant="secondary">
              <Trash2 className="size-4" aria-hidden="true" /> Hesap silme
            </ButtonLink>
          </div>
        </div>
        <ul className="space-y-4 md:col-span-7">
          {PRIVACY.map((p) => (
            <li key={p} className="flex gap-4 border-b border-line pb-4 text-[16px] text-olive">
              <ShieldCheck className="mt-0.5 size-5 shrink-0 text-green" strokeWidth={1.75} aria-hidden="true" />
              {p}
            </li>
          ))}
        </ul>
      </section>
    </Layout>
  );
}

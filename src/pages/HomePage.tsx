import { ArrowRight, BookOpen, Clock, Gamepad2, Gift, Leaf, MapPin, Navigation, Phone, Ticket } from "lucide-react";
import { Layout } from "../components/Layout";
import { ButtonLink, Eyebrow, Img, InstagramIcon, SectionTitle, StoreButtons } from "../components/ui";
import { FAQ } from "../content/faq";
import { GAMES } from "../content/app";
import { pathOf } from "../routes";
import { business, loyalty, price, signatureItems } from "../site";

function Hero() {
  return (
    <section aria-labelledby="hero-title" className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-10 px-5 pt-10 pb-16 md:grid-cols-12 md:px-8 md:pt-16 md:pb-24">
      <div className="md:col-span-7">
        <Eyebrow>Harbiye · Defne / Hatay</Eyebrow>
        <h1 id="hero-title" className="font-display text-[clamp(2.6rem,7vw,5rem)] leading-[1.02] font-medium tracking-[-0.015em] text-forest">
          Keyfin en <em className="text-green">huzurlu</em> hali.
        </h1>
        <p className="mt-6 max-w-xl text-[18px] leading-relaxed text-muted">
          Harbiye'nin defneleri ve şelalelerinin yanı başında, acele etmeyenler için bir kahve evi. Özenle demlenmiş kahve, Hatay'ın tatları ve uzun
          sohbetler.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <ButtonLink href={pathOf("menu")}>
            Menüyü gör <ArrowRight className="size-4" aria-hidden="true" />
          </ButtonLink>
          <ButtonLink href={pathOf("app")} variant="secondary">
            Huzur Kartı uygulaması
          </ButtonLink>
        </div>
        <dl className="mt-10 grid max-w-md grid-cols-2 gap-6 border-t border-line pt-6 text-[14px]">
          {business.hours.map((h) => (
            <div key={h.label}>
              <dt className="font-semibold text-muted">{h.label}</dt>
              <dd className="mt-1 font-display text-[22px] text-forest">
                {h.open} – {h.close}
              </dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="md:col-span-5">
        <div className="relative mx-auto max-w-[420px]">
          <Img
            src="/img/home/s3.webp"
            kind="story"
            priority
            alt="Serenity Cafe'de loş ışıklı, sakin bir köşe"
            className="aspect-[3/4] w-full rounded-t-[999px] rounded-b-[24px] shadow-[0_24px_48px_-20px_rgba(59,43,32,0.35)]"
          />
          <p className="absolute -bottom-5 left-1/2 -translate-x-1/2 rounded-full bg-cream px-5 py-2 text-[13px] font-semibold whitespace-nowrap text-gold-text shadow-[0_10px_24px_-8px_rgba(59,43,32,0.22)]">
            8 yaprak = 1 kahve bizden
          </p>
        </div>
      </div>
    </section>
  );
}

function Story() {
  return (
    <section aria-labelledby="story-title" className="bg-oat">
      <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-12 px-5 py-20 md:grid-cols-12 md:px-8 md:py-28">
        <div className="grid grid-cols-2 gap-4 md:col-span-5">
          <Img src="/img/home/s5.webp" kind="story" alt="Barın arkasında espresso hazırlanırken" className="aspect-[3/4] w-full rounded-[18px]" />
          <Img src="/img/home/s1.webp" kind="story" alt="Baristanın hazırladığı latte" className="mt-12 aspect-[3/4] w-full rounded-[18px]" />
        </div>
        <div className="md:col-span-6 md:col-start-7">
          <Eyebrow>Hikâyemiz</Eyebrow>
          <SectionTitle id="story-title">Defnelerin gölgesinde bir mola</SectionTitle>
          <div className="mt-6 space-y-5 text-[17px] leading-[1.75] text-espresso">
            <p>
              Harbiye'nin antik adı Daphne'dir. Efsaneye göre peri Daphne, Apollon'dan kaçarken bu vadide bir defne ağacına dönüşür. O günden beri
              defne, Harbiye'nin şelaleleri ve serin gölgesiyle birlikte anılır.
            </p>
            <p>
              Serenity Cafe bu sakinlikten ilham alır: aceleye yer olmayan, kahvenin özenle demlendiği, Hatay'ın tatlarının masaya geldiği bir köşe.
              Logomuzdaki yeşil ve sadakat kartımızdaki yapraklar da buradan gelir.
            </p>
          </div>
          <p className="mt-8 font-display text-[22px] text-green italic">"Keyfin en huzurlu hali, biraz da yavaşlamaktır."</p>
        </div>
      </div>
    </section>
  );
}

function Signature() {
  const [lead, ...rest] = signatureItems;
  return (
    <section aria-labelledby="menu-title" className="mx-auto max-w-6xl px-5 py-20 md:px-8 md:py-28">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <Eyebrow>Menüden</Eyebrow>
          <SectionTitle id="menu-title">Serenity'nin imzaları</SectionTitle>
        </div>
        <a href={pathOf("menu")} className="inline-flex min-h-[44px] items-center gap-2 font-semibold text-green hover:underline">
          Tüm menü <ArrowRight className="size-4" aria-hidden="true" />
        </a>
      </div>
      <div className="mt-10 grid gap-5 md:grid-cols-3">
        {lead && (
          <article className="group md:row-span-2">
            <Img src={`/img/products/${lead.photo}.webp`} kind="product" alt={lead.name} className="aspect-square w-full rounded-[18px] md:aspect-[4/5]" />
            <div className="mt-4 flex items-baseline justify-between gap-4">
              <h3 className="font-display text-[26px] text-forest">{lead.name}</h3>
              <p className="font-semibold text-gold-text">{price(lead.price)}</p>
            </div>
            <p className="mt-1 text-[15px] text-muted">{lead.desc}</p>
          </article>
        )}
        {rest.map((p) => (
          <article key={p.id} className="flex gap-4 md:flex-col">
            <Img src={`/img/products/${p.photo}.webp`} kind="product" alt={p.name} className="aspect-square w-28 shrink-0 rounded-[14px] md:w-full md:rounded-[18px]" />
            <div>
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="text-[17px] font-bold text-olive">{p.name}</h3>
                <p className="text-[14px] font-semibold whitespace-nowrap text-gold-text">{price(p.price)}</p>
              </div>
              <p className="mt-1 text-[14px] text-muted">{p.desc}</p>
            </div>
          </article>
        ))}
      </div>
      <p className="mt-8 text-[13px] text-muted">Fiyatlar bilgi amaçlıdır, güncel fiyatlar kafededir.</p>
    </section>
  );
}

function Leaves({ filled = 5 }: { filled?: number }) {
  return (
    <ol className="flex flex-wrap gap-2" aria-label={`${loyalty.leavesPerFreeCoffee} yapraktan ${filled} tanesi dolu örnek kart`}>
      {Array.from({ length: loyalty.leavesPerFreeCoffee }, (_, i) => (
        <li
          key={i}
          className={`flex size-11 items-center justify-center rounded-full border ${i < filled ? "border-gold bg-gold/20 text-gold-light" : "border-cream/25 text-cream/30"}`}
        >
          <Leaf className="size-5" strokeWidth={1.75} aria-hidden="true" />
        </li>
      ))}
    </ol>
  );
}

function LoyaltyCard() {
  return (
    <section aria-labelledby="card-title" className="px-3 md:px-8">
      <div className="mx-auto max-w-6xl overflow-hidden rounded-[24px] bg-forest text-cream">
        <div className="grid gap-12 px-6 py-14 md:grid-cols-2 md:px-14 md:py-20">
          <div>
            <Eyebrow tone="dark">Huzur Kartı</Eyebrow>
            <SectionTitle id="card-title" tone="dark">
              Her kahve bir yaprak.
              <br />
              Sekiz yaprak, bir kahve.
            </SectionTitle>
            <p className="mt-6 max-w-md text-[17px] leading-relaxed text-on-dark-muted">
              Ödeme sırasında kasadaki QR kodu Serenity Cafe uygulamasıyla okut, yaprağın kartına işlensin. Kart dolduğunda bir sonraki kahven bizden.
            </p>
            <div className="mt-8">
              <Leaves />
            </div>
          </div>
          <div>
            <h3 className="text-[12px] font-bold tracking-[0.18em] text-gold-light uppercase">Üyelik seviyeleri</h3>
            <ol className="mt-5 divide-y divide-cream/15 border-y border-cream/15">
              {loyalty.tiers.map((t, i) => (
                <li key={t.name} className="flex items-center justify-between py-4">
                  <span className="flex items-center gap-4">
                    <span className="font-display text-[15px] text-gold-light">0{i + 1}</span>
                    <span className="font-display text-[24px]">{t.name}</span>
                  </span>
                  <span className="text-[14px] font-semibold text-on-dark-muted">{t.min}+ yaprak</span>
                </li>
              ))}
            </ol>
            <p className="mt-4 text-[14px] text-on-dark-muted">Her seviyenin ayrıcalıkları uygulamada duyurulur.</p>
          </div>
        </div>
      </div>
    </section>
  );
}

const FEATURES = [
  {
    Icon: Ticket,
    title: "Günün Çarkı",
    text: `Her gün bir çevirme hakkı. Kazandığın indirim kuponu ${loyalty.couponValidDays} gün geçerli; kasadaki QR'ı okutarak kullanırsın.`,
  },
  {
    Icon: Gamepad2,
    title: "Serenity Arcade",
    text: "Altı mini oyun ve her oyun için aylık liderlik tablosu. Her oyunda ayın birincisine bir kahve bizden.",
  },
  {
    Icon: Gift,
    title: "Arkadaşına kahve",
    text: "Kazandığın ücretsiz kahveyi üye koduyla bir arkadaşına gönder, kısa bir not ekle.",
  },
  {
    Icon: BookOpen,
    title: "Serenity Journal",
    text: "Demleme rehberleri, yeni kavrumlar ve kafedeki etkinlikler hakkında kısa yazılar.",
  },
];

function AppFeatures() {
  return (
    <section aria-labelledby="app-title" className="mx-auto max-w-6xl px-5 py-20 md:px-8 md:py-28">
      <div className="grid gap-12 md:grid-cols-12">
        <div className="md:col-span-5">
          <Eyebrow>Serenity Cafe uygulaması</Eyebrow>
          <SectionTitle id="app-title">Kahvenin yanında küçük keyifler</SectionTitle>
          <p className="mt-6 text-[17px] leading-relaxed text-muted">
            Uygulama ücretsizdir; reklam, uygulama içi satın alma ve takip yoktur. Sipariş ve ödeme kafede yapılır.
          </p>
          <StoreButtons className="mt-8" />
          <a href={pathOf("app")} className="mt-6 inline-flex min-h-[44px] items-center gap-2 font-semibold text-green hover:underline">
            Uygulamayı keşfet <ArrowRight className="size-4" aria-hidden="true" />
          </a>
        </div>
        <ul className="grid gap-x-8 gap-y-10 sm:grid-cols-2 md:col-span-7">
          {FEATURES.map(({ Icon, title, text }) => (
            <li key={title}>
              <span className="flex size-12 items-center justify-center rounded-[14px] bg-oat text-green">
                <Icon className="size-6" strokeWidth={1.75} aria-hidden="true" />
              </span>
              <h3 className="mt-4 text-[18px] font-bold text-olive">{title}</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-muted">{text}</p>
            </li>
          ))}
        </ul>
      </div>

      <ul className="-mx-5 mt-16 flex snap-x gap-4 overflow-x-auto px-5 pb-2 md:mx-0 md:grid md:grid-cols-6 md:overflow-visible md:px-0" aria-label="Serenity Arcade oyunları">
        {GAMES.map((g) => (
          <li key={g.id} className="w-[42%] shrink-0 snap-start sm:w-[28%] md:w-auto">
            <Img src={`/img/games/${g.id}.webp`} kind="game" alt={`${g.name} oyun afişi`} className="aspect-[3/4] w-full rounded-[18px]" />
            <p className="mt-2 text-[14px] font-bold text-olive">{g.name}</p>
            <p className="text-[13px] text-muted">{g.genre}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Visit() {
  return (
    <section aria-labelledby="visit-title" className="bg-oat">
      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-12 px-5 py-20 md:grid-cols-12 md:px-8 md:py-28">
        <div className="md:col-span-5">
          <Eyebrow>Ziyaret</Eyebrow>
          <SectionTitle id="visit-title">Harbiye'de görüşmek üzere</SectionTitle>
          <ul className="mt-8 divide-y divide-line border-y border-line text-[16px]">
            <li className="flex gap-4 py-4">
              <MapPin className="mt-0.5 size-5 shrink-0 text-green" strokeWidth={1.75} aria-hidden="true" />
              <span>{business.address}</span>
            </li>
            <li className="flex gap-4 py-4">
              <Clock className="mt-0.5 size-5 shrink-0 text-green" strokeWidth={1.75} aria-hidden="true" />
              <span>
                {business.hours.map((h) => (
                  <span key={h.label} className="block">
                    <strong className="font-semibold">{h.label}:</strong> {h.open} – {h.close}
                  </span>
                ))}
              </span>
            </li>
            <li className="flex gap-4 py-4">
              <Phone className="mt-0.5 size-5 shrink-0 text-green" strokeWidth={1.75} aria-hidden="true" />
              <a href={business.phoneTel} className="font-semibold text-green hover:underline">
                {business.phone}
              </a>
            </li>
          </ul>
          <div className="mt-8 flex flex-wrap gap-3">
            <ButtonLink href={business.mapsUrl} external>
              <Navigation className="size-4" aria-hidden="true" /> Yol tarifi al
            </ButtonLink>
            <ButtonLink href={business.instagramUrl} external variant="secondary">
              <InstagramIcon className="size-4" /> @{business.instagramHandle}
            </ButtonLink>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4 md:col-span-6 md:col-start-7">
          <Img src="/img/home/o2.webp" kind="home" alt="Hafta sonu kahvaltı sofrası" className="col-span-2 aspect-[16/10] w-full rounded-[18px]" />
          <Img src="/img/home/s4.webp" kind="story" alt="Kitap ve kahve" className="aspect-[3/4] w-full rounded-[18px]" />
          <Img src="/img/home/s2.webp" kind="story" alt="Yeni kavrulmuş kahve çekirdekleri" className="aspect-[3/4] w-full rounded-[18px]" />
        </div>
      </div>
    </section>
  );
}

function Faq() {
  return (
    <section aria-labelledby="faq-title" className="mx-auto max-w-3xl px-5 py-20 md:px-8 md:py-28">
      <Eyebrow>Sık sorulanlar</Eyebrow>
      <SectionTitle id="faq-title">Merak edilenler</SectionTitle>
      <div className="mt-10 divide-y divide-line border-y border-line">
        {FAQ.map((f) => (
          <details key={f.q} className="group">
            <summary className="flex min-h-[60px] cursor-pointer list-none items-center justify-between gap-4 py-4 text-[17px] font-semibold text-olive [&::-webkit-details-marker]:hidden">
              {f.q}
              <span aria-hidden="true" className="text-[22px] leading-none text-green transition-transform group-open:rotate-45">
                +
              </span>
            </summary>
            <p className="pb-5 text-[16px] leading-relaxed text-muted">{f.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

function Closing() {
  return (
    <section aria-labelledby="closing-title" className="px-3 pb-20 md:px-8">
      <div className="mx-auto flex max-w-6xl flex-col items-start gap-8 rounded-[24px] bg-green px-6 py-14 text-cream md:flex-row md:items-center md:justify-between md:px-14">
        <div>
          <h2 id="closing-title" className="font-display text-[clamp(1.8rem,3.5vw,2.6rem)] leading-tight">
            Bir sonraki kahven yaprak kazandırsın.
          </h2>
          <p className="mt-3 max-w-lg text-[16px] text-cream/85">Uygulamayı indir, ücretsiz üye ol ve bir sonraki kahvende QR'ı okut.</p>
        </div>
        <StoreButtons tone="dark" />
      </div>
    </section>
  );
}

export default function HomePage() {
  return (
    <Layout current="/">
      <Hero />
      <Story />
      <Signature />
      <LoyaltyCard />
      <AppFeatures />
      <Visit />
      <Faq />
      <Closing />
    </Layout>
  );
}

import { Layout } from "../components/Layout";
import { PageHeader } from "../components/PageHeader";
import { Img } from "../components/ui";
import { menu, price } from "../site";

export default function MenuPage() {
  return (
    <Layout current="/menu/">
      <PageHeader
        crumb="Menü"
        eyebrow="Serenity Cafe menüsü"
        title="Menü"
        intro={<p>Özenle demlenmiş kahveler, Hatay'ın yöresel tatları ve hafta sonu kahvaltısı. Menümüz mevsime göre değişebilir.</p>}
      />

      <nav aria-label="Menü kategorileri" className="sticky top-[68px] z-30 border-y border-line bg-cream/95 backdrop-blur">
        <ul className="mx-auto flex max-w-6xl gap-2 overflow-x-auto px-5 py-3 md:px-8">
          {menu.map((c) => (
            <li key={c.id} className="shrink-0">
              <a href={`#${c.id}`} className="inline-flex min-h-[40px] items-center rounded-full border border-line bg-white px-4 text-[14px] font-semibold text-olive hover:border-green hover:text-green">
                {c.title}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className="mx-auto max-w-6xl px-5 pb-12 md:px-8">
        {menu.map((c) => (
          <section key={c.id} id={c.id} aria-labelledby={`${c.id}-title`} className="scroll-mt-36 border-b border-line py-14 last:border-0">
            <h2 id={`${c.id}-title`} className="font-display text-[clamp(1.8rem,3.4vw,2.5rem)] text-forest">
              {c.title}
            </h2>
            <ul className="mt-8 grid gap-x-12 gap-y-8 md:grid-cols-2">
              {c.items.map((it) => (
                <li key={it.id} className="flex gap-5">
                  <Img src={`/img/products/${it.photo}.webp`} kind="product" alt={it.name} className="size-24 shrink-0 rounded-[14px] md:size-28" />
                  <div className="flex-1 border-b border-dashed border-line pb-4">
                    <div className="flex items-baseline justify-between gap-4">
                      <h3 className="text-[17px] font-bold text-olive">
                        {it.name}
                        {it.signature && <span className="ml-2 align-middle text-[12px] font-bold tracking-[0.14em] text-gold-text uppercase">İmza</span>}
                      </h3>
                      <p className="font-semibold whitespace-nowrap text-gold-text">{price(it.price)}</p>
                    </div>
                    <p className="mt-1.5 text-[15px] leading-relaxed text-muted">{it.desc}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <aside className="mt-4 rounded-[18px] bg-oat p-6 text-[15px] leading-relaxed text-olive">
          <p>
            <strong>Fiyatlar bilgi amaçlıdır, güncel fiyatlar kafededir.</strong> Fiyatlara KDV dahildir. Alerjen ve içerik bilgisi için lütfen
            çalışanlarımıza danışın.
          </p>
        </aside>
      </div>
    </Layout>
  );
}

import { Mail, Smartphone } from "lucide-react";
import legalDocs from "virtual:legal-docs";
import { Layout } from "../components/Layout";
import { PageHeader } from "../components/PageHeader";
import { app, companyField, formatDate } from "../site";
import { legalRoutes } from "../routes";

/** Hesap silme sayfasının en üstündeki iki yol (Google Play: "belirgin ve kolay bulunur"). */
function DeletionPaths() {
  const email = companyField("email");
  const subject = encodeURIComponent("Hesap silme talebi");
  const body = encodeURIComponent(
    `Merhaba,\n\n${app.name} uygulamasındaki hesabımın ve kişisel verilerimin silinmesini talep ediyorum.\n\nHesaba kayıtlı e-posta adresim: \nAdım soyadım: \n\n(Şifrenizi yazmayın.)`,
  );
  return (
    <section aria-labelledby="silme-yollari" className="mb-12 grid gap-4 sm:grid-cols-2">
      <h2 id="silme-yollari" className="sr-only">
        Hesap silme yolları
      </h2>
      <div className="rounded-[18px] bg-forest p-6 text-cream">
        <Smartphone className="size-6 text-gold-light" strokeWidth={1.75} aria-hidden="true" />
        <h3 className="mt-3 text-[17px] font-bold">Uygulama içinden (hemen)</h3>
        <p className="mt-2 text-[15px] text-on-dark-muted">
          <strong className="text-cream">Profil → Hesap → Hesabımı sil</strong> adımlarını izleyip onaylayın.
        </p>
      </div>
      <div className="rounded-[18px] border border-green/30 bg-white p-6">
        <Mail className="size-6 text-green" strokeWidth={1.75} aria-hidden="true" />
        <h3 className="mt-3 text-[17px] font-bold text-olive">E-postayla (en geç 30 gün)</h3>
        {email.missing ? (
          <p className="mt-2 text-[15px] text-muted">
            <mark className="todo">{email.value}</mark>
          </p>
        ) : (
          <a
            href={`mailto:${email.value}?subject=${subject}&body=${body}`}
            className="mt-3 inline-flex min-h-[44px] items-center rounded-[14px] bg-green px-5 text-[15px] font-semibold text-cream hover:bg-forest"
          >
            Silme talebi gönder
          </a>
        )}
        <p className="mt-2 text-[13px] text-muted">Kayıtlı e-posta adresinizden yazın. Şifrenizi asla istemeyiz.</p>
      </div>
    </section>
  );
}

function Toc({ items, className }: { items: { id: string; text: string }[]; className: string }) {
  return (
    <ol className={`space-y-1 ${className}`}>
      {items.map((h) => (
        <li key={h.id}>
          <a href={`#${h.id}`} className="block py-1.5 text-[14px] leading-snug text-muted hover:text-green">
            {h.text}
          </a>
        </li>
      ))}
    </ol>
  );
}

export default function LegalPage({ slug }: { slug: string }) {
  const doc = legalDocs.find((d) => d.slug === slug);
  if (!doc) throw new Error(`Yasal belge bulunamadı: ${slug}`);
  const toc = doc.headings.filter((h) => h.level === 2);
  const controller = companyField("legalName");

  return (
    <Layout current={`/${slug}/`}>
      <PageHeader
        crumb={doc.title}
        eyebrow="Yasal"
        title={doc.title}
        intro={
          <dl className="flex flex-wrap gap-x-8 gap-y-2 text-[14px]">
            <div className="flex gap-2">
              <dt className="text-muted">Son güncelleme:</dt>
              <dd className="font-semibold text-olive">
                <time dateTime={doc.updated}>{formatDate(doc.updated)}</time>
              </dd>
            </div>
            <div className="flex gap-2">
              <dt className="text-muted">Sürüm:</dt>
              <dd className="font-semibold text-olive">{doc.version}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="text-muted">Veri sorumlusu:</dt>
              <dd className="font-semibold text-olive">{controller.missing ? <mark className="todo">{controller.value}</mark> : controller.value}</dd>
            </div>
          </dl>
        }
      />

      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-10 px-5 pb-20 md:px-8 lg:grid-cols-12">
        {toc.length > 2 && (
          <aside className="lg:col-span-3">
            {/* mobil: kapalı açılır liste */}
            <details className="group rounded-[18px] border border-line bg-white lg:hidden">
              <summary className="flex min-h-[52px] cursor-pointer list-none items-center justify-between px-5 text-[13px] font-bold tracking-[0.14em] text-gold-text uppercase [&::-webkit-details-marker]:hidden">
                İçindekiler
                <span aria-hidden="true" className="text-lg transition-transform group-open:rotate-45">
                  +
                </span>
              </summary>
              <Toc items={toc} className="px-5 pb-4" />
            </details>
            {/* masaüstü: yapışkan yan liste */}
            <nav aria-label="İçindekiler" className="hidden lg:sticky lg:top-24 lg:block">
              <p className="mb-3 text-[13px] font-bold tracking-[0.14em] text-gold-text uppercase">İçindekiler</p>
              <Toc items={toc} className="border-l border-line pl-4" />
            </nav>
          </aside>
        )}

        <article className={toc.length > 2 ? "lg:col-span-8 lg:col-start-5" : "lg:col-span-8"} aria-labelledby="belge">
          <h2 id="belge" className="sr-only">
            {doc.title} metni
          </h2>
          {slug === "hesap-silme" && <DeletionPaths />}
          <div className="legal" dangerouslySetInnerHTML={{ __html: doc.html }} />
          <p className="mt-12 border-t border-line pt-6 text-[13px] text-muted">
            {doc.title} · Sürüm {doc.version} · Son güncelleme {formatDate(doc.updated)}
          </p>
        </article>
      </div>

      <nav aria-label="Diğer yasal belgeler" className="border-t border-line bg-oat">
        <div className="mx-auto max-w-6xl px-5 py-12 md:px-8">
          <h2 className="text-[12px] font-bold tracking-[0.18em] text-gold-text uppercase">Yasal belgeler</h2>
          <ul className="mt-4 grid gap-x-8 sm:grid-cols-2 lg:grid-cols-4">
            {legalRoutes.map((r) => (
              <li key={r.path} className="border-b border-line">
                <a
                  href={r.path}
                  aria-current={r.legalSlug === slug ? "page" : undefined}
                  className="flex min-h-[48px] items-center text-[15px] text-olive hover:text-green aria-[current=page]:font-bold aria-[current=page]:text-green"
                >
                  {r.name}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </nav>
    </Layout>
  );
}

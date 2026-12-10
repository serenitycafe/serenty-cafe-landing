import { Clock, Mail, MapPin, Navigation, Phone, ShieldCheck, Trash2 } from "lucide-react";
import { Layout } from "../components/Layout";
import { PageHeader } from "../components/PageHeader";
import { ButtonLink, Eyebrow, InstagramIcon } from "../components/ui";
import { business, companyField, type Company } from "../site";

function Field({ k }: { k: keyof Company }) {
  const f = companyField(k);
  return f.missing ? <mark className="todo">{f.value}</mark> : <>{f.value}</>;
}

const COMPANY_ROWS: [string, keyof Company][] = [
  ["Ticari unvan", "legalName"],
  ["Adres", "address"],
  ["Vergi dairesi", "taxOffice"],
  ["Vergi numarası", "taxNumber"],
  ["MERSİS numarası", "mersis"],
  ["E-posta", "email"],
  ["KEP adresi", "kep"],
  ["Telefon", "phone"],
];

export default function ContactPage() {
  const email = companyField("email");
  return (
    <Layout current="/iletisim/">
      <PageHeader
        crumb="İletişim"
        eyebrow="İletişim"
        title="Bize ulaşın"
        intro={<p>Masa ayırtmak, bir etkinlik sormak ya da sadece merhaba demek için: telefon, Instagram veya kafeye uğrayarak.</p>}
      />

      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-6 px-5 pb-16 md:grid-cols-3 md:px-8">
        <section aria-labelledby="c-visit" className="rounded-[18px] bg-oat p-7">
          <MapPin className="size-6 text-green" strokeWidth={1.75} aria-hidden="true" />
          <h2 id="c-visit" className="mt-4 text-[18px] font-bold text-olive">
            Adres
          </h2>
          <p className="mt-2 text-[16px] text-muted">{business.address}</p>
          <ButtonLink href={business.mapsUrl} external className="mt-6">
            <Navigation className="size-4" aria-hidden="true" /> Yol tarifi al
          </ButtonLink>
        </section>

        <section aria-labelledby="c-hours" className="rounded-[18px] bg-oat p-7">
          <Clock className="size-6 text-green" strokeWidth={1.75} aria-hidden="true" />
          <h2 id="c-hours" className="mt-4 text-[18px] font-bold text-olive">
            Çalışma saatleri
          </h2>
          <dl className="mt-2 space-y-2 text-[16px]">
            {business.hours.map((h) => (
              <div key={h.label} className="flex justify-between gap-4 border-b border-line pb-2">
                <dt className="text-muted">{h.label}</dt>
                <dd className="font-semibold text-olive">
                  {h.open} – {h.close}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-[14px] text-muted">Özel gün değişiklikleri Instagram'da duyurulur.</p>
        </section>

        <section aria-labelledby="c-reach" className="rounded-[18px] bg-oat p-7">
          <Phone className="size-6 text-green" strokeWidth={1.75} aria-hidden="true" />
          <h2 id="c-reach" className="mt-4 text-[18px] font-bold text-olive">
            Telefon ve sosyal medya
          </h2>
          <ul className="mt-2 space-y-1 text-[16px]">
            <li>
              <a href={business.phoneTel} className="inline-flex min-h-[44px] items-center gap-2 font-semibold text-green hover:underline">
                <Phone className="size-4" aria-hidden="true" /> {business.phone}
              </a>
            </li>
            <li>
              <a href={business.instagramUrl} rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center gap-2 font-semibold text-green hover:underline">
                <InstagramIcon className="size-4" /> @{business.instagramHandle}
              </a>
            </li>
            <li className="inline-flex min-h-[44px] items-center gap-2 text-olive">
              <Mail className="size-4 text-green" aria-hidden="true" />
              {email.missing ? (
                <mark className="todo">{email.value}</mark>
              ) : (
                <a href={`mailto:${email.value}`} className="font-semibold text-green hover:underline">
                  {email.value}
                </a>
              )}
            </li>
          </ul>
        </section>
      </div>

      <section aria-labelledby="kvkk-title" className="bg-oat">
        <div className="mx-auto grid max-w-6xl grid-cols-1 gap-12 px-5 py-20 md:grid-cols-12 md:px-8">
          <div className="md:col-span-6">
            <Eyebrow>Kişisel veriler</Eyebrow>
            <h2 id="kvkk-title" className="font-display text-[clamp(1.8rem,3.4vw,2.5rem)] leading-tight text-forest">
              KVKK başvurusu
            </h2>
            <div className="mt-6 space-y-4 text-[16px] leading-relaxed text-espresso">
              <p>
                6698 sayılı Kişisel Verilerin Korunması Kanunu'nun 11. maddesindeki haklarınızı kullanmak için başvurunuzu Türkçe olarak şu yollarla
                iletebilirsiniz:
              </p>
              <ul className="list-disc space-y-2 pl-5">
                <li>
                  Islak imzalı dilekçeyle şahsen veya noter aracılığıyla: <Field k="address" />
                </li>
                <li>
                  Kayıtlı elektronik posta (KEP) ile, güvenli elektronik imza veya mobil imzalı olarak: <Field k="kep" />
                </li>
                <li>
                  Uygulama hesabınıza kayıtlı e-posta adresinizden: <Field k="email" />
                </li>
              </ul>
              <p>
                Başvurunuzda ad soyad, T.C. kimlik numarası (yabancılar için uyruk ve pasaport/kimlik numarası), tebligat adresi, varsa e-posta ve
                telefon ile talebinizin konusu bulunmalıdır. Başvurular en geç <strong>30 gün</strong> içinde ücretsiz yanıtlanır.
              </p>
            </div>
            <div className="mt-8 flex flex-wrap gap-3">
              <ButtonLink href="/kvkk-aydinlatma-metni/">
                <ShieldCheck className="size-4" aria-hidden="true" /> KVKK Aydınlatma Metni
              </ButtonLink>
              <ButtonLink href="/hesap-silme/" variant="secondary">
                <Trash2 className="size-4" aria-hidden="true" /> Hesap silme
              </ButtonLink>
            </div>
          </div>

          <div className="md:col-span-5 md:col-start-8">
            <h2 className="text-[12px] font-bold tracking-[0.18em] text-gold-text uppercase">İşletme ve veri sorumlusu bilgileri</h2>
            <dl className="mt-5 divide-y divide-line border-y border-line text-[15px]">
              {COMPANY_ROWS.map(([label, key]) => (
                <div key={key} className="grid grid-cols-[130px_1fr] gap-4 py-3">
                  <dt className="text-muted">{label}</dt>
                  <dd className="font-semibold break-words text-olive">
                    <Field k={key} />
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>
    </Layout>
  );
}

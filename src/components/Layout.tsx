import { Clock, MapPin, Menu, Phone } from "lucide-react";
import type { ReactNode } from "react";
import { legalRoutes, pathOf } from "../routes";
import { business, companyField } from "../site";
import { InstagramIcon, Wordmark } from "./ui";

const NAV = [
  { href: pathOf("menu"), label: "Menü" },
  { href: pathOf("app"), label: "Uygulama" },
  { href: pathOf("contact"), label: "İletişim" },
];

function Header({ current }: { current: string }) {
  return (
    <header className="sticky top-0 z-40 border-b border-line/80 bg-cream/95 backdrop-blur supports-[backdrop-filter]:bg-cream/85">
      <div className="mx-auto flex h-[68px] max-w-6xl items-center justify-between px-5 md:px-8">
        <a href="/" aria-label="Serenity Cafe, ana sayfa" className="-my-1 rounded-md py-1">
          <Wordmark />
        </a>

        {/* masaüstü */}
        <nav aria-label="Ana menü" className="hidden items-center gap-1 md:flex">
          {NAV.map((l) => (
            <a
              key={l.href}
              href={l.href}
              aria-current={current === l.href ? "page" : undefined}
              className="rounded-lg px-4 py-2 text-[15px] font-semibold text-olive transition-colors hover:text-green aria-[current=page]:text-green aria-[current=page]:underline aria-[current=page]:decoration-gold aria-[current=page]:decoration-2 aria-[current=page]:underline-offset-8"
            >
              {l.label}
            </a>
          ))}
          <a
            href={pathOf("app")}
            className="ml-3 inline-flex min-h-[44px] items-center rounded-[14px] bg-green px-5 text-[14px] font-semibold text-cream transition-colors hover:bg-forest"
          >
            Uygulamayı indir
          </a>
        </nav>

        {/* mobil: JavaScript gerektirmeyen açılır menü */}
        <details className="group relative md:hidden">
          <summary className="flex size-11 cursor-pointer list-none items-center justify-center rounded-xl text-forest [&::-webkit-details-marker]:hidden">
            <Menu className="size-6" strokeWidth={1.75} aria-hidden="true" />
            <span className="sr-only">Menüyü aç</span>
          </summary>
          <nav
            aria-label="Mobil menü"
            className="absolute top-[54px] right-0 w-[min(84vw,320px)] rounded-[18px] border border-line bg-cream p-2 shadow-[0_18px_40px_-12px_rgba(59,43,32,0.3)]"
          >
            <ul>
              {[{ href: "/", label: "Ana sayfa" }, ...NAV].map((l) => (
                <li key={l.href}>
                  <a
                    href={l.href}
                    aria-current={current === l.href ? "page" : undefined}
                    className="flex min-h-[48px] items-center rounded-xl px-4 text-[16px] font-semibold text-olive hover:bg-oat aria-[current=page]:text-green"
                  >
                    {l.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </details>
      </div>
    </header>
  );
}

function Footer() {
  const legalName = companyField("legalName");
  return (
    <footer className="bg-forest text-cream" aria-labelledby="footer-title">
      <h2 id="footer-title" className="sr-only">
        Site bilgileri
      </h2>
      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-12 px-5 pt-16 pb-10 md:grid-cols-12 md:px-8">
        <div className="md:col-span-4">
          <Wordmark tone="light" size="lg" />
          <p className="mt-5 font-display text-[20px] text-gold-light italic">{business.slogan}</p>
          <a
            href={business.instagramUrl}
            rel="noopener noreferrer"
            className="mt-6 inline-flex min-h-[44px] items-center gap-2 text-[15px] font-semibold text-cream/90 hover:text-cream"
          >
            <InstagramIcon className="size-5" /> @{business.instagramHandle}
          </a>
        </div>

        <div className="md:col-span-4">
          <h3 className="mb-4 text-[12px] font-bold tracking-[0.18em] text-gold-light uppercase">Ziyaret</h3>
          <ul className="space-y-3 text-[15px] text-on-dark-muted">
            <li className="flex gap-3">
              <MapPin className="mt-0.5 size-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <a href={business.mapsUrl} rel="noopener noreferrer" className="hover:text-cream">
                {business.address}
              </a>
            </li>
            <li className="flex gap-3">
              <Clock className="mt-0.5 size-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>
                {business.hours.map((h) => (
                  <span key={h.label} className="block">
                    {h.label}: {h.open}–{h.close}
                  </span>
                ))}
              </span>
            </li>
            <li className="flex gap-3">
              <Phone className="mt-0.5 size-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <a href={business.phoneTel} className="hover:text-cream">
                {business.phone}
              </a>
            </li>
          </ul>
        </div>

        <nav className="md:col-span-4" aria-label="Yasal belgeler">
          <h3 className="mb-4 text-[12px] font-bold tracking-[0.18em] text-gold-light uppercase">Yasal</h3>
          <ul className="space-y-1 text-[15px]">
            {legalRoutes.map((r) => (
              <li key={r.path}>
                <a href={r.path} className="inline-flex min-h-[36px] items-center text-on-dark-muted hover:text-cream hover:underline">
                  {r.name}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      <div className="border-t border-cream/15">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-5 py-6 text-[13px] text-on-dark-muted md:flex-row md:justify-between md:px-8">
          <p>
            © {new Date().getFullYear()} Serenity Cafe ·{" "}
            {legalName.missing ? <mark className="todo-dark">{legalName.value}</mark> : legalName.value}
          </p>
          <p>Bu site çerez kullanmaz.</p>
        </div>
      </div>
    </footer>
  );
}

export function Layout({ current, children }: { current: string; children: ReactNode }) {
  return (
    <>
      <a
        href="#icerik"
        className="sr-only z-50 rounded-lg bg-forest px-4 py-3 font-semibold text-cream focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        İçeriğe geç
      </a>
      <Header current={current} />
      <main id="icerik" tabIndex={-1} className="outline-none">
        {children}
      </main>
      <Footer />
    </>
  );
}

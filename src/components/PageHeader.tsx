import type { ReactNode } from "react";
import { Eyebrow } from "./ui";

/** Alt sayfaların başlığı: breadcrumb + h1 + giriş. */
export function PageHeader({ eyebrow, title, intro, crumb }: { eyebrow: string; title: ReactNode; intro?: ReactNode; crumb: string }) {
  return (
    <div className="mx-auto max-w-6xl px-5 pt-8 pb-12 md:px-8 md:pt-12 md:pb-16">
      <nav aria-label="Konum" className="mb-8 text-[13px] text-muted">
        <ol className="flex flex-wrap items-center gap-2">
          <li>
            <a href="/" className="-mx-2 -my-2 inline-flex min-h-11 items-center px-2 hover:text-green hover:underline">
              Ana sayfa
            </a>
          </li>
          <li aria-hidden="true">/</li>
          <li aria-current="page" className="font-semibold text-olive">
            {crumb}
          </li>
        </ol>
      </nav>
      <Eyebrow>{eyebrow}</Eyebrow>
      <h1 className="max-w-4xl font-display text-[clamp(2.3rem,6vw,4.2rem)] leading-[1.05] font-medium tracking-[-0.015em] text-forest">{title}</h1>
      {intro && <div className="mt-6 max-w-2xl text-[18px] leading-relaxed text-muted">{intro}</div>}
    </div>
  );
}

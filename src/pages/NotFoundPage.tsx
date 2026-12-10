import { Layout } from "../components/Layout";
import { ButtonLink } from "../components/ui";
import { legalRoutes } from "../routes";

export default function NotFoundPage() {
  return (
    <Layout current="">
      <div className="mx-auto max-w-3xl px-5 py-24 text-center md:py-32">
        <p className="font-display text-[72px] leading-none text-gold-text">404</p>
        <h1 className="mt-6 font-display text-[clamp(2rem,5vw,3rem)] text-forest">Bu sayfayı bulamadık</h1>
        <p className="mt-4 text-[17px] text-muted">Bağlantı değişmiş ya da sayfa kaldırılmış olabilir.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <ButtonLink href="/">Ana sayfaya dön</ButtonLink>
          <ButtonLink href="/menu/" variant="secondary">
            Menü
          </ButtonLink>
        </div>
        <h2 className="mt-16 text-[13px] font-bold tracking-[0.18em] text-gold-text uppercase">Yasal belgeler</h2>
        <ul className="mt-4 flex flex-wrap justify-center gap-x-5 gap-y-2 text-[15px]">
          {legalRoutes().map((r) => (
            <li key={r.path}>
              <a href={r.path} className="inline-flex min-h-[36px] items-center text-green hover:underline">
                {r.name}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </Layout>
  );
}

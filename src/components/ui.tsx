import type { ReactNode, SVGProps } from "react";
import { app } from "../site";

/** Görseller: public/img altındaki webp dosyaları ve gerçek boyutları (CLS olmasın). */
const SIZES: Record<string, [number, number]> = {
  home: [960, 600], // o*
  story: [600, 800], // s*
  blog: [960, 720], // b*
  product: [480, 480],
  game: [480, 640],
  logo: [320, 320],
};

export function Img({
  src,
  kind,
  alt,
  className = "",
  priority = false,
  sizes,
}: {
  src: string;
  kind: keyof typeof SIZES;
  alt: string;
  className?: string;
  priority?: boolean;
  sizes?: string;
}) {
  const [width, height] = SIZES[kind];
  return (
    <img
      src={src}
      width={width}
      height={height}
      alt={alt}
      sizes={sizes}
      className={`bg-oat object-cover ${className}`}
      loading={priority ? "eager" : "lazy"}
      decoding={priority ? "sync" : "async"}
      {...(priority ? { fetchPriority: "high" as const } : {})}
    />
  );
}

/** Bölüm üst etiketi (Manrope, büyük harf, aralıklı). */
/**
 * Sayfa dili Türkçe olduğu için büyük harfe çevirmede "i" → "İ" olur. Marka adı ("Serenity") İngilizce
 * kurala göre "SERENITY" yazılsın diye lang="en" içine alınır.
 */
function brandSafe(node: ReactNode): ReactNode {
  if (typeof node !== "string" || !node.includes("Serenity")) return node;
  return node.split(/(Serenity)/).map((part, i) => (part === "Serenity" ? <span key={i} lang="en">{part}</span> : part));
}

export function Eyebrow({ children, tone = "light" }: { children: ReactNode; tone?: "light" | "dark" }) {
  return (
    <p className={`mb-4 text-[12px] font-bold tracking-[0.18em] uppercase ${tone === "dark" ? "text-gold-light" : "text-gold-text"}`}>
      {Array.isArray(children) ? children.map(brandSafe) : brandSafe(children)}
    </p>
  );
}

export function SectionTitle({ children, id, tone = "light", className = "" }: { children: ReactNode; id?: string; tone?: "light" | "dark"; className?: string }) {
  return (
    <h2
      id={id}
      className={`font-display text-[clamp(2rem,4.2vw,3.1rem)] leading-[1.08] font-medium tracking-[-0.01em] ${tone === "dark" ? "text-cream" : "text-forest"} ${className}`}
    >
      {children}
    </h2>
  );
}

const BTN = {
  primary: "bg-green text-cream hover:bg-forest",
  secondary: "border border-green/35 text-green hover:border-green hover:bg-green/5",
  inverse: "bg-cream text-forest hover:bg-oat",
  ghostDark: "border border-cream/30 text-cream hover:border-cream hover:bg-cream/10",
};

export function ButtonLink({
  href,
  children,
  variant = "primary",
  external = false,
  className = "",
}: {
  href: string;
  children: ReactNode;
  variant?: keyof typeof BTN;
  external?: boolean;
  className?: string;
}) {
  return (
    <a
      href={href}
      {...(external ? { rel: "noopener noreferrer", target: "_blank" } : {})}
      className={`inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[14px] px-6 text-[15px] font-semibold transition-colors ${BTN[variant]} ${className}`}
    >
      {children}
    </a>
  );
}

// ---------------------------------------------------------------- marka simgeleri

export function InstagramIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.5" cy="6.5" r="0.6" fill="currentColor" />
    </svg>
  );
}

function AppleIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
      <path d="M16.37 12.6c-.02-2.3 1.88-3.4 1.96-3.46-1.07-1.56-2.73-1.77-3.32-1.8-1.41-.14-2.76.83-3.47.83-.72 0-1.82-.81-2.99-.79-1.54.02-2.96.9-3.75 2.27-1.6 2.78-.41 6.89 1.15 9.14.76 1.1 1.67 2.34 2.86 2.3 1.15-.05 1.58-.74 2.97-.74 1.38 0 1.77.74 2.98.72 1.23-.02 2.01-1.12 2.76-2.23.87-1.28 1.23-2.52 1.25-2.58-.03-.01-2.39-.92-2.4-3.66zM14.1 5.86c.63-.77 1.06-1.83.94-2.89-.91.04-2.02.61-2.67 1.37-.58.67-1.09 1.76-.96 2.8 1.02.08 2.06-.52 2.69-1.28z" />
    </svg>
  );
}

function PlayIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
      <path d="M3.6 2.2c-.2.2-.3.6-.3 1v17.6c0 .4.1.8.3 1l.1.1 9.9-9.9v-.2L3.7 2.1l-.1.1zm13.3 13.2-3.3-3.3v-.2l3.3-3.3.1.1 3.9 2.2c1.1.6 1.1 1.7 0 2.3l-3.9 2.2h-.1zm-.1.1L13.4 12 3.6 21.8c.4.4 1 .4 1.7.1l11.5-6.4M16.8 8.5 5.3 2c-.7-.4-1.3-.3-1.7.1l9.8 9.8 3.4-3.4z" />
    </svg>
  );
}

/** App Store / Google Play düğmeleri. Bağlantı yoksa "Yakında" (tıklanamaz). */
export function StoreButtons({ tone = "light", className = "" }: { tone?: "light" | "dark"; className?: string }) {
  const stores = [
    { label: "App Store", sub: "iPhone için", href: app.appStoreUrl, Icon: AppleIcon },
    { label: "Google Play", sub: "Android için", href: app.googlePlayUrl, Icon: PlayIcon },
  ];
  const base = "flex min-h-[56px] min-w-[190px] items-center gap-3 rounded-[14px] px-5 text-left";
  const live = tone === "dark" ? "bg-cream text-forest hover:bg-oat" : "bg-forest text-cream hover:bg-green";
  const soon = tone === "dark" ? "border border-dashed border-cream/35 text-cream/85" : "border border-dashed border-green/40 text-olive";
  return (
    <ul className={`flex flex-wrap gap-3 ${className}`} aria-label="Uygulama mağazaları">
      {stores.map(({ label, sub, href, Icon }) => (
        <li key={label}>
          {href ? (
            <a href={href} rel="noopener noreferrer" className={`${base} ${live} transition-colors`}>
              <Icon className="size-6 shrink-0" />
              <span className="leading-tight">
                <span className="block text-[12px] font-semibold opacity-80">{sub}</span>
                <span className="block text-[16px] font-bold">{label}</span>
              </span>
            </a>
          ) : (
            <span className={`${base} ${soon}`} aria-label={`${label}: yakında`}>
              <Icon className="size-6 shrink-0 opacity-70" />
              <span className="leading-tight">
                <span className="block text-[12px] font-semibold opacity-85">Yakında</span>
                <span className="block text-[16px] font-bold">{label}</span>
              </span>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Marka yazısı: Playfair "Serenity" + aralıklı "CAFE". */
export function Wordmark({ tone = "dark", size = "md" }: { tone?: "dark" | "light"; size?: "md" | "lg" }) {
  const color = tone === "dark" ? "text-forest" : "text-cream";
  const accent = tone === "dark" ? "bg-gold" : "bg-gold-light";
  const big = size === "lg";
  return (
    <span className={`inline-flex flex-col items-center leading-none ${color}`}>
      <span className={`font-display font-medium tracking-[0.02em] ${big ? "text-[40px]" : "text-[25px]"}`}>Serenity</span>
      <span className={`mt-1 flex items-center gap-2 font-semibold tracking-[0.42em] ${big ? "text-[12px]" : "text-[9px]"}`} aria-hidden="true">
        <span className={`h-px w-4 ${accent}`} />
        <span className="-mr-[0.42em]">CAFE</span>
        <span className={`h-px w-4 ${accent}`} />
      </span>
    </span>
  );
}

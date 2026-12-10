import { useState } from "react";
import { CircleAlert, CircleCheck, Gift, Info, Trophy } from "lucide-react";
import { fmt } from "./StaffGoals.jsx";

// QR ekranının sağındaki "Aylık Prim ve Ücret Durumu" kartı.
// Tutarlar ve eşik yönetici panelinden (Ayarlar > Panel Kullanıcıları >
// Düzenle > Ücret ve prim) gelir; kazanç SUNUCUDA hesaplanır
// (migrations/20261212100600_staff_goals.sql → my_staff_progress.pay). Burada hesap yok,
// yalnız gösterim — ekran ile bordro aynı sayıyı söylesin.
// Ücret de prim de girilmemişse (pay = null) kart hiç çizilmez.

// Yönelme eki: eşik panelden değişir, "%80'e / %60'a / %50'ye / %90'a" doğru
// okunsun. Sayının okunuşundaki son kelimeye göre (ünlü uyumu + kaynaştırma).
const ONES = ["", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz"];
const TENS = ["", "on", "yirmi", "otuz", "kırk", "elli", "altmış", "yetmiş", "seksen", "doksan"];
function dat(n) {
  const w = n % 100 === 0 ? "yüz" : n % 10 ? ONES[n % 10] : TENS[Math.floor(n / 10) % 10];
  const v = [...w].reverse().find((c) => "aeıioöuü".includes(c));
  const e = "aıou".includes(v) ? "a" : "e";
  return "'" + ("aeıioöuü".includes(w.at(-1)) ? "y" : "") + e;
}

const tl = (n) => "₺" + (Number(n) || 0).toLocaleString("tr-TR", { maximumFractionDigits: 2 });

export default function StaffPay({ data }) {
  const [showCalc, setShowCalc] = useState(false);
  const pay = data?.pay;
  if (!pay) return null;

  const goal = Number(data.goals?.month) || 0;
  const done = Number(data.done?.month) || 0;
  const th = Number(pay.threshold_pct) || 80;
  // Aylık hedef varsa kart tasarımın tamamını çizer; prim tutarı girilmemişse
  // bunu açıkça söyler (sunucu bu durumda da pay döndürür).
  const hasGoal = goal > 0;
  const hasBonus = pay.bonus_amount != null && hasGoal;
  const hasFee = pay.fee_per_member != null;
  // Yuvarlanır (hedef kartlarıyla aynı yüzde), ama eşiğe varmamışken eşiği
  // gösteremez — "%80'desin ama prim yok" çelişkisi olmasın.
  const rawPct = Math.round(Number(pay.month_pct) || 0);
  const pct = pay.eligible ? rawPct : Math.min(rawPct, th - 1);
  const need = Math.max(0, Math.ceil((goal * th) / 100) - done);
  // İlerleme rengi eşiğe oranla: ilk üçte bir kırmızı, ikinci turuncu,
  // son üçte bir sarı; eşik geçilince yeşil.
  const lvl = pay.eligible ? "ok" : pct < th / 3 ? "low" : pct < (th * 2) / 3 ? "mid" : "high";
  // PRİM ORANLI: hedef prim × ulaşma oranı (en fazla %100). Eşiğe kadar
  // "birikir", eşik geçilince kesinleşir. Tutarlar sunucudan (accrued_*).
  const accrBonus = Number(pay.accrued_bonus) || 0;
  const accrTotal = Number(pay.accrued_total) || 0;

  return (
    <section className="sp" aria-label="Aylık prim ve ücret durumu">
      <header className="sp-head">
        <Trophy size={22} className="sp-trophy" aria-hidden="true" />
        <h2>Aylık Prim ve Ücret Durumu</h2>
        <button
          type="button"
          className={"sp-info" + (showCalc ? " on" : "")}
          aria-expanded={showCalc}
          aria-label="Hesap ayrıntısı"
          title="Hesap ayrıntısı"
          onClick={() => setShowCalc((v) => !v)}
        >
          <Info size={18} />
        </button>
      </header>

      {showCalc && (
        <dl className="sp-calc">
          {hasFee && (
            <div>
              <dt>Ücret</dt>
              <dd>
                {fmt(done)} üye × {tl(pay.fee_per_member)} = <b>{tl(pay.earned_fee)}</b>
              </dd>
            </div>
          )}
          {hasBonus && (
            <div>
              <dt>Prim</dt>
              <dd>
                {tl(pay.bonus_amount)} × %{Math.min(100, rawPct)} = <b>{tl(accrBonus)}</b>
                {!pay.eligible && " · kesinleşmedi"}
              </dd>
            </div>
          )}
        </dl>
      )}

      {/* Sade iki kolon: solda birikmiş kazanç, sağda hedefin tamamındaki prim */}
      <div className="sp-stats">
        <div className="sp-stat">
          <span className="sp-stat-label">Şu ana kadar kazandığın</span>
          <b className={"sp-stat-val earned" + (hasBonus && !pay.eligible ? " pending" : "")}>
            {tl(accrTotal)}
          </b>
          <span className="sp-stat-sub">
            {hasBonus
              ? pay.eligible
                ? "Prim kesinleşti"
                : `%${th}${dat(th)} ulaşınca kesinleşir`
              : hasFee
                ? "ücret"
                : "—"}
          </span>
        </div>
        {hasGoal && (
          <div className="sp-stat">
            <span className="sp-stat-label">Hedef prim tutarı</span>
            {hasBonus ? (
              // Eşik geçilmediyse kırmızı, geçildiyse yeşil (ilerleme çubuğuyla aynı renk)
              <b className={"sp-stat-val " + (pay.eligible ? "reached" : "unreached")}>
                {tl(pay.bonus_amount)}
              </b>
            ) : (
              <b className="sp-stat-val unset">Belirlenmedi</b>
            )}
            <span className="sp-stat-sub">aylık hedefin tamamında</span>
          </div>
        )}
      </div>

      {hasGoal && (
        <>
          <div className="sp-prog">
            <div className="sp-prog-top">
              <span>Aylık hedef ilerlemesi</span>
              <span>
                <b>
                  {fmt(done)} / {fmt(goal)}
                </b>{" "}
                yeni üye
              </span>
            </div>
            {/* Eşik işareti ve %100 etiketi çubuğun üstünde; mevcut yüzde altında */}
            <div className="sp-track-wrap" style={{ "--th": `${th}%` }}>
              {th < 100 && <span className="sp-mark-label">%{th}</span>}
              <span className="sp-end-label">%100</span>
              <div
                className={"sp-track lvl-" + lvl}
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={goal}
                aria-valuenow={done}
                aria-label="Aylık hedef"
              >
                <i style={{ width: `max(${Math.min(100, pct)}%, 14px)` }} />
              </div>
              {th < 100 && <span className="sp-mark" aria-hidden="true" />}
              <span className={"sp-now lvl-" + lvl}>%{pct}</span>
            </div>
          </div>

          {!hasBonus ? (
            <div className="sp-alert note">
              <Info size={30} aria-hidden="true" />
              <div>
                <b>Prim tutarı henüz belirlenmedi.</b>
                <p>
                  Yöneticin panelden girdiğinde, aylık hedefinde %{th}
                  {dat(th)} ulaşınca kazanacağın prim burada görünecek.
                </p>
              </div>
            </div>
          ) : pay.eligible ? (
            <div className="sp-alert ok">
              <CircleCheck size={30} aria-hidden="true" />
              <div>
                <b>Tebrikler, bu ayın primini hak ettin!</b>
                <p>
                  Aylık hedefinin %{pct} seviyesindesin. Primin kesinleşti ve hedefe yaklaştıkça artıyor:
                  şu an {tl(accrBonus)}.
                </p>
              </div>
            </div>
          ) : (
            <div className="sp-alert warn">
              <CircleAlert size={30} aria-hidden="true" />
              <div>
                <b>
                  Prim kazanmak için aylık hedefinde %{th}
                  {dat(th)} ulaşmalısın.
                </b>
                <p>
                  Şu an %{pct} seviyesindesin. %{th}
                  {dat(th)} ulaştığında ({fmt(need)} yeni üye daha) biriken primin kesinleşecek.
                </p>
              </div>
            </div>
          )}

          <div className="sp-rules">
            <span className="sp-rules-ic" aria-hidden="true">
              <Gift size={20} />
            </span>
            <div>
              <b>Prim sistemi</b>
              <ul>
                <li>Prim, aylık hedefe ulaşma oranına göre hesaplanır.</li>
                <li>
                  Aylık hedefte %{th}
                  {dat(th)} ulaşan çalışanlar prim alır.
                </li>
                <li>%{th} altında kalanlar {hasFee ? "sadece ücretini kazanır" : "prim alamaz"}.</li>
              </ul>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

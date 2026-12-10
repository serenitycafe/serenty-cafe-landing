import { useEffect, useState } from "react";
import { CalendarCheck, Target, Users } from "lucide-react";
import { supabase } from "../lib/supabase";

// QR ekranının üstündeki hedef kartları — oturumdaki personelin günlük /
// haftalık / aylık YENİ ÜYE hedefi ve gerçekleşen (serentycafe-app
// migrations/20261212100600_staff_goals.sql → my_staff_progress): kasada
// kaydolup ilk yaprağını bu personelden (QR ya da üye numarası) alan müşteri sayısı. Hedefi yönetici Ayarlar > Panel Kullanıcıları'ndan
// girer. Hiç hedef yoksa (ör. yönetici hesabı) hiçbir şey çizilmez.

const PERIODS = [
  { key: "day", label: "Bugün", icon: Users, tone: "orange" },
  { key: "week", label: "Bu hafta", icon: CalendarCheck, tone: "green" },
  { key: "month", label: "Bu ay", icon: Target, tone: "purple" },
];

export const fmt = (n) => (Number(n) || 0).toLocaleString("tr-TR");

/**
 * my_staff_progress — QR ekranındaki selamlama, hedef kartları ve prim kartı
 * aynı veriyi kullanır (tek istek).
 *
 * refreshKey: QR ekranı her okutmada artırır → sayı anında güncellenir.
 * Ayrıca dakikada bir ve sekmeye dönünce tazelenir (gün/hafta dönümü).
 */
export function useStaffProgress(refreshKey = 0) {
  const [data, setData] = useState(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const { data: d, error } = await supabase.rpc("my_staff_progress");
      // Hata sessizce yutulmasın: kartlar görünmüyorsa sebebi konsolda okunur
      if (error) console.warn("my_staff_progress:", error.message);
      if (alive && !error) setData(d);
    };
    load();
    const timer = setInterval(load, 60_000);
    const onVisible = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refreshKey]);

  return data;
}

export default function StaffGoals({ data }) {
  const items = PERIODS.filter((p) => Number(data?.goals?.[p.key]) > 0).map((p) => {
    const goal = Number(data.goals[p.key]);
    const done = Number(data.done?.[p.key]) || 0;
    return { ...p, goal, done, pct: Math.min(100, Math.round((done / goal) * 100)), hit: done >= goal };
  });
  if (!items.length) return null;

  return (
    <section className="sg" aria-label="Yeni üye hedeflerin">
      {items.map(({ icon: Icon, ...it }) => (
        <div className={"sg-item" + (it.hit ? " hit" : "")} key={it.key}>
          <div className="sg-main">
            <span className={"sg-ic tone-" + it.tone} aria-hidden="true">
              <Icon size={24} strokeWidth={2.2} />
            </span>
            <div className="sg-text">
              <span className="sg-label">{it.label}</span>
              <span className="sg-val">
                <b>{fmt(it.done)}</b> / {fmt(it.goal)}
              </span>
              <span className="sg-sub">{it.hit ? "🎉 Hedef tamam!" : "yeni üyeye ulaştı"}</span>
            </div>
          </div>
          <div className="sg-foot">
            <div
              className="sg-bar"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={it.goal}
              aria-valuenow={it.done}
              aria-label={`${it.label} hedefi`}
            >
              {/* Boş çubukta da nokta görünsün (tasarımdaki gibi): en az çubuk yüksekliği kadar */}
              <i style={{ width: `max(${it.pct}%, 12px)` }} />
            </div>
            <span className="sg-pct">%{it.pct}</span>
          </div>
        </div>
      ))}
    </section>
  );
}

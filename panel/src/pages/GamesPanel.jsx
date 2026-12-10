import { useState } from "react";
import { Gamepad2, RefreshCw, Trophy } from "lucide-react";
import { errText, rpc } from "../lib/api";
import { useAsync, useCrud } from "../lib/hooks";
import { can, useCan, usePanelAccess } from "../lib/panelAccess";
import { fmt, fmtDateTime, todayYmd } from "../lib/format";
import CrudSection, { ActivePill } from "../components/CrudSection.jsx";
import SettingsForm from "../components/SettingsForm.jsx";
import { useToast } from "../components/Toast.jsx";
import { Empty, ErrorBox, Field, GradientField, isHex, Loading, PageHead, Pill, Section, Switch, useConfirm } from "../components/ui.jsx";

const thisMonth = () => todayYmd().slice(0, 7);
const prevMonth = (ym) => {
  const [y, m] = ym.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
};
const monthLabel = (v) => {
  const ym = String(v || "").slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(ym)) return "—";
  return new Date(`${ym}-15T12:00:00Z`).toLocaleDateString("tr-TR", { month: "long", year: "numeric" });
};

function PrizeTextEditor({ value, onChange, disabled }) {
  const v = value && typeof value === "object" ? value : {};
  return (
    <div className="sub-fieldset form-grid">
      <Field label="Ödül başlığı" id="gp-title" className="span-2">
        <input id="gp-title" value={v.title || ""} maxLength={80} disabled={disabled} onChange={(e) => onChange({ ...v, title: e.target.value })} />
      </Field>
      <Field label="Alt metin" id="gp-sub" className="span-2">
        <input id="gp-sub" value={v.sub || ""} maxLength={120} disabled={disabled} onChange={(e) => onChange({ ...v, sub: e.target.value })} />
      </Field>
    </div>
  );
}

function Leaderboards({ gameNames }) {
  const access = usePanelAccess();
  const toast = useToast();
  const confirm = useConfirm();
  const canAward = can(access, "games", true);
  const [month, setMonth] = useState(thisMonth());
  const [busy, setBusy] = useState(false);
  const q = useAsync(() => rpc("admin_game_overview", { p_month: `${month}-01` }), [month]);
  const d = q.data;
  const last = prevMonth(thisMonth());

  async function award() {
    const ok = await confirm({
      title: `${monthLabel(last)} birincileri ödüllendirilsin mi?`,
      body: "Ödüllü ve aktif her oyunun ay birincisine ayarlardaki sayıda ücretsiz kahve tanımlanır ve bildirim gider. Daha önce ödüllendirilmiş oyunlar atlanır.",
      confirmLabel: "Ödüllendir",
    });
    if (!ok) return;
    setBusy(true);
    try {
      const r = await rpc("award_game_winners", { p_month: `${last}-01` });
      const n = (r?.winners || []).length;
      toast.success(n ? `${n} oyuncu ödüllendirildi.` : "Ödüllendirilecek yeni birinci yok (zaten verilmiş ya da oyuncu yok).");
      q.reload();
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section
      title="Liderlik tabloları"
      sub={`${monthLabel(d?.month || month)} · her oyunun ilk 10'u`}
      actions={
        <>
          <label className="sr-only" htmlFor="gm-month">
            Ay
          </label>
          <input id="gm-month" type="month" className="filter-select" value={month} max={thisMonth()} onChange={(e) => e.target.value && setMonth(e.target.value)} />
          <button type="button" className="btn-secondary" onClick={() => q.reload()} disabled={q.loading} aria-label="Yenile">
            <RefreshCw size={15} className={q.loading ? "spin" : ""} aria-hidden="true" />
          </button>
          {canAward && (
            <button type="button" className="btn-gold" onClick={award} disabled={busy}>
              <Trophy size={15} aria-hidden="true" /> {busy ? "Ödüllendiriliyor…" : "Geçen ayın birincilerini ödüllendir"}
            </button>
          )}
        </>
      }
    >
      <ErrorBox error={q.error} onRetry={q.reload} />
      {!d && q.loading ? (
        <Loading />
      ) : d ? (
        <>
          <div className="board-grid">
            {(d.games || []).map((g) => (
              <div key={g.id} className={"board-card" + (g.is_active ? "" : " inactive")}>
                <div className="board-head">
                  <b>{g.name}</b>
                  <span className="pill-row">
                    {g.prize && <Pill cls="accent">Ödüllü</Pill>}
                    {!g.is_active && <Pill cls="neutral">Pasif</Pill>}
                  </span>
                </div>
                <p className="dt-sub">
                  {fmt(g.players)} oyuncu · {fmt(g.plays)} oyun
                </p>
                {g.award && (
                  <p className="board-award">
                    <Trophy size={14} aria-hidden="true" />{" "}
                    {g.award.user ? `${g.award.user} · ${fmt(g.award.score)} puan · ${g.award.rewards} kahve` : "Bu ay için oyuncu yoktu"}
                  </p>
                )}
                {!(g.top || []).length ? (
                  <p className="field-hint">Bu ay skor yok.</p>
                ) : (
                  <ol className="board-list">
                    {g.top.map((t, i) => (
                      <li key={i}>
                        <span className="board-rank">{i + 1}</span>
                        <span className="board-name">
                          {t.name} <span className="dt-sub">#{t.member_code}</span>
                        </span>
                        <b className="num">{fmt(t.score)}</b>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            ))}
          </div>

          <h3 className="mini-title">Ödül geçmişi</h3>
          {!(d.awards || []).length ? (
            <Empty>Henüz ödül verilmedi.</Empty>
          ) : (
            <div className="table-wrap">
              <div className="table-scroll">
                <table className="dtable">
                  <thead>
                    <tr>
                      <th>Ay</th>
                      <th>Oyun</th>
                      <th>Birinci</th>
                      <th className="num">Skor</th>
                      <th className="num">Kahve</th>
                      <th>Verildi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.awards.map((a, i) => (
                      <tr key={`${a.month}-${a.game_id}-${i}`}>
                        <td data-label="Ay">{monthLabel(a.month)}</td>
                        <td data-label="Oyun">{gameNames[a.game_id] || a.game_id}</td>
                        <td data-label="Birinci">{a.user ? `${a.user} #${a.member_code}` : <span className="dt-sub">Oyuncu yok</span>}</td>
                        <td className="num" data-label="Skor">{a.score != null ? fmt(a.score) : "—"}</td>
                        <td className="num" data-label="Kahve">{fmt(a.rewards)}</td>
                        <td className="nowrap" data-label="Verildi">{fmtDateTime(a.awarded_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      ) : null}
    </Section>
  );
}

export default function GamesPanel() {
  const access = usePanelAccess();
  const canEdit = useCan("games", true);
  const games = useCrud("games", { order: [["sort", true]] });
  const gameNames = Object.fromEntries(games.rows.map((g) => [g.id, g.name]));

  return (
    <div className="wrap wide">
      <PageHead
        icon={Gamepad2}
        title="Oyunlar"
        sub="Oyunlar uygulamaya gömülüdür; buradan yalnız metinlerini, renklerini, ödül durumunu ve görünürlüğünü değiştirebilirsin. Her ayın birincisi ücretsiz kahve kazanır."
      />

      {(can(access, "games") || can(access, "analytics")) && <Leaderboards gameNames={gameNames} />}

      <SettingsForm
        title="Ödül ayarları"
        fields={[
          {
            key: "games.prize",
            label: "Oyunlar ekranındaki ödül metni",
            wide: true,
            validate: (v) => (!v?.title?.trim() ? "Ödül başlığı boş olamaz." : null),
            render: (v, set, { disabled }) => <PrizeTextEditor value={v} onChange={set} disabled={disabled} />,
          },
          { key: "games.prize_rewards", label: "Ay birincisine verilen ücretsiz kahve", type: "int", min: 1, max: 10 },
        ]}
      />

      <CrudSection
        title="Oyun listesi"
        sub="Yeni oyun eklenemez ya da silinemez; oyunun kendisi uygulama sürümüyle gelir."
        crud={games}
        canEdit={canEdit}
        allowCreate={false}
        allowDelete={false}
        modalSize="md"
        rowLabel={(g) => g.name}
        columns={[
          {
            label: "Oyun",
            render: (g) => (
              <span className="row-media">
                <span className="row-media-none" style={{ background: `linear-gradient(135deg, ${g.colors?.[0]}, ${g.colors?.[1]})` }} aria-hidden="true" />
                <span>
                  <b>{g.name}</b>
                  <span className="dt-sub">{g.tagline}</span>
                </span>
              </span>
            ),
          },
          { label: "Tür", render: (g) => g.genre || "—" },
          { label: "En yüksek skor", className: "num", render: (g) => fmt(g.max_score) },
          {
            label: "Durum",
            render: (g) => (
              <span className="pill-row">
                <ActivePill active={g.is_active} />
                {g.prize && <Pill cls="accent">Ödüllü</Pill>}
                {g.badge && <Pill cls="info">{g.badge}</Pill>}
              </span>
            ),
          },
        ]}
        blank={() => ({})}
        validate={(d) => {
          if (!d.name?.trim()) return "Oyun adı zorunlu.";
          if (!isHex(d.colors?.[0]) || !isHex(d.colors?.[1])) return "Renkler #RRGGBB biçiminde olmalı.";
          if (!(Number.isInteger(Number(d.max_score)) && Number(d.max_score) > 0)) return "En yüksek skor pozitif tam sayı olmalı.";
          return null;
        }}
        toDb={(d) => ({
          name: d.name.trim(),
          tagline: d.tagline || "",
          genre: d.genre || "",
          colors: d.colors.map((c) => c.toUpperCase()),
          icon: d.icon?.trim() || "gamepad-2",
          badge: d.badge?.trim() || null,
          prize: !!d.prize,
          max_score: Math.round(Number(d.max_score)),
          sort: Number(d.sort) || 0,
          is_active: !!d.is_active,
        })}
        renderForm={(d, set, { readOnly }) => (
          <div className="form-grid">
            <Field label="Ad" id="gm-name" required>
              <input id="gm-name" value={d.name || ""} maxLength={40} onChange={(e) => set({ name: e.target.value })} />
            </Field>
            <Field label="Tür" id="gm-genre" hint="Ör. Refleks, Bulmaca (en fazla 20)">
              <input id="gm-genre" value={d.genre || ""} maxLength={20} onChange={(e) => set({ genre: e.target.value })} />
            </Field>
            <Field label="Kısa açıklama" id="gm-tag" className="span-2" hint={`${(d.tagline || "").length}/80`}>
              <input id="gm-tag" value={d.tagline || ""} maxLength={80} onChange={(e) => set({ tagline: e.target.value })} />
            </Field>
            <div className="field span-2">
              <span className="field-label">Kart renkleri</span>
              <GradientField idPrefix="gm-col" value={d.colors} onChange={(v) => set({ colors: v })} disabled={readOnly} />
            </div>
            <Field label="Rozet" id="gm-badge" hint="Ör. YENİ (en fazla 16)">
              <input id="gm-badge" value={d.badge || ""} maxLength={16} onChange={(e) => set({ badge: e.target.value })} />
            </Field>
            <Field label="İkon" id="gm-icon" hint="Uygulamadaki ikon adı">
              <input id="gm-icon" value={d.icon || ""} maxLength={40} onChange={(e) => set({ icon: e.target.value })} />
            </Field>
            <Field label="Kabul edilen en yüksek skor" id="gm-max" hint="Hile koruması: üstündeki skorlar reddedilir.">
              <input id="gm-max" type="number" min={1} step={1} value={d.max_score ?? ""} onChange={(e) => set({ max_score: e.target.value })} />
            </Field>
            <Field label="Sıra" id="gm-sort">
              <input id="gm-sort" type="number" value={d.sort ?? 0} onChange={(e) => set({ sort: e.target.value })} />
            </Field>
            <div className="span-2 switch-grid">
              <Switch label="Ödüllü" desc="Ay birincisi ücretsiz kahve kazanır" checked={!!d.prize} onChange={(v) => set({ prize: v })} />
              <Switch label="Aktif" desc="Pasif oyun uygulamada görünmez" checked={!!d.is_active} onChange={(v) => set({ is_active: v })} />
            </div>
          </div>
        )}
      />
    </div>
  );
}

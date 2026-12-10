import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { refreshNavBadges } from "../../lib/navBadges";
import { useToast } from "../Toast.jsx";
import { Empty, Note, Section, Table } from "./ui.jsx";
import { arr, errText, fmt, fmtRel, isNum, useRpc } from "./util";

// Uyarılar — app_health_alerts_list / app_health_alert_update /
// app_health_alert_rules / app_health_alert_rule_update
// (supabase/app_health_alerts.sql). Fonksiyonlar yoksa boş durum.

const A_STATUS = {
  open: { label: "Açık", cls: "ah-crit" },
  acknowledged: { label: "Onaylandı", cls: "ah-warn" },
  resolved: { label: "Çözüldü", cls: "ah-ok" },
};
const A_SEV = { critical: { label: "Kritik", cls: "ah-crit" }, warning: { label: "Uyarı", cls: "ah-warn" } };
const FILTERS = [
  ["open", "Açık"],
  ["acknowledged", "Onaylanan"],
  ["resolved", "Çözülen"],
  ["", "Tüm geçmiş"],
];
const PAGE = 50;
const MISSING = "Uyarı sistemi henüz kurulmamış (supabase/app_health_alerts.sql uygulanmadı).";

const pill = (map, k) => {
  const s = map[k] || { label: k || "—", cls: "ah-neutral" };
  return <span className={"pill " + s.cls}>{s.label}</span>;
};

function AlertList({ canEdit }) {
  const toast = useToast();
  const [status, setStatus] = useState("open");
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(null);
  const q = useRpc(
    "app_health_alerts_list",
    { p_status: status || null, p_limit: PAGE, p_offset: page * PAGE },
    "Uyarılar",
    { quietMissing: true },
  );
  const rows = arr(q.data?.rows);
  const total = Number(q.data?.total) || 0;

  async function update(a, next) {
    setBusy(a.id);
    const { error } = await supabase.rpc("app_health_alert_update", { p_id: a.id, p_status: next });
    setBusy(null);
    if (error) return toast.error("Uyarı güncellenemedi: " + errText(error));
    toast.success(next === "resolved" ? "Uyarı çözüldü olarak kapatıldı" : "Uyarı onaylandı");
    q.reload();
    refreshNavBadges();
  }

  return (
    <Section title="Uyarılar">
      <div className="filter-bar ah-chips" role="group" aria-label="Uyarı durumu">
        {FILTERS.map(([k, l]) => (
          <button
            key={l}
            className={"chip" + (status === k ? " on" : "")}
            onClick={() => {
              setStatus(k);
              setPage(0);
            }}
          >
            {l}
          </button>
        ))}
      </div>
      {q.loading && !q.data ? (
        <Empty>Yükleniyor…</Empty>
      ) : q.missing ? (
        <Empty>{MISSING}</Empty>
      ) : !rows.length ? (
        <Empty>{status === "open" ? "Açık uyarı yok" : "Kayıt yok"}</Empty>
      ) : (
        <div className="ah-alerts">
          {rows.map((a) => (
            <div key={a.id} className={"ah-card ah-alert ah-alert-" + (a.status || "open")}>
              <div className="ah-alert-head">
                <div className="ah-alert-pills">
                  {pill(A_SEV, a.severity)} {pill(A_STATUS, a.status)}
                  {Number(a.trigger_count) > 1 && <span className="ah-muted">{fmt(a.trigger_count)} kez tetiklendi</span>}
                </div>
                {canEdit && a.status !== "resolved" && (
                  <div className="dt-actions">
                    {a.status === "open" && (
                      <button className="mini-btn" disabled={busy === a.id} onClick={() => update(a, "acknowledged")}>
                        Onayla
                      </button>
                    )}
                    <button className="mini-btn" disabled={busy === a.id} onClick={() => update(a, "resolved")}>
                      Çözüldü
                    </button>
                  </div>
                )}
              </div>
              <b className="ah-alert-title">{a.title}</b>
              {a.message && <p className="ah-alert-msg">{a.message}</p>}
              <div className="ah-alert-meta">
                {isNum(a.value) && (
                  <span>
                    Değer <b>{fmt(a.value)}</b>
                    {isNum(a.threshold) ? ` · eşik ${fmt(a.threshold)}` : ""}
                  </span>
                )}
                <span>Açıldı {fmtRel(a.opened_at)}</span>
                <span>Son tetiklenme {fmtRel(a.last_triggered_at)}</span>
                {a.notified_at && <span>Bildirim {fmtRel(a.notified_at)}</span>}
                {a.acknowledged_at && <span>Onay {fmtRel(a.acknowledged_at)}</span>}
                {a.resolved_at && <span>Çözüm {fmtRel(a.resolved_at)}</span>}
              </div>
            </div>
          ))}
        </div>
      )}
      {total > PAGE && (
        <div className="ah-pager">
          <span className="count">
            {fmt(page * PAGE + 1)}–{fmt(Math.min(total, (page + 1) * PAGE))} / {fmt(total)}
          </span>
          <button className="mini-btn" disabled={page <= 0} onClick={() => setPage(page - 1)}>‹ Önceki</button>
          <button className="mini-btn" disabled={(page + 1) * PAGE >= total} onClick={() => setPage(page + 1)}>Sonraki ›</button>
        </div>
      )}
    </Section>
  );
}

const NUM_FIELDS = [
  ["threshold", "Eşik"],
  ["window_minutes", "Pencere (dk)"],
  ["min_sample", "Asgari örnek"],
  ["cooldown_minutes", "Bekleme (dk)"],
];

function RuleRow({ rule, canEdit, onSaved }) {
  const toast = useToast();
  const [draft, setDraft] = useState(rule);
  const [saving, setSaving] = useState(false);
  useEffect(() => setDraft(rule), [rule]);
  const patch = {};
  for (const [k] of NUM_FIELDS) if (String(draft[k] ?? "") !== String(rule[k] ?? "")) patch[k] = draft[k] === "" ? null : Number(draft[k]);
  for (const k of ["enabled", "notify_push", "severity"]) if (draft[k] !== rule[k]) patch[k] = draft[k];
  const dirty = Object.keys(patch).length > 0;
  const invalid = NUM_FIELDS.some(([k]) => draft[k] !== "" && draft[k] != null && !Number.isFinite(Number(draft[k])));

  async function save() {
    setSaving(true);
    const { data, error } = await supabase.rpc("app_health_alert_rule_update", { p_key: rule.key, p_patch: patch });
    setSaving(false);
    if (error) return toast.error("Kural kaydedilemedi: " + errText(error));
    toast.success(`"${rule.label || rule.key}" kaydedildi`);
    onSaved(data || { ...rule, ...patch });
  }

  return (
    <tr className={draft.enabled ? "" : "inactive"}>
      <td>
        <span className="dt-name">{rule.label || rule.key}</span>
        {rule.description && <div className="dt-sub">{rule.description}</div>}
        {rule.unit && <div className="dt-sub">Birim: {rule.unit}</div>}
      </td>
      {NUM_FIELDS.map(([k, l]) => (
        <td key={k}>
          <input
            className="ah-num"
            type="number"
            inputMode="decimal"
            aria-label={`${rule.label || rule.key} — ${l}`}
            value={draft[k] ?? ""}
            disabled={!canEdit}
            onChange={(e) => setDraft({ ...draft, [k]: e.target.value })}
          />
        </td>
      ))}
      <td>
        <select
          className="filter-select ah-select-sm"
          value={draft.severity || "warning"}
          disabled={!canEdit}
          onChange={(e) => setDraft({ ...draft, severity: e.target.value })}
          aria-label="Önem"
        >
          <option value="critical">Kritik</option>
          <option value="warning">Uyarı</option>
        </select>
      </td>
      <td>
        <label className="ah-toggle">
          <input type="checkbox" checked={!!draft.enabled} disabled={!canEdit} onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })} />
          <span>{draft.enabled ? "Açık" : "Kapalı"}</span>
        </label>
      </td>
      <td>
        <label className="ah-toggle">
          <input type="checkbox" checked={!!draft.notify_push} disabled={!canEdit} onChange={(e) => setDraft({ ...draft, notify_push: e.target.checked })} />
          <span>{draft.notify_push ? "Bildir" : "Sessiz"}</span>
        </label>
      </td>
      <td className="ah-nowrap">
        {canEdit && (
          <button className="mini-btn" disabled={!dirty || invalid || saving} onClick={save}>
            {saving ? "Kaydediliyor…" : "Kaydet"}
          </button>
        )}
        {rule.updated_at && <div className="dt-sub">{fmtRel(rule.updated_at)}</div>}
      </td>
    </tr>
  );
}

function Rules({ canEdit }) {
  const q = useRpc("app_health_alert_rules", {}, "Uyarı kuralları", { quietMissing: true });
  const [rules, setRules] = useState([]);
  useEffect(() => setRules(arr(q.data)), [q.data]);
  return (
    <Section title="Uyarı kuralları">
      <Note>
        Kurallar 10 dakikada bir değerlendirilir. Asgari örneğin altında kalan ölçüm uyarı üretmez; bekleme süresi aynı uyarının
        tekrar bildirilmesini sınırlar.
      </Note>
      {q.loading && !q.data ? (
        <Empty>Yükleniyor…</Empty>
      ) : q.missing ? (
        <Empty>{MISSING}</Empty>
      ) : !rules.length ? (
        <Empty>Tanımlı kural yok</Empty>
      ) : (
        <Table
          minWidth={980}
          head={
            <>
              <th>Kural</th>
              {NUM_FIELDS.map(([k, l]) => (
                <th key={k}>{l}</th>
              ))}
              <th>Önem</th>
              <th>Durum</th>
              <th>Push</th>
              <th />
            </>
          }
        >
          {rules.map((r) => (
            <RuleRow
              key={r.key}
              rule={r}
              canEdit={canEdit}
              onSaved={(nr) => setRules((list) => list.map((x) => (x.key === nr.key ? nr : x)))}
            />
          ))}
        </Table>
      )}
    </Section>
  );
}

export default function Alerts({ canEdit }) {
  return (
    <>
      <AlertList canEdit={canEdit} />
      <Rules canEdit={canEdit} />
    </>
  );
}

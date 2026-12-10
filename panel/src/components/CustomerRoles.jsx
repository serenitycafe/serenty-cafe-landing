import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import { errText, rpc } from "../lib/api";
import "../styles/CustomerRoles.css";
import { itemText } from "../lib/loyaltyItem";

// =============================================================================
// Müşteri rolleri — Koordinat UsersPanel "Roller" kartı ve "Rol & Seviye" modalı.
// Kullanıcılar sayfası (UsersPanel.jsx) bunları içe aktarır.
//
// Sunucu (serentycafe-app, 20261212100500_students_roles_discounts.sql):
//   custom_roles tablosu (name, default_free_coffees, color, tier) — yazma: discounts düzenle
//   admin_set_customer_role(p_user, p_role, p_apply_default_free, p_forced_tier)
//     — customers ya da discounts düzenle. (Koordinat'taki adı admin_set_user_role;
//       Serenity'de o ad panel rolü — customer/staff/admin — için kullanılıyor.)
// Seviyeler public.tiers'tan (Seviye İndirimleri / Seviyeler & Rozetler sayfaları).
// =============================================================================

const TIER_ICON_EMOJI = {
  sprout: "🌱",
  leaf: "🍃",
  leaves: "🌿",
  tree: "🌳",
  "pine-tree": "🌲",
  flower: "🌸",
  coffee: "☕",
  star: "⭐",
  crown: "👑",
  gem: "💎",
  award: "🏅",
  medal: "🏅",
  trophy: "🏆",
  sparkles: "✨",
};
export const tierEmoji = (t) => (t?.is_student || t?.student ? "🎓" : TIER_ICON_EMOJI[t?.icon]) || "🏷️";

/** Rolleri yükler ve seviye seçeneklerini (Otomatik + tiers) üretir. */
export function useCustomerRoles(tiers) {
  const [roles, setRoles] = useState([]);

  const loadRoles = useCallback(async () => {
    const { data, error } = await supabase
      .from("custom_roles")
      .select("name, default_free_coffees, color, tier")
      .order("name", { ascending: true });
    if (!error) setRoles(data || []);
    else console.error(error);
  }, []);

  useEffect(() => {
    loadRoles();
  }, [loadRoles]);

  // Seçenek listesi. Tablo rozeti, rol editörü ve modal bunu kullanır.
  const tierOptions = useMemo(
    () => [
      { key: "", get label() { return itemText("Otomatik ({urun.dat} göre)"); }, emoji: "⚙️" },
      ...(tiers || [])
        .filter((t) => t.is_active !== false)
        .map((t) => ({
          key: t.id,
          label: t.name || t.id,
          emoji: tierEmoji(t),
          discount: Number(t.discount) || 0,
          student: !!t.is_student,
        })),
    ],
    [tiers]
  );

  return { roles, loadRoles, tierOptions };
}

/** Rol ata / kaldır (+ isteğe bağlı kişiye özel seviye). forcedTier: "" = otomatik. */
export async function assignCustomerRole(userId, roleName, applyDefault, forcedTier) {
  const data = await rpc(
    "admin_set_customer_role",
    {
      p_user: userId,
      p_role: roleName || null,
      p_apply_default_free: applyDefault,
      p_forced_tier: forcedTier, // "" → otomatik; RPC bunu null'a çevirir
    },
    { unknown_role: "Tanımsız rol.", invalid_tier: "Geçersiz seviye.", not_found: "Kullanıcı bulunamadı." }
  );
  let msg = data?.message || "Kaydedildi";
  if (data?.granted_free > 0) msg += ` (+${data.granted_free} ${itemText("bedava {urun}")})`;
  return msg;
}

// =============================================================================
// Roller yönetimi — oluştur / sil / varsayılan bedava kahve
// =============================================================================
export function RolesManager({ roles, tierOptions, onChanged, toast, canEdit = true }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null); // düzenlenen rol adı (null = yeni)
  const [name, setName] = useState("");
  const [free, setFree] = useState(0);
  const [color, setColor] = useState("#B87333");
  const [tier, setTier] = useState(""); // "" = seviye yok
  const [busy, setBusy] = useState(false);

  // Yeni rol formunu aç.
  function startNew() {
    setEditing(null);
    setName("");
    setFree(0);
    setColor("#B87333");
    setTier("");
    setOpen(true);
  }

  // Mevcut rolü düzenlemeye başla (ad kilitli, sayı/renk/seviye düzenlenir).
  function startEdit(r) {
    setEditing(r.name);
    setName(r.name);
    setFree(r.default_free_coffees || 0);
    setColor(r.color || "#B87333");
    setTier(r.tier || "");
    setOpen(true);
  }

  function closeForm() {
    setOpen(false);
    setEditing(null);
  }

  async function saveRole() {
    const n = name.trim();
    if (!n) {
      toast.error("Rol adı gir");
      return;
    }
    setBusy(true);
    // name birincil anahtar → aynı isim = güncelle, yeni isim = ekle (silmeden).
    const { error } = await supabase.from("custom_roles").upsert(
      {
        name: n.slice(0, 30),
        default_free_coffees: Math.max(0, Math.min(20, Math.round(Number(free) || 0))),
        color,
        tier: tier || null, // "" → null (seviyesiz rol)
      },
      { onConflict: "name" }
    );
    setBusy(false);
    if (error) {
      toast.error("Kaydedilemedi: " + errText(error));
      return;
    }
    toast.success(editing ? `Rol güncellendi: ${n}` : `Rol eklendi: ${n}`);
    closeForm();
    onChanged();
  }

  async function removeRole(n) {
    if (!window.confirm(`"${n}" rolü silinsin mi? (Kullanıcıların rolü boşalır)`)) return;
    const { error } = await supabase.from("custom_roles").delete().eq("name", n);
    if (error) {
      toast.error("Silinemedi: " + errText(error));
      return;
    }
    toast.success(`Rol silindi: ${n}`);
    if (editing === n) closeForm();
    onChanged();
  }

  return (
    <section className="content-section">
      <div className="content-head">
        <h2>Roller</h2>
        <div className="content-actions">
          {open ? (
            <button className="btn-secondary" onClick={closeForm}>
              Kapat
            </button>
          ) : (
            <button className="btn-secondary" onClick={startNew} disabled={!canEdit}>
              + Yeni Rol
            </button>
          )}
        </div>
      </div>
      <p className="hint">
        {itemText("Rol atanınca role tanımlı varsayılan bedava {urun} otomatik eklenir.")}
        Role bir <b>seviye</b> bağlarsan (Seviye İndirimleri sayfasındaki
        indirim uygulanır), o rolü alan kullanıcı {itemText("{urun}")} sayısından bağımsız o
        indirimi kazanır. Mevcut rolü düzenlemek için ✎ simgesine bas.
      </p>

      {open && (
        <div className="role-form">
          <div className="field">
            <label>Rol adı</label>
            <input
              value={name}
              placeholder="VIP"
              maxLength={30}
              disabled={!!editing}
              title={editing ? "Rol adı değiştirilemez" : ""}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="field">
            <label>{itemText("Varsayılan bedava {urun}")}</label>
            <input type="number" min={0} max={20} value={free} onChange={(e) => setFree(e.target.value)} />
          </div>
          <div className="field">
            <label>Seviye (indirim)</label>
            <select className="filter-select" value={tier} onChange={(e) => setTier(e.target.value)}>
              {tierOptions.map((t) => (
                <option key={t.key || "none"} value={t.key}>
                  {t.emoji} {t.key ? t.label : "Seviye yok"}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Renk</label>
            <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
          </div>
          <button className="btn-primary" disabled={busy || !canEdit} onClick={saveRole}>
            {busy ? "…" : editing ? "Güncelle" : "Kaydet"}
          </button>
        </div>
      )}

      {roles.length === 0 ? (
        <div className="empty">Henüz rol tanımlı değil.</div>
      ) : (
        <div className="role-chips">
          {roles.map((r) => (
            <span
              key={r.name}
              className={"role-chip" + (editing === r.name ? " editing" : "")}
              style={{ borderColor: r.color || "#B87333" }}
            >
              <span className="role-dot" style={{ background: r.color || "#B87333" }} />
              {r.name}
              {r.default_free_coffees > 0 && <span className="role-free">+{r.default_free_coffees}{itemText("{urun.emoji}")}</span>}
              {r.tier && (
                <span className="role-tier" title="Bu role bağlı seviye">
                  {tierOptions.find((t) => t.key === r.tier)?.emoji}{" "}
                  {tierOptions.find((t) => t.key === r.tier)?.label}
                </span>
              )}
              {canEdit && (
                <>
                  <button className="role-edit" title="Düzenle" onClick={() => startEdit(r)}>
                    ✎
                  </button>
                  <button className="role-del" title="Sil" onClick={() => removeRole(r.name)}>
                    ✕
                  </button>
                </>
              )}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

// =============================================================================
// Rol atama modalı
// =============================================================================
export function RoleModal({ user, displayName, roles, tierOptions, onClose, onSet }) {
  const [selected, setSelected] = useState(user.custom_role || "");
  const [applyDefault, setApplyDefault] = useState(true);
  // Sabit seviye — "" = otomatik. Kullanıcının mevcut forced_tier'ı ile başlar.
  const [tier, setTier] = useState(user.forced_tier || "");
  const [busy, setBusy] = useState(false);
  const name = displayName(user);
  const selectedDef = roles.find((r) => r.name === selected);
  const tierOf = (key) => tierOptions.find((t) => t.key === key);
  const currentTier = user.forced_tier ? tierOf(user.forced_tier) : null;

  // Esc ile kapat — sheet/modal alışkanlığı.
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function submit() {
    setBusy(true);
    const ok = await onSet(user.id, selected, applyDefault, tier);
    setBusy(false);
    if (ok) onClose();
  }

  // "Rolsüz" + tanımlı roller — hepsi aynı seçilebilir kart biçiminde.
  const roleChoices = [
    { name: "", label: "Rolsüz", color: null, meta: ["Rol atanmaz"] },
    ...roles.map((r) => ({
      name: r.name,
      label: r.name,
      color: r.color || "#B87333",
      meta: [
        r.default_free_coffees > 0 ? `+${r.default_free_coffees} bedava` : null,
        r.tier ? `${tierOf(r.tier)?.label || r.tier} seviye` : null,
      ].filter(Boolean),
    })),
  ];

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal rm-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rm-title"
        onClick={(e) => e.stopPropagation()}
      >
        {/* SABİT BAŞLIK — gövde kayarken yerinde kalır */}
        <div className="rm-head">
          <div className="rm-avatar" aria-hidden="true">
            {(name.trim()[0] || "?").toLocaleUpperCase("tr")}
          </div>
          <div className="rm-head-text">
            <h3 id="rm-title">Rol &amp; Seviye</h3>
            <div className="rm-user">
              <b>{name}</b>
              {user.email && name !== user.email && <span>{user.email}</span>}
            </div>
            {(user.custom_role || currentTier || user.is_student) && (
              <div className="rm-current">
                {user.custom_role && <span className="rm-tag">🏷️ {user.custom_role}</span>}
                {currentTier && (
                  <span className="rm-tag">
                    {currentTier.emoji} {currentTier.label}
                  </span>
                )}
                {user.is_student && <span className="rm-tag">🎓 Onaylı öğrenci</span>}
              </div>
            )}
          </div>
          <button className="modal-x" onClick={onClose} aria-label="Kapat">
            ✕
          </button>
        </div>

        {/* KAYAN GÖVDE */}
        <div className="rm-body">
          <section className="rm-section">
            <div className="rm-section-head">
              <h4>Rol</h4>
              <span>{roles.length} rol tanımlı</span>
            </div>
            {roles.length === 0 ? (
              <div className="empty">
                Henüz rol tanımlı değil. Rol atamak için önce yukarıdaki <b>Roller</b> bölümünden{" "}
                <b>+ Yeni Rol</b> oluştur. (Seviye atamak için role gerek yok.)
              </div>
            ) : (
              <div className="rm-grid rm-grid-roles" role="radiogroup" aria-label="Rol">
                {roleChoices.map((r) => {
                  const on = selected === r.name;
                  return (
                    <button
                      key={r.name || "none"}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      className={"rm-option" + (on ? " on" : "")}
                      onClick={() => setSelected(r.name)}
                      title={r.label}
                    >
                      <span
                        className={"rm-dot" + (r.color ? "" : " rm-dot-empty")}
                        style={r.color ? { background: r.color } : undefined}
                      />
                      <span className="rm-option-text">
                        <span className="rm-option-label">{r.label}</span>
                        {r.meta.length > 0 && <span className="rm-option-meta">{r.meta.join(" · ")}</span>}
                      </span>
                      <span className="rm-check" aria-hidden="true">
                        ✓
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Seçili rolün seviyesi varsa net bir bilgilendirme kutusu */}
            {selectedDef?.tier && (
              <div className="info-box">
                <span className="info-box-ic">✨</span>
                <span>
                  Bu rol <b>{tierOf(selectedDef.tier)?.label || selectedDef.tier}</b> seviyesi verir — kullanıcı
                  her okutmada bu seviyenin indirimini alır ({itemText("{urun}")} sayısından bağımsız).
                </span>
              </div>
            )}

            {/* Rolün varsayılan bedava kahvesi varsa ekleme toggle'ı */}
            {selected && (selectedDef?.default_free_coffees || 0) > 0 && (
              <label className="toggle-row toggle-inset">
                <div className="toggle-info">
                  <span className="toggle-label">{itemText("Varsayılan bedava {urun.acc} ekle")}</span>
                  <span className="toggle-desc">+{selectedDef.default_free_coffees} {itemText("bedava {urun}")} hakkı</span>
                </div>
                <span className="switch">
                  <input type="checkbox" checked={applyDefault} onChange={(e) => setApplyDefault(e.target.checked)} />
                  <span className="slider" />
                </span>
              </label>
            )}
          </section>

          {/* Kullanıcıya ÖZEL seviye override — rolden bağımsız. Genelde role
              seviye bağlamak yeterli; bu, tek kişiye rol dışı ekstra içindir. */}
          <section className="rm-section">
            <div className="rm-section-head">
              <h4>Kişiye Özel Seviye</h4>
              <span>İsteğe bağlı</span>
            </div>
            <div className="rm-grid rm-grid-tiers" role="radiogroup" aria-label="Kişiye özel seviye">
              {tierOptions.map((t) => {
                const on = tier === t.key;
                const sub = !t.key ? itemText("{Urun} sayısına göre") : t.discount > 0 ? `%${t.discount} indirim` : "İndirim yok";
                return (
                  <button
                    key={t.key || "auto"}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    className={"rm-option rm-tier" + (on ? " on" : "")}
                    onClick={() => setTier(t.key)}
                    title={t.key ? t.label : "Otomatik"}
                  >
                    <span className="rm-tier-emoji">{t.emoji}</span>
                    <span className="rm-option-text">
                      <span className="rm-option-label">{t.key ? t.label : "Otomatik"}</span>
                      <span className="rm-option-meta">
                        {sub}
                        {t.student ? " · öğrenci" : ""}
                      </span>
                    </span>
                    <span className="rm-check" aria-hidden="true">
                      ✓
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="modal-note">
              Genelde <b>role seviye bağlamak yeterli</b> — bunu Otomatik bırak. Yalnızca bu kişiye, rolünden
              bağımsız ekstra seviye vermek istersen seç. Kullanıcı zaten daha üst seviyedeyse <b>düşürülmez</b>.
            </p>
          </section>
        </div>

        {/* SABİT ALT ÇUBUK */}
        <div className="modal-actions rm-actions">
          <button className="btn-secondary" onClick={onClose}>
            Vazgeç
          </button>
          <button className="btn-primary" disabled={busy} onClick={submit}>
            {busy ? "Kaydediliyor…" : "Kaydet"}
          </button>
        </div>
      </div>
    </div>
  );
}

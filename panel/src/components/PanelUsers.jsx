import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { PANEL_MODULES } from "../lib/panelAccess";
import { emailError, normalizeEmail } from "../lib/email";
import { Check, Eye, EyeOff, KeyRound, Lock, Pencil, ShieldCheck, Sparkles, Trash2, UserCog, UserMinus, X } from "lucide-react";
import { useToast } from "./Toast.jsx";

// Ayarlar > Panel Kullanıcıları — kasa paneline giriş yapacak hesaplar.
// Yalnız YÖNETİCİ görür. Hesap açma / şifre / yetki işlemleri Edge Function
// `panel-users` üzerinden (auth kullanıcısı yalnız service_role ile açılır).
// Yetkinin asıl uygulaması sunucuda: supabase/panel_users.sql.
//   Yönetici → tüm modüller + bu ekran
//   Personel → modül başına Yok / Görüntüle / Düzenle

const MIN_PASSWORD = 8;
// Modülün verilebilecek en yüksek seviyesi (salt görüntüleme sayfasına "edit" verilmez).
const levelFor = (m, level) => (level === "edit" && !m.editable ? "view" : level);
const LEVELS = [
  { key: "", label: "Yok" },
  { key: "view", label: "Görüntüle" },
  { key: "edit", label: "Düzenle" },
];

// Sidebar'daki gruplama ile aynı sıra.
const MODULE_GROUPS = PANEL_MODULES.reduce((acc, m) => {
  const g = acc.find((x) => x.title === m.group);
  if (g) g.items.push(m);
  else acc.push({ title: m.group, items: [m] });
  return acc;
}, []);

// Edge Function hatasında sunucunun Türkçe mesajını (ve kodunu) çıkar.
async function callPanelUsers(body) {
  const { data, error } = await supabase.functions.invoke("panel-users", { body });
  if (error) {
    let j = null;
    try {
      j = await error.context?.json?.();
    } catch {
      /* gövde JSON değil */
    }
    const e = new Error(j?.message || error.message);
    e.code = j?.code;
    e.existingName = j?.name;
    e.status = error.context?.status;
    throw e;
  }
  if (data?.success === false) throw new Error(data.message || "İşlem başarısız");
  return data;
}

// Okunabilir, karışmayan karakterlerden rastgele şifre (0/O, 1/l yok).
function generatePassword(len = 12) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const buf = new Uint32Array(len);
  crypto.getRandomValues(buf);
  return Array.from(buf, (n) => chars[n % chars.length]).join("");
}

const fullName = (u) => [u.first_name, u.last_name].filter(Boolean).join(" ") || "—";

function formatDate(iso) {
  if (!iso) return "Hiç giriş yapmadı";
  return new Date(iso).toLocaleString("tr-TR", {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

// Personel yeni üye hedefleri (supabase/staff_goals.sql). Ölçüt: kasada
// kaydolup ilk siparişini o personelin QR'ıyla veren müşteri sayısı (Analiz >
// Personel'deki "yeni müşteri" ile aynı tanım). Boş alan = o dönem için hedef yok.
const GOAL_FIELDS = [
  { key: "day", col: "day_target", label: "Günlük" },
  { key: "week", col: "week_target", label: "Haftalık" },
  { key: "month", col: "month_target", label: "Aylık" },
];

// Ücret + prim (supabase/staff_goals.sql). Personel QR ekranındaki "Aylık Prim
// ve Ücret Durumu" kartı bunlardan çizilir; kazanç sunucuda hesaplanır.
// Boş = yok. Eşik boşsa 80 (tablo varsayılanı).
const PAY_FIELDS = [
  { key: "fee", col: "fee_per_member" },
  { key: "bonus", col: "bonus_amount" },
];
const DEFAULT_THRESHOLD = 80;

const cleanGoals = (g) => ({
  ...Object.fromEntries(GOAL_FIELDS.map((f) => [f.key, Number(g[f.key]) > 0 ? Number(g[f.key]) : null])),
  ...Object.fromEntries(PAY_FIELDS.map((f) => [f.key, g[f.key] !== "" && Number(g[f.key]) >= 0 ? Number(g[f.key]) : null])),
  threshold: Number(g.threshold) || DEFAULT_THRESHOLD,
});

const fmtTL = (n) => "₺" + Number(n).toLocaleString("tr-TR", { maximumFractionDigits: 2 });

function goalSummary(g) {
  const parts = GOAL_FIELDS.filter((f) => g?.[f.key]).map(
    (f) => `${g[f.key]}/${f.label.toLocaleLowerCase("tr-TR").replace("lık", "").replace("lük", "")}`
  );
  return parts.length ? "Hedef: " + parts.join(" · ") : null;
}

function paySummary(g) {
  const parts = [];
  if (g?.fee != null) parts.push(`${fmtTL(g.fee)}/üye`);
  if (g?.bonus != null) parts.push(`prim ${fmtTL(g.bonus)} (%${g.threshold})`);
  return parts.length ? parts.join(" · ") : null;
}

// Hedefi kaydet: hedef + ücret + prim hepsi boşsa satır silinir, değilse upsert.
async function saveGoals(staffId, goals) {
  const c = cleanGoals(goals);
  const row = {
    ...Object.fromEntries(GOAL_FIELDS.map((f) => [f.col, c[f.key] == null ? null : Math.round(c[f.key])])),
    ...Object.fromEntries(PAY_FIELDS.map((f) => [f.col, c[f.key]])),
    bonus_threshold_pct: Math.round(c.threshold),
  };
  const empty = [...GOAL_FIELDS, ...PAY_FIELDS].every((f) => row[f.col] == null);
  const { error } = empty
    ? await supabase.from("staff_goals").delete().eq("staff_id", staffId)
    : await supabase
        .from("staff_goals")
        .upsert({ staff_id: staffId, ...row, updated_at: new Date().toISOString() }, { onConflict: "staff_id" });
  if (error) throw new Error("Hedef kaydedilemedi: " + error.message);
}

function permSummary(u) {
  if (u.role === "admin") return "Tüm modüller";
  const vals = Object.values(u.perms || {});
  const edit = vals.filter((v) => v === "edit").length;
  if (!vals.length) return "Yetki yok";
  return `${vals.length} modül` + (edit ? ` · ${edit} düzenleme` : " · yalnız görüntüleme");
}

// Son çekilen liste — sekmeye geri dönünce tablo boş/iskelet beklemeden
// anında çizilir, arkada tazelenir (oturum boyunca, bellekte).
let listCache = null;

export default function PanelUsers() {
  const toast = useToast();
  const [users, setUsers] = useState(listCache?.users || []);
  const [me, setMe] = useState(listCache?.me || null);
  const [loading, setLoading] = useState(!listCache);
  // { mode: "create" } | { mode: "edit", user } | { mode: "password", user }
  const [modal, setModal] = useState(null);
  const [busyId, setBusyId] = useState(null);
  // Açık onay penceresi: { kind: "delete" | "revoke", user } | null
  const [confirm, setConfirm] = useState(null);
  // Yalnız EN SON liste isteğinin cevabı yazılır — yavaş dönen eski bir
  // istek (ör. açılıştaki) kayıttan sonraki taze listeyi ezmesin.
  const loadSeq = useRef(0);

  // ⚠️ toast'a bağlı useCallback DEĞİL: useToast() her render'da yeni nesne
  // döndürüyor; bağımlılık olsa hata tostu → yeni load → yeni istek döngüsü.
  async function load() {
    const seq = ++loadSeq.current;
    try {
      // Tek SQL sorgusu (panel_users_list) — Edge Function'a göre çok daha
      // hızlı: soğuk başlatma ve kullanıcı başına auth API çağrısı yok.
      const [{ data: r, error }, { data: goalRows }] = await Promise.all([
        supabase.rpc("panel_users_list"),
        supabase
          .from("staff_goals")
          .select("staff_id, day_target, week_target, month_target, fee_per_member, bonus_amount, bonus_threshold_pct"),
      ]);
      if (error) throw error;
      if (seq !== loadSeq.current) return;
      const goalsById = new Map(
        (goalRows || []).map((g) => [
          g.staff_id,
          {
            day: g.day_target,
            week: g.week_target,
            month: g.month_target,
            fee: g.fee_per_member == null ? null : Number(g.fee_per_member),
            bonus: g.bonus_amount == null ? null : Number(g.bonus_amount),
            threshold: g.bonus_threshold_pct ?? DEFAULT_THRESHOLD,
          },
        ])
      );
      listCache = {
        users: (r?.users || []).map((u) => ({ ...u, goals: goalsById.get(u.id) || null })),
        me: r?.me || null,
      };
      setUsers(listCache.users);
      setMe(listCache.me);
    } catch (e) {
      if (seq === loadSeq.current) toast.error("Panel kullanıcıları alınamadı: " + e.message);
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // Başka bir yöneticinin yaptığı değişiklik (silme, yeni kullanıcı) açık
    // listeye yansısın: sekmeye/pencereye dönünce tazele.
    const onVisible = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // İşlem yapılan kişi artık panel kullanıcısı değilse (başka bir oturumda
  // silinmiş / kaldırılmış) açık pencereyi kapat, durumu söyle, listeyi tazele.
  // true dönerse hata ele alındı demektir.
  function handleGone(e, u) {
    if (e?.status !== 404) return false;
    toast.error(
      `${u ? fullName(u) + " (" + u.email + ")" : "Bu kullanıcı"} artık panel kullanıcısı değil — silinmiş ya da kaldırılmış. Liste yenilendi.`
    );
    setModal(null);
    setConfirm(null);
    if (u) setUsers((list) => list.filter((x) => x.id !== u.id));
    load();
    return true;
  }

  // Kaydedilen kullanıcı listeye HEMEN yansır (yeni → eklenir, mevcut →
  // güncellenir); ardından sunucudan tam liste (son giriş vb.) tazelenir.
  function applySaved(saved) {
    setModal(null);
    listCache = null; // iyimser liste; tazeleme gelince yeniden yazılır
    setUsers((list) => {
      const prev = list.find((u) => u.id === saved.id);
      const merged = { last_sign_in_at: null, ...prev, ...saved };
      return prev
        ? list.map((u) => (u.id === saved.id ? merged : u))
        : [...list, merged].sort(
            (a, b) =>
              a.role.localeCompare(b.role) ||
              (a.first_name || "").localeCompare(b.first_name || "", "tr")
          );
    });
    load();
  }

  async function runConfirmed() {
    const { kind, user: u } = confirm;
    setBusyId(u.id);
    try {
      await callPanelUsers({ action: kind, user_id: u.id });
      // İkisinde de kişi panel listesinden çıkar.
      setUsers((list) => list.filter((x) => x.id !== u.id));
      toast.success(
        kind === "delete" ? `${fullName(u)} silindi` : `${fullName(u)} için panel erişimi kaldırıldı`
      );
      setConfirm(null);
      load();
    } catch (e) {
      if (handleGone(e, u)) return;
      toast.error(e.message);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="content-section">
      <div className="content-head">
        <h2>Panel Kullanıcıları</h2>
        <div className="content-actions">
          <button className="btn-primary" onClick={() => setModal({ mode: "create" })}>
            + Yeni Kullanıcı
          </button>
        </div>
      </div>
      <p className="hint">
        Kasa paneline giriş yapacak hesaplar. <b>Yönetici</b> her modülü ve bu
        ekranı yönetir. <b>Personel</b> yalnız izin verilen modülleri görür;
        her modülde <b>görüntüleme</b> ya da <b>düzenleme</b> yetkisi verilir.
        Yetkiler sunucuda uygulanır — menüde görünmeyen bir sayfanın verisine
        bağlantıyla da erişilemez.
      </p>

      <div className="table-wrap">
        <div className="table-scroll">
          <table className="dtable pu-table">
            <thead>
              <tr>
                <th>Kullanıcı</th>
                <th>Rol</th>
                <th>Yetkiler</th>
                <th>Son giriş</th>
                <th className="pu-actions-th" aria-label="İşlemler" />
              </tr>
            </thead>
            <tbody>
              {loading ? (
                Array.from({ length: 3 }).map((_, i) => (
                  <tr key={i} className="skeleton">
                    {Array.from({ length: 5 }).map((__, j) => (
                      <td key={j}>
                        <div className="skel-bar" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={5} className="dt-empty">
                    Henüz panel kullanıcısı yok.
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const self = u.id === me;
                  const busy = busyId === u.id;
                  return (
                    <tr key={u.id}>
                      {/* data-label: dar ekranda tablo kart düzenine döner,
                          etiketler oradan gelir (styles.css → .dtable mobil). */}
                      <td className="dt-primary pu-user-cell">
                        <div className="dt-name">
                          {fullName(u)}
                          {self && <span className="pill active">Sen</span>}
                        </div>
                        <div className="dt-sub pu-email" title={u.email}>{u.email}</div>
                      </td>
                      <td data-label="Rol">
                        <span className={"pill " + (u.role === "admin" ? "free" : "pu-staff")}>
                          {u.role === "admin" ? "Yönetici" : "Personel"}
                        </span>
                      </td>
                      <td className="pu-perm-cell" data-label="Yetkiler">
                        {permSummary(u)}
                        {u.role === "staff" && goalSummary(u.goals) && (
                          <div className="pu-goal-sum">🎯 {goalSummary(u.goals)}</div>
                        )}
                        {u.role === "staff" && paySummary(u.goals) && (
                          <div className="pu-goal-sum">🏆 {paySummary(u.goals)}</div>
                        )}                      </td>
                      <td className="dt-sub pu-date-cell" data-label="Son giriş">
                        {formatDate(u.last_sign_in_at)}
                      </td>
                      {/* İŞLEMLER TEK SATIR: kısa etiketler; ne yaptığını
                          söyleyen uzun açıklama title'da (üzerine gelince). */}
                      <td className="dt-actions-cell pu-actions-cell">
                        <div className="dt-actions pu-actions">
                          <button
                            className="mini-btn"
                            disabled={busy}
                            onClick={() => setModal({ mode: "edit", user: u })}
                            title="Ad, rol ve yetkileri düzenle"
                          >
                            <Pencil size={13} /> Düzenle
                          </button>
                          <button
                            className="mini-btn"
                            disabled={busy}
                            onClick={() => setModal({ mode: "password", user: u })}
                            title="Yeni şifre belirle"
                          >
                            <KeyRound size={13} /> Şifre
                          </button>
                          {!self && (
                            <>
                              <button
                                className="mini-btn"
                                disabled={busy}
                                onClick={() => setConfirm({ kind: "revoke", user: u })}
                                title={`${u.role === "admin" ? "Yöneticiyi" : "Personeli"} panelden çıkar — hesap silinmez`}
                              >
                                <UserMinus size={13} /> Kaldır
                              </button>
                              <button
                                className="mini-btn danger"
                                disabled={busy}
                                onClick={() => setConfirm({ kind: "delete", user: u })}
                                title="Hesabı tüm verisiyle kalıcı olarak sil"
                              >
                                <Trash2 size={13} /> Sil
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {(modal?.mode === "create" || modal?.mode === "edit") && (
        <UserFormModal
          user={modal.user}
          isSelf={modal.user?.id === me}
          onClose={() => setModal(null)}
          onSaved={applySaved}
          onGone={handleGone}
          onRemove={(u) => {
            setModal(null);
            setConfirm({ kind: "revoke", user: u });
          }}
        />
      )}
      {modal?.mode === "password" && (
        <PasswordModal user={modal.user} onClose={() => setModal(null)} onGone={handleGone} />
      )}
      {confirm && (
        <ConfirmDialog
          danger={confirm.kind === "delete"}
          icon={confirm.kind === "delete" ? Trash2 : UserMinus}
          title={
            confirm.kind === "delete"
              ? "Kullanıcı silinsin mi?"
              : confirm.user.role === "admin"
                ? "Yönetici kaldırılsın mı?"
                : "Personel kaldırılsın mı?"
          }
          confirmLabel={confirm.kind === "delete" ? "Evet, sil" : "Evet, kaldır"}
          busy={busyId === confirm.user.id}
          onCancel={() => setConfirm(null)}
          onConfirm={runConfirmed}
        >
          <p>
            <b>{fullName(confirm.user)}</b> <span className="pu-cd-mail">({confirm.user.email})</span>
          </p>
          {confirm.kind === "delete" ? (
            <p>
              Hesap uygulamadaki tüm verisiyle (damga, bedava kahve vb.) <b>kalıcı olarak</b> silinir.
              Bu işlem geri alınamaz. Yalnız panele girişini engellemek istiyorsan
              {" "}<b>Personeli kaldır</b>'ı kullan.
            </p>
          ) : (
            <p>
              Panele artık giremez. Hesap silinmez; uygulamayı müşteri olarak kullanmaya devam eder.
              İstersen daha sonra yeniden yetki verebilirsin.
            </p>
          )}
        </ConfirmDialog>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Yeni kullanıcı / düzenle
// ---------------------------------------------------------------------------
function UserFormModal({ user, isSelf, onClose, onSaved, onRemove, onGone }) {
  const toast = useToast();
  const editing = !!user;
  const [firstName, setFirstName] = useState(user?.first_name || "");
  const [lastName, setLastName] = useState(user?.last_name || "");
  const [email, setEmail] = useState(user?.email || "");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [role, setRole] = useState(user?.role || "staff");
  // Düzenlenecek şeyi olmayan modülde eski "edit" kaydı görüntülemeye iner.
  const [goals, setGoals] = useState(() => ({
    day: user?.goals?.day ?? "",
    week: user?.goals?.week ?? "",
    month: user?.goals?.month ?? "",
    fee: user?.goals?.fee ?? "",
    bonus: user?.goals?.bonus ?? "",
    threshold: user?.goals?.threshold ?? DEFAULT_THRESHOLD,
  }));
  const [perms, setPerms] = useState(() =>
    Object.fromEntries(
      Object.entries(user?.perms || {}).map(([k, v]) => {
        const m = PANEL_MODULES.find((x) => x.key === k);
        return [k, m ? levelFor(m, v) : v];
      })
    )
  );
  const [busy, setBusy] = useState(false);

  const permStats = useMemo(() => {
    const vals = Object.values(perms);
    return { total: vals.length, edit: vals.filter((v) => v === "edit").length };
  }, [perms]);

  // Esc kapatır (kaydederken değil).
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  function setLevel(module, level) {
    setPerms((p) => {
      const next = { ...p };
      if (level) next[module] = level;
      else delete next[module];
      return next;
    });
  }

  // "Tümü düzenle": düzenlenecek şeyi olmayan modüller görüntülemede kalır.
  function setAll(level) {
    setPerms(
      level ? Object.fromEntries(PANEL_MODULES.map((m) => [m.key, levelFor(m, level)])) : {}
    );
  }

  async function save(attachExisting = false) {
    if (!firstName.trim()) return toast.error("İsim gir");
    // Auth ile AYNI kural + Türkçe İ / görünmez karakter temizliği (lib/email).
    const cleanEmail = normalizeEmail(email);
    if (!editing) {
      const emailMsg = emailError(cleanEmail);
      if (emailMsg) return toast.error(emailMsg);
      if (!attachExisting && password.length < MIN_PASSWORD)
        return toast.error(`Şifre en az ${MIN_PASSWORD} karakter olmalı`);
    } else if (password && password.length < MIN_PASSWORD) {
      // Düzenlemede şifre isteğe bağlı: boş = değişmez.
      return toast.error(`Yeni şifre en az ${MIN_PASSWORD} karakter olmalı`);
    }
    if (role === "staff" && permStats.total === 0) return toast.error("En az bir modül yetkisi seç");
    if (GOAL_FIELDS.some((f) => goals[f.key] !== "" && !(Number(goals[f.key]) > 0)))
      return toast.error("Hedef 1 veya daha büyük bir sayı olmalı (hedef yoksa boş bırak)");
    if (PAY_FIELDS.some((f) => goals[f.key] !== "" && !(Number(goals[f.key]) >= 0)))
      return toast.error("Ücret ve prim 0 veya daha büyük bir tutar olmalı (yoksa boş bırak)");
    const th = Number(goals.threshold);
    if (!(th >= 1 && th <= 100)) return toast.error("Prim eşiği %1 ile %100 arasında olmalı");
    if (goals.bonus !== "" && !(Number(goals.month) > 0))
      return toast.error("Prim aylık hedefe göre hesaplanır — önce aylık hedef gir");

    setBusy(true);
    try {
      const common = { first_name: firstName, last_name: lastName, role, perms: role === "staff" ? perms : {} };
      if (editing) {
        await callPanelUsers({ action: "update", user_id: user.id, ...common });
        if (password) await callPanelUsers({ action: "set_password", user_id: user.id, password });
        if (role === "staff") await saveGoals(user.id, goals);
        toast.success(password ? "Kullanıcı ve şifresi güncellendi" : "Kullanıcı güncellendi");
        onSaved({ ...common, id: user.id, email: user.email, goals: cleanGoals(goals) });
      } else {
        const r = await callPanelUsers({
          action: "create",
          email: cleanEmail,
          password,
          attach_existing: attachExisting,
          ...common,
        });
        if (role === "staff") await saveGoals(r.user_id, goals);
        toast.success(
          r.attached
            ? "Mevcut hesaba panel yetkisi verildi — kişi kendi şifresiyle giriş yapar"
            : "Kullanıcı oluşturuldu"
        );
        onSaved({ ...common, id: r.user_id, email: cleanEmail, goals: cleanGoals(goals) });
      }
    } catch (e) {
      if (e.code === "exists" && !attachExisting) {
        const who = e.existingName ? ` (${e.existingName})` : "";
        const ok = window.confirm(
          `${cleanEmail} uygulamada zaten kayıtlı${who}.\n\nBu hesaba panel yetkisi verilsin mi? Şifresi DEĞİŞMEZ; kişi uygulamadaki mevcut şifresiyle panele girer.`
        );
        if (ok) await save(true);
        return;
      }
      if (editing && onGone(e, user)) return;
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  }

  const initials =
    ((firstName.trim()[0] || "") + (lastName.trim()[0] || "")).toLocaleUpperCase("tr-TR") || "?";

  return (
    <div className="modal-overlay" onClick={() => !busy && onClose()}>
      <div
        className="modal pu-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pu-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="pu-modal-head">
          <div className="pu-avatar" aria-hidden="true">{initials}</div>
          <div className="pu-modal-title">
            <h3 id="pu-modal-title">{editing ? "Kullanıcıyı Düzenle" : "Yeni Panel Kullanıcısı"}</h3>
            <p>
              {editing
                ? user.email
                : "Hesap hemen aktif olur, e-posta doğrulaması gerekmez."}
            </p>
          </div>
          <button className="pu-icon-btn" onClick={onClose} aria-label="Kapat" disabled={busy}>
            <X size={18} />
          </button>
        </header>

        <div className="pu-modal-body">
          {/* ---- Kişi ---- */}
          <section className="pu-sec">
            <h4 className="pu-sec-title">Kişi bilgileri</h4>
            <div className="pu-grid-2">
              <div className="field">
                <label htmlFor="pu-first">Ad</label>
                <input
                  id="pu-first"
                  value={firstName}
                  maxLength={60}
                  placeholder="Ayşe"
                  onChange={(e) => setFirstName(e.target.value)}
                  autoFocus
                />
              </div>
              <div className="field">
                <label htmlFor="pu-last">Soyad</label>
                <input
                  id="pu-last"
                  value={lastName}
                  maxLength={60}
                  placeholder="Yılmaz"
                  onChange={(e) => setLastName(e.target.value)}
                />
              </div>
            </div>
          </section>

          {/* ---- Giriş ---- */}
          <section className="pu-sec">
            <h4 className="pu-sec-title">Giriş bilgileri</h4>
            <div className="pu-grid-2">
              <div className="field">
                <label htmlFor="pu-email">E-posta</label>
                <input
                  id="pu-email"
                  type="email"
                  autoComplete="off"
                  placeholder="ornek@koordinatcoffee.com"
                  value={email}
                  disabled={editing}
                  title={editing ? "E-posta değiştirilemez" : ""}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <PasswordField
                id="pu-pass"
                label={editing ? "Yeni şifre" : "Şifre"}
                optional={editing}
                value={password}
                onChange={setPassword}
                show={showPw}
                onToggleShow={() => setShowPw((v) => !v)}
              />
            </div>
          </section>

          {/* ---- Yetki türü ---- */}
          <section className="pu-sec">
            <h4 className="pu-sec-title">Yetki türü</h4>
            <div className="pu-role-grid" role="radiogroup" aria-label="Yetki türü">
              <RoleCard
                on={role === "admin"}
                icon={ShieldCheck}
                title="Yönetici"
                text="Tüm modüller + panel kullanıcılarını yönetir"
                disabled={isSelf && user?.role === "admin"}
                onClick={() => setRole("admin")}
              />
              <RoleCard
                on={role === "staff"}
                icon={UserCog}
                title="Personel"
                text="Yalnız seçtiğin modüller"
                disabled={isSelf}
                hint={isSelf ? "Kendi yönetici yetkini kaldıramazsın" : ""}
                onClick={() => setRole("staff")}
              />
            </div>
          </section>

          {/* ---- Yeni üye hedefleri (yalnız personel) ---- */}
          {role === "staff" && (
            <section className="pu-sec">
              <h4 className="pu-sec-title">
                Yeni üye hedefleri
                <span className="pu-count">isteğe bağlı</span>
              </h4>
              <div className="pu-goals">
                {GOAL_FIELDS.map((f) => (
                  <div className="field" key={f.key}>
                    <label htmlFor={"pu-goal-" + f.key}>{f.label}</label>
                    <div className="pu-goal-input">
                      <input
                        id={"pu-goal-" + f.key}
                        type="number"
                        inputMode="numeric"
                        min={1}
                        placeholder="Hedef yok"
                        value={goals[f.key]}
                        onChange={(e) => setGoals((g) => ({ ...g, [f.key]: e.target.value }))}
                      />
                      <span>yeni üye</span>
                    </div>
                  </div>
                ))}
              </div>
              <p className="modal-note">
                Uygulamaya kasada kaydolup ilk siparişini bu personelin QR'ıyla veren müşteri sayısı
                (kayıttan en fazla 10 dk sonra ilk damga). Önceden kaydolmuş müşteri, ücretsiz kahve ve doğum
                günü sayılmaz. Personel ilerlemesini QR ekranının üstünde görür; boş bırakılan dönem için
                hedef çıkmaz.
              </p>
            </section>
          )}

          {/* ---- Ücret + prim (yalnız personel) ---- */}
          {role === "staff" && (
            <section className="pu-sec">
              <h4 className="pu-sec-title">
                Ücret ve prim
                <span className="pu-count">isteğe bağlı</span>
              </h4>
              <div className="pu-goals">
                <div className="field">
                  <label htmlFor="pu-fee">Üye başına ücret</label>
                  <div className="pu-goal-input">
                    <input
                      id="pu-fee"
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="any"
                      placeholder="Ücret yok"
                      value={goals.fee}
                      onChange={(e) => setGoals((g) => ({ ...g, fee: e.target.value }))}
                    />
                    <span>₺ / üye</span>
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="pu-bonus">Hedef prim tutarı (%100)</label>
                  <div className="pu-goal-input">
                    <input
                      id="pu-bonus"
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="any"
                      placeholder="Prim yok"
                      value={goals.bonus}
                      onChange={(e) => setGoals((g) => ({ ...g, bonus: e.target.value }))}
                    />
                    <span>₺</span>
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="pu-threshold">Prim eşiği</label>
                  <div className="pu-goal-input">
                    <span>%</span>
                    <input
                      id="pu-threshold"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={100}
                      value={goals.threshold}
                      onChange={(e) => setGoals((g) => ({ ...g, threshold: e.target.value }))}
                    />
                    <span>hedefin</span>
                  </div>
                </div>
              </div>
              <p className="modal-note">
                Personel kazandırdığı her yeni üye için ücret alır. Prim <b>oranlıdır</b>: aylık hedefin
                yüzde kaçına ulaştıysa primin o kadarını biriktirir (en fazla tamamı; ör. hedefin %90'ında
                primin %90'ı). Biriken prim, hedefin <b>%{Number(goals.threshold) || DEFAULT_THRESHOLD}</b> eşiğine
                ulaşınca kesinleşir; eşiğin altında yalnız ücret ödenir. Personel bunu QR ekranındaki
                {" "}<b>Aylık Prim ve Ücret Durumu</b> kartında görür.
              </p>
            </section>
          )}

          {/* ---- Modül yetkileri ---- */}
          {role === "admin" ? (
            <div className="info-box">
              <span className="info-box-ic">🛡️</span>
              <span>
                Yönetici <b>her modülde düzenleme</b> yetkisine sahiptir ve bu
                ekrandan panel kullanıcılarını yönetebilir.
              </span>
            </div>
          ) : (
            <section className="pu-sec">
              <div className="pu-perm-head">
                <h4 className="pu-sec-title">
                  Modül yetkileri
                  <span className="pu-count">
                    {permStats.total
                      ? `${permStats.total} modül · ${permStats.edit} düzenleme`
                      : "Seçim yok"}
                  </span>
                </h4>
                <div className="pu-quick" role="group" aria-label="Hızlı seçim">
                  <button type="button" onClick={() => setAll("view")}>Tümü görüntüle</button>
                  <button type="button" onClick={() => setAll("edit")}>Tümü düzenle</button>
                  <button type="button" onClick={() => setAll("")}>Temizle</button>
                </div>
              </div>

              <div className="pu-perms">
                {MODULE_GROUPS.map((g) => {
                  const on = g.items.filter((m) => perms[m.key]).length;
                  return (
                    <div key={g.title} className="pu-perm-group">
                      <div className="pu-perm-group-title">
                        <span>{g.title}</span>
                        <span className="pu-perm-group-count">
                          {on}/{g.items.length}
                        </span>
                      </div>
                      {g.items.map((m) => (
                        <PermRow
                          key={m.key}
                          module={m}
                          value={perms[m.key] || ""}
                          onChange={(lvl) => setLevel(m.key, lvl)}
                        />
                      ))}
                    </div>
                  );
                })}
              </div>

              <ul className="pu-legend">
                <li><span className="pu-dot lvl-view" /> <b>Görüntüle</b> — sayfayı açar, veriyi görür, değiştiremez</li>
                <li><span className="pu-dot lvl-edit" /> <b>Düzenle</b> — ekleme, güncelleme, silme ve gönderme dahil</li>
                <li><Lock size={12} /> <b>Erişim</b> — tek seviyeli sayfalar (ör. QR Ekranı) için tam kullanım</li>
              </ul>
            </section>
          )}
        </div>

        <footer className="pu-modal-foot">
          {editing && !isSelf ? (
            <button
              type="button"
              className="pu-remove-btn"
              disabled={busy}
              onClick={() => onRemove(user)}
            >
              <UserMinus size={15} />
              {user.role === "admin" ? "Yöneticiyi kaldır" : "Personeli kaldır"}
            </button>
          ) : (
            <span className="pu-foot-summary">
              {role === "admin"
                ? "Tam yetki"
                : permStats.total
                  ? `${permStats.total} modül seçildi`
                  : "Henüz modül seçilmedi"}
            </span>
          )}
          <div className="pu-foot-actions">
            <button className="btn-secondary" onClick={onClose} disabled={busy}>
              Vazgeç
            </button>
            <button className="btn-primary" disabled={busy} onClick={() => save(false)}>
              {busy ? "Kaydediliyor…" : editing ? "Kaydet" : "Kullanıcıyı Oluştur"}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}

function RoleCard({ on, icon: Icon, title, text, disabled, hint, onClick }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      className={"pu-role-card" + (on ? " on" : "")}
      disabled={disabled}
      title={hint || ""}
      onClick={onClick}
    >
      <span className="pu-role-ic">
        <Icon size={18} />
      </span>
      <span className="pu-role-txt">
        <b>{title}</b>
        <span>{text}</span>
      </span>
      <span className="pu-role-check" aria-hidden="true">
        {on && <Check size={14} strokeWidth={3} />}
      </span>
    </button>
  );
}

// Tek modül satırı. Düzenlenecek şeyi olmayan modülde "Düzenle" yerine
// kilitli bir boşluk durur — sütunlar tüm satırlarda hizalı kalır.
function PermRow({ module: m, value, onChange }) {
  return (
    <div className={"pu-perm-row" + (value ? " has-" + value : "")}>
      <div className="pu-perm-text">
        <span className="pu-perm-label">{m.label}</span>
        <span className="pu-perm-does">
          {m.editable ? "Düzenle: " + m.does : m.does}
        </span>
      </div>
      <div className="pu-seg" role="radiogroup" aria-label={m.label}>
        {LEVELS.map((l) => {
          if (l.key === "edit" && !m.editable) {
            return (
              <span key="edit" className="pu-seg-lock" title="Bu sayfada görüntüleme / düzenleme ayrımı yok — erişim yeterli">
                <Lock size={12} /> Tek seviye
              </span>
            );
          }
          const on = value === l.key;
          return (
            <button
              key={l.key || "none"}
              type="button"
              role="radio"
              aria-checked={on}
              className={"pu-seg-btn" + (on ? " on" : "") + (l.key ? " lvl-" + l.key : "")}
              onClick={() => onChange(l.key)}
            >
              {l.key === "view" && !m.editable ? "Erişim" : l.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// Onay penceresi (tarayıcının confirm/prompt'u yerine). Esc = vazgeç.
function ConfirmDialog({ title, icon: Icon, danger, confirmLabel, busy, onCancel, onConfirm, children }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !busy && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onCancel]);

  return (
    <div className="modal-overlay" onClick={() => !busy && onCancel()}>
      <div
        className="modal pu-cd"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="pu-cd-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className={"pu-cd-ic" + (danger ? " danger" : "")} aria-hidden="true">
          <Icon size={22} />
        </div>
        <h3 id="pu-cd-title">{title}</h3>
        <div className="pu-cd-body">{children}</div>
        <div className="pu-cd-actions">
          <button className="btn-secondary" onClick={onCancel} disabled={busy} autoFocus>
            Vazgeç
          </button>
          <button
            className={"btn-primary" + (danger ? " pu-btn-danger" : "")}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? "İşleniyor…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

function PasswordField({ id, value, onChange, show, onToggleShow, label = "Şifre", optional = false }) {
  const okLen = value.length >= MIN_PASSWORD;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="pu-pw">
        <input
          id={id}
          type={show ? "text" : "password"}
          autoComplete="new-password"
          value={value}
          placeholder={optional ? "Değiştirmek için yaz" : `En az ${MIN_PASSWORD} karakter`}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          className="pu-pw-btn"
          onClick={onToggleShow}
          aria-label={show ? "Şifreyi gizle" : "Şifreyi göster"}
          title={show ? "Gizle" : "Göster"}
        >
          {show ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
        <button
          type="button"
          className="pu-pw-btn"
          title="Rastgele güçlü şifre üret"
          aria-label="Rastgele şifre üret"
          onClick={() => {
            onChange(generatePassword());
            if (!show) onToggleShow();
          }}
        >
          <Sparkles size={16} />
        </button>
      </div>
      <span className={"pu-pw-hint" + (okLen ? " ok" : "")}>
        {okLen ? <Check size={12} strokeWidth={3} /> : null}
        {okLen
          ? "Şifre uygun"
          : optional && !value
            ? "Boş bırakırsan şifre değişmez"
            : `En az ${MIN_PASSWORD} karakter · ✨ ile güçlü şifre üret`}
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Şifre belirle
// ---------------------------------------------------------------------------
function PasswordModal({ user, onClose, onGone }) {
  const toast = useToast();
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (password.length < MIN_PASSWORD) return toast.error(`Şifre en az ${MIN_PASSWORD} karakter olmalı`);
    setBusy(true);
    try {
      await callPanelUsers({ action: "set_password", user_id: user.id, password });
      toast.success(`${fullName(user)} için yeni şifre kaydedildi`);
      onClose();
    } catch (e) {
      if (onGone(e, user)) return;
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Şifre Belirle</h3>
          <button className="modal-x" onClick={onClose} aria-label="Kapat">
            ✕
          </button>
        </div>
        <p className="modal-sub">
          <b>{fullName(user)}</b> ({user.email}) için yeni şifre. Eski şifre hemen geçersiz olur;
          uygulamaya da bu şifreyle girer.
        </p>
        <div className="modal-body">
          <PasswordField
            id="pu-newpass"
            label="Yeni şifre"
            value={password}
            onChange={setPassword}
            show={show}
            onToggleShow={() => setShow((v) => !v)}
          />
        </div>
        <div className="modal-actions">
          <button className="btn-secondary" onClick={onClose}>
            Vazgeç
          </button>
          <button className="btn-primary" disabled={busy} onClick={save}>
            {busy ? "…" : "Kaydet"}
          </button>
        </div>
      </div>
    </div>
  );
}

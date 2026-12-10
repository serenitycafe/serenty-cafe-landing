import { useMemo, useState } from "react";
import { Eye, EyeOff, KeyRound, Plus, ShieldCheck, Sparkles, Trash2, UserCog } from "lucide-react";
import { errText, invokeFn, rpc } from "../lib/api";
import { useAsync } from "../lib/hooks";
import { PANEL_MODULES } from "../lib/panelAccess";
import { fmtRel } from "../lib/format";
import { useToast } from "../components/Toast.jsx";
import { Empty, ErrorBox, Field, Loading, Modal, PageHead, Pill, useConfirm } from "../components/ui.jsx";

const CASHIER = { dashboard: "view", qr: "edit", activity: "view" };

// Şifre kuralı (panel-users edge function ile aynı): ≥10 karakter, büyük + küçük harf + rakam.
const PW_RULE = "En az 10 karakter; büyük harf, küçük harf ve rakam içermeli.";
const pwOk = (p) => p.length >= 10 && /[A-ZÇĞİÖŞÜ]/.test(p) && /[a-zçğıöşü]/.test(p) && /\d/.test(p);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const LEVELS = [
  { key: "", label: "Yok" },
  { key: "view", label: "Görüntüle" },
  { key: "edit", label: "Düzenle" },
];
const GROUPS = PANEL_MODULES.reduce((acc, m) => {
  const g = acc.find((x) => x.title === m.group);
  if (g) g.items.push(m);
  else acc.push({ title: m.group, items: [m] });
  return acc;
}, []);

// Karışmayan karakterlerle güçlü rastgele şifre (kurala uyması garanti).
function generatePassword(len = 14) {
  const up = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lo = "abcdefghijkmnpqrstuvwxyz";
  const dg = "23456789";
  const all = up + lo + dg;
  const buf = new Uint32Array(len);
  crypto.getRandomValues(buf);
  const chars = Array.from(buf, (n) => all[n % all.length]);
  chars[0] = up[buf[0] % up.length];
  chars[1] = lo[buf[1] % lo.length];
  chars[2] = dg[buf[2] % dg.length];
  return chars.sort(() => (crypto.getRandomValues(new Uint8Array(1))[0] > 127 ? 1 : -1)).join("");
}

function PasswordInput({ id, value, onChange }) {
  const [show, setShow] = useState(false);
  return (
    <div className="pw-wrap">
      <input id={id} type={show ? "text" : "password"} autoComplete="new-password" value={value} onChange={(e) => onChange(e.target.value)} />
      <button type="button" className="icon-btn" onClick={() => setShow((s) => !s)} aria-label={show ? "Şifreyi gizle" : "Şifreyi göster"}>
        {show ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
      <button
        type="button"
        className="mini-btn"
        onClick={() => {
          onChange(generatePassword());
          setShow(true);
        }}
      >
        <Sparkles size={13} aria-hidden="true" /> Üret
      </button>
    </div>
  );
}

function PermMatrix({ value, onChange }) {
  const setAll = (lvl) => onChange(Object.fromEntries(PANEL_MODULES.filter(() => lvl).map((m) => [m.key, lvl === "edit" && !m.editable ? "view" : lvl])));
  return (
    <div className="perm-matrix">
      <div className="perm-quick">
        <span className="field-label">Hızlı seçim:</span>
        <button type="button" className="mini-btn" onClick={() => setAll("")}>Hiçbiri</button>
        <button type="button" className="mini-btn" onClick={() => setAll("view")}>Tümü görüntüle</button>
        <button type="button" className="mini-btn" onClick={() => onChange({ ...CASHIER })}>Kasa personeli</button>
      </div>
      {GROUPS.map((g) => (
        <fieldset key={g.title} className="perm-group">
          <legend>{g.title}</legend>
          {g.items.map((m) => (
            <div key={m.key} className="perm-row">
              <div className="perm-info">
                <b>{m.label}</b>
                <small>{m.editable ? `Düzenle: ${m.does}` : m.does}</small>
              </div>
              <div className="seg" role="radiogroup" aria-label={m.label}>
                {LEVELS.filter((l) => l.key !== "edit" || m.editable).map((l) => (
                  <label key={l.key} className={"seg-opt" + ((value[m.key] || "") === l.key ? " on" : "")}>
                    <input
                      type="radio"
                      name={"perm-" + m.key}
                      checked={(value[m.key] || "") === l.key}
                      onChange={() => {
                        const n = { ...value };
                        if (l.key) n[m.key] = l.key;
                        else delete n[m.key];
                        onChange(n);
                      }}
                    />
                    {l.label}
                  </label>
                ))}
              </div>
            </div>
          ))}
        </fieldset>
      ))}
    </div>
  );
}

export default function PanelUsersPanel() {
  const toast = useToast();
  const confirm = useConfirm();
  const q = useAsync(() => rpc("panel_users_list"), []);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null);
  const [resetting, setResetting] = useState(null);
  const users = useMemo(() => q.data || [], [q.data]);

  async function remove(u) {
    const ok = await confirm({
      title: "Panel hesabı silinsin mi?",
      body: (
        <>
          <b>{u.name || u.email}</b> hesabı kalıcı olarak silinir ve panele giremez. Yalnız yetkisini kaldırmak istiyorsan rolünü “Müşteri” yap.
        </>
      ),
      requireText: "SİL",
      confirmLabel: "Kalıcı olarak sil",
      danger: true,
    });
    if (!ok) return;
    try {
      await invokeFn("panel-users", { action: "delete_user", user_id: u.id });
      toast.success("Hesap silindi.");
      q.reload({ silent: true });
    } catch (e) {
      toast.error(errText(e));
    }
  }

  return (
    <div className="wrap wide">
      <PageHead
        icon={UserCog}
        title="Panel kullanıcıları"
        sub="Yönetim paneline giriş yapan hesaplar. Yönetici her şeyi görür; personel yalnız izin verilen modülleri görür."
        actions={
          <button type="button" className="btn-primary" onClick={() => setCreating(true)}>
            <Plus size={15} aria-hidden="true" /> Yeni kullanıcı
          </button>
        }
      />
      <ErrorBox error={q.error} onRetry={q.reload} />
      {q.loading && !q.data ? (
        <Loading />
      ) : !users.length ? (
        <Empty icon="👤">Panel kullanıcısı yok.</Empty>
      ) : (
        <div className="table-wrap">
          <div className="table-scroll">
            <table className="dtable">
              <thead>
                <tr>
                  <th>Kullanıcı</th>
                  <th>Rol</th>
                  <th>Yetkiler</th>
                  <th>Son görülme</th>
                  <th aria-label="İşlemler" />
                </tr>
              </thead>
              <tbody>
                {users.map((u) => {
                  const perms = Object.entries(u.perms || {});
                  return (
                    <tr key={u.id} className={u.is_active ? "" : "inactive"}>
                      <td className="dt-primary">
                        <b>{u.name || "—"}</b>
                        <span className="dt-sub">{u.email}</span>
                      </td>
                      <td data-label="Rol">
                        {u.role === "admin" ? (
                          <Pill cls="accent">
                            <ShieldCheck size={12} aria-hidden="true" /> Yönetici
                          </Pill>
                        ) : (
                          <Pill cls="info">Personel</Pill>
                        )}
                        {!u.is_active && <Pill cls="danger">Pasif</Pill>}
                      </td>
                      <td className="dt-sub" data-label="Yetkiler">
                        {u.role === "admin"
                          ? "Tümü"
                          : perms.length
                            ? perms.map(([k, v]) => `${PANEL_MODULES.find((m) => m.key === k)?.label || k}${v === "edit" ? " ✎" : ""}`).join(", ")
                            : "Yetki yok"}
                      </td>
                      <td className="dt-sub" data-label="Son görülme">{u.last_seen_at ? fmtRel(u.last_seen_at) : "Hiç"}</td>
                      <td className="dt-actions-cell">
                        <div className="dt-actions">
                          <button type="button" className="mini-btn" onClick={() => setEditing(u)}>
                            Düzenle
                          </button>
                          <button type="button" className="mini-btn" onClick={() => setResetting(u)}>
                            <KeyRound size={13} aria-hidden="true" /> Şifre
                          </button>
                          <button type="button" className="mini-btn danger" onClick={() => remove(u)} aria-label={`${u.email} sil`}>
                            <Trash2 size={13} aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {creating && <CreateModal onClose={() => setCreating(false)} onDone={() => { setCreating(false); q.reload({ silent: true }); }} />}
      {editing && <EditModal user={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); q.reload({ silent: true }); }} />}
      {resetting && <ResetModal user={resetting} onClose={() => setResetting(null)} />}
    </div>
  );
}

function CreateModal({ onClose, onDone }) {
  const toast = useToast();
  const [f, setF] = useState({ first_name: "", last_name: "", email: "", password: generatePassword(), role: "staff" });
  const [perms, setPerms] = useState({ ...CASHIER });
  const [busy, setBusy] = useState(false);
  const set = (p) => setF((x) => ({ ...x, ...p }));

  async function submit() {
    if (!f.first_name.trim()) return toast.error("Ad zorunlu.");
    if (!EMAIL_RE.test(f.email.trim())) return toast.error("Geçerli bir e-posta gir.");
    if (!pwOk(f.password)) return toast.error(PW_RULE);
    setBusy(true);
    try {
      await invokeFn("panel-users", {
        action: "create",
        email: f.email.trim().toLowerCase(),
        password: f.password,
        first_name: f.first_name.trim(),
        last_name: f.last_name.trim() || null,
        role: f.role,
        perms: f.role === "staff" ? perms : {},
      });
      toast.success("Hesap oluşturuldu. Şifreyi kullanıcıya güvenli bir yoldan ilet.");
      onDone();
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Yeni panel kullanıcısı"
      onClose={onClose}
      busy={busy}
      size="lg"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
            Vazgeç
          </button>
          <button type="button" className="btn-primary" onClick={submit} disabled={busy}>
            {busy ? "Oluşturuluyor…" : "Oluştur"}
          </button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Ad" id="pu-fn" required>
          <input id="pu-fn" value={f.first_name} maxLength={40} onChange={(e) => set({ first_name: e.target.value })} />
        </Field>
        <Field label="Soyad" id="pu-ln">
          <input id="pu-ln" value={f.last_name} maxLength={40} onChange={(e) => set({ last_name: e.target.value })} />
        </Field>
        <Field label="E-posta" id="pu-email" required>
          <input id="pu-email" type="email" autoComplete="off" value={f.email} onChange={(e) => set({ email: e.target.value })} />
        </Field>
        <Field label="Şifre" id="pu-pw" required hint={PW_RULE}>
          <PasswordInput id="pu-pw" value={f.password} onChange={(v) => set({ password: v })} />
        </Field>
        <Field label="Rol" id="pu-role">
          <select id="pu-role" value={f.role} onChange={(e) => set({ role: e.target.value })}>
            <option value="staff">Personel</option>
            <option value="admin">Yönetici</option>
          </select>
        </Field>
      </div>
      {f.role === "staff" ? <PermMatrix value={perms} onChange={setPerms} /> : <p className="note-box">Yönetici tüm modüllere ve bu sayfaya erişir.</p>}
    </Modal>
  );
}

function EditModal({ user, onClose, onDone }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [role, setRole] = useState(user.role);
  const [perms, setPerms] = useState(user.perms || {});
  const [busy, setBusy] = useState(false);

  async function save() {
    if (role === "customer" && !(await confirm({ title: "Panel erişimi kaldırılsın mı?", body: <>{user.name || user.email} artık panele giremez; müşteri hesabı olarak kalır.</>, confirmLabel: "Kaldır", danger: true }))) return;
    if (role === "admin" && user.role !== "admin" && !(await confirm({ title: "Yönetici yapılsın mı?", body: "Yönetici tüm verileri görür, kullanıcı ekleyip silebilir.", confirmLabel: "Yönetici yap" }))) return;
    setBusy(true);
    try {
      if (role !== user.role) {
        await rpc("admin_set_user_role", { p_user: user.id, p_role: role }, { self: "Kendi yönetici rolünü kaldıramazsın." });
      }
      if (role === "staff") await rpc("admin_set_permissions", { p_user: user.id, p_perms: perms });
      toast.success("Kaydedildi.");
      onDone();
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={user.name || user.email}
      sub={user.email}
      onClose={onClose}
      busy={busy}
      size="lg"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
            Vazgeç
          </button>
          <button type="button" className="btn-primary" onClick={save} disabled={busy}>
            {busy ? "Kaydediliyor…" : "Kaydet"}
          </button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Rol" id="pe-role">
          <select id="pe-role" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="staff">Personel</option>
            <option value="admin">Yönetici</option>
            <option value="customer">Müşteri (panel erişimi yok)</option>
          </select>
        </Field>
      </div>
      {role === "staff" && <PermMatrix value={perms} onChange={setPerms} />}
      {role === "admin" && <p className="note-box">Yönetici tüm modüllere erişir.</p>}
    </Modal>
  );
}

function ResetModal({ user, onClose }) {
  const toast = useToast();
  const [pw, setPw] = useState(generatePassword());
  const [busy, setBusy] = useState(false);
  async function submit() {
    if (!pwOk(pw)) return toast.error(PW_RULE);
    setBusy(true);
    try {
      await invokeFn("panel-users", { action: "reset_password", user_id: user.id, password: pw });
      toast.success("Şifre değiştirildi. Yeni şifreyi kullanıcıya güvenli bir yoldan ilet.");
      onClose();
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title="Şifre sıfırla"
      sub={user.email}
      onClose={onClose}
      busy={busy}
      size="sm"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
            Vazgeç
          </button>
          <button type="button" className="btn-primary" onClick={submit} disabled={busy}>
            Şifreyi değiştir
          </button>
        </>
      }
    >
      <Field label="Yeni şifre" id="rp-pw" hint={PW_RULE}>
        <PasswordInput id="rp-pw" value={pw} onChange={setPw} />
      </Field>
    </Modal>
  );
}

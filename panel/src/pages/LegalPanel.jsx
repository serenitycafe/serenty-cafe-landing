import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { errText, saveRow } from "../lib/api";
import { slugify } from "../lib/format";
import { can, canEditSetting, usePanelAccess } from "../lib/panelAccess";
import MarkdownEditor from "../components/MarkdownEditorSerenity.jsx";
import { useToast } from "../components/Toast.jsx";
import "../styles/LegalPanel.css";

/**
 * Yasal metin değişkenleri — public.legal_fill() ile AYNI liste.
 * [yer tutucu, company.info alanı, etiket, en fazla karakter, boşken metinde ne yazar]
 */
const VARS = [
  ["company.legalName", "legalName", "Ticari unvan / ad soyad", 160, "[Ticari unvan girilecek]"],
  ["company.tradeName", "tradeName", "İşletme adı", 80, "[İşletme adı girilecek]"],
  ["company.address", "address", "Açık adres", 240, "[Açık adres girilecek]"],
  ["company.email", "email", "E-posta", 120, "[E-posta adresi girilecek]"],
  ["company.phone", "phone", "Telefon", 30, "[Telefon numarası girilecek]"],
  ["company.taxOffice", "taxOffice", "Vergi dairesi", 80, "[Vergi dairesi girilecek]"],
  ["company.taxNumber", "taxNumber", "Vergi / T.C. kimlik no", 11, "[Vergi numarası girilecek]"],
  ["siteUrl", "siteUrl", "Web sitesi", 120, "https://serenitycafetr.com"],
  ["app.name", "appName", "Uygulama adı", 60, "Serenity Cafe"],
];
// Boşken işletme bilgilerinden (business.info) alınan alanlar
const BUSINESS_FALLBACK = { tradeName: "name", address: "address", phone: "phone" };

function validateCompany(v) {
  if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) return "E-posta adresi geçerli değil.";
  if (v.taxNumber && !/^[0-9]{10,11}$/.test(v.taxNumber)) return "Vergi numarası 10, T.C. kimlik numarası 11 haneli olmalı.";
  if (v.siteUrl && !/^https:\/\/[^\s/]+/.test(v.siteUrl)) return "Web sitesi adresi https:// ile başlamalı.";
  return null;
}

function fmt(ts) {
  if (!ts) return null;
  try {
    return new Date(ts).toLocaleString("tr-TR", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return null;
  }
}

const SELECT = "slug, title, body_md, version, is_active, sort, published_at, updated_at";

export default function LegalPanel() {
  const access = usePanelAccess();
  const canEdit = can(access, "legal", true);
  const canEditCompany = canEditSetting(access, "company.info");
  const canEditTerms = canEditSetting(access, "legal.terms_version");

  const [list, setList] = useState([]); // [{ slug, title, sort }]
  const [active, setActive] = useState(null);
  const [docs, setDocs] = useState({}); // slug -> düzenlenen kayıt
  const [saved, setSaved] = useState({}); // slug -> sunucudaki kayıt
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState({}); // slug -> bool
  const [creating, setCreating] = useState(false);

  // Değişkenler (company.info) + onay sürümü (legal.terms_version)
  const [company, setCompany] = useState({});
  const [companySaved, setCompanySaved] = useState(null);
  const [business, setBusiness] = useState({});
  const [companyDirty, setCompanyDirty] = useState(false);
  const [companySaving, setCompanySaving] = useState(false);
  const [terms, setTerms] = useState("");
  const [termsSaved, setTermsSaved] = useState(null);
  const [termsSaving, setTermsSaving] = useState(false);

  const bodyRef = useRef(null);
  const toast = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    const docsQ = supabase.from("legal_documents").select(SELECT).order("sort").order("slug");
    const settingsQ = supabase
      .from("app_settings")
      .select("key, value")
      .in("key", ["company.info", "business.info", "legal.terms_version"]);
    const [d, s] = await Promise.all([docsQ, settingsQ]);
    if (!d.error && d.data) {
      const map = {};
      d.data.forEach((x) => (map[x.slug] = x));
      setList(d.data.map((x) => ({ slug: x.slug, title: x.title, sort: x.sort })));
      setDocs(map);
      setSaved(map);
      setDirty({});
      setActive((a) => (a && map[a] ? a : d.data[0]?.slug || null));
    } else if (d.error) {
      toast.error("Yüklenemedi: " + errText(d.error));
    }
    if (!s.error && s.data) {
      const get = (k) => s.data.find((r) => r.key === k);
      const c = get("company.info")?.value;
      setCompany(c && typeof c === "object" ? c : {});
      setCompanySaved(get("company.info") ? true : null);
      const b = get("business.info")?.value;
      setBusiness(b && typeof b === "object" ? b : {});
      const t = get("legal.terms_version");
      setTerms(t ? String(t.value ?? "") : "");
      setTermsSaved(t ? String(t.value ?? "") : null);
      setCompanyDirty(false);
    }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const cur = (active && docs[active]) || { title: "", body_md: "", version: "1.0", is_active: true };
  const orig = (active && saved[active]) || null;

  function patch(field, value) {
    if (!active) return;
    setDocs((prev) => ({ ...prev, [active]: { ...(prev[active] || {}), [field]: value } }));
    setDirty((d) => ({ ...d, [active]: true }));
  }

  // Yer tutucuyu imlecin olduğu yere ekler (seçili metnin yerine geçer).
  function insertVar(ph) {
    if (!canEdit || !active) return;
    const token = `{{${ph}}}`;
    const el = bodyRef.current;
    const text = cur.body_md || "";
    const start = el ? el.selectionStart : text.length;
    const end = el ? el.selectionEnd : text.length;
    patch("body_md", text.slice(0, start) + token + text.slice(end));
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  }

  // Önizlemede yer tutucular kaydedilmiş/düzenlenen değerlerle doldurulur (legal_fill ile aynı kural).
  const fillPreview = useCallback(
    (md) =>
      md.replace(/\{\{\s*([A-Za-z.]+)\s*\}\}/g, (m, key) => {
        const v = VARS.find((x) => x[0] === key);
        if (!v) return m;
        const own = String(company?.[v[1]] || "").trim();
        const fb = BUSINESS_FALLBACK[v[1]] ? String(business?.[BUSINESS_FALLBACK[v[1]]] || "").trim() : "";
        return own || fb || v[4];
      }),
    [company, business]
  );

  async function save() {
    if (!active || !orig) return;
    const title = (cur.title || "").trim();
    const version = String(cur.version || "").trim();
    if (!title) {
      toast.error("Başlık zorunlu.");
      return;
    }
    if (!version) {
      toast.error("Sürüm boş olamaz.");
      return;
    }
    const textChanged = title !== orig.title || (cur.body_md || "") !== (orig.body_md || "");
    if (textChanged) {
      const q =
        version === orig.version
          ? `Metin değişti ama sürüm hâlâ ${version}. Önemli bir değişiklikse önce sürümü artır. Yine de yayımlansın mı?`
          : `Sürüm ${orig.version} → ${version} olacak ve yayın tarihi bugüne güncellenecek. Uygulamada ve sitede hemen görünür. Yayımlansın mı?`;
      if (!window.confirm(q)) return;
    }
    setSaving(true);
    try {
      const row = await saveRow(
        "legal_documents",
        { title, body_md: cur.body_md || "", version, is_active: cur.is_active !== false },
        { key: "slug", original: active }
      );
      setDocs((prev) => ({ ...prev, [active]: row }));
      setSaved((prev) => ({ ...prev, [active]: row }));
      setList((prev) => prev.map((x) => (x.slug === active ? { ...x, title: row.title } : x)));
      setDirty((d) => ({ ...d, [active]: false }));
      toast.success(textChanged ? `${row.title} yayımlandı — sürüm ${row.version}` : `${row.title} kaydedildi`);
    } catch (e) {
      toast.error("Kaydedilemedi: " + errText(e));
    } finally {
      setSaving(false);
    }
  }

  async function saveSetting(key, value, exists) {
    if (exists) return saveRow("app_settings", { value }, { key: "key", original: key });
    return saveRow("app_settings", { key, value, is_public: true });
  }

  async function saveCompany() {
    const err = validateCompany(company);
    if (err) {
      toast.error(err);
      return;
    }
    setCompanySaving(true);
    try {
      await saveSetting("company.info", company, companySaved !== null);
      setCompanySaved(true);
      setCompanyDirty(false);
      toast.success("Değişkenler kaydedildi");
    } catch (e) {
      toast.error("Kaydedilemedi: " + errText(e));
    } finally {
      setCompanySaving(false);
    }
  }

  async function saveTerms() {
    const v = terms.trim();
    if (!v) {
      toast.error("Sürüm boş olamaz.");
      return;
    }
    if (
      !window.confirm(
        `Sözleşme sürümü ${termsSaved || "—"} → ${v} olacak. Uygulama tüm kullanıcılardan koşulları yeniden onaylamasını isteyecek. Devam edilsin mi?`
      )
    )
      return;
    setTermsSaving(true);
    try {
      await saveSetting("legal.terms_version", v, termsSaved !== null);
      setTermsSaved(v);
      setTerms(v);
      toast.success("Onay sürümü güncellendi");
    } catch (e) {
      toast.error("Kaydedilemedi: " + errText(e));
    } finally {
      setTermsSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="wrap">
        <div className="page-head">
          <h1>Yasal Dokümanlar</h1>
        </div>
        <div className="skeleton-block" />
      </div>
    );
  }

  const published = fmt(orig?.published_at);
  const updated = fmt(orig?.updated_at);

  return (
    <div className="wrap">
      <div className="page-head">
        <div>
          <h1>Yasal Dokümanlar</h1>
          <p className="page-sub">
            Uygulamadaki ve web sitesindeki yasal metinleri düzenle. Kaydettiğin an uygulamada ve sitede
            güncellenir. Şirket bilgilerini metne elle yazma: değişkenleri kullan.
          </p>
        </div>
        {canEdit && (
          <div className="content-actions">
            <button className="btn-secondary" onClick={() => setCreating(true)}>
              + Yeni Metin
            </button>
          </div>
        )}
      </div>

      {list.length === 0 ? (
        <div className="content-section">
          <div className="empty">Henüz yasal metin yok.{canEdit ? ' "+ Yeni Metin" ile ekle.' : ""}</div>
        </div>
      ) : (
        <>
          {/* Doküman seçimi */}
          <div className="rv-tabs">
            {list.map((d) => (
              <button
                key={d.slug}
                className={"rv-tab" + (active === d.slug ? " active" : "")}
                onClick={() => setActive(d.slug)}
              >
                {docs[d.slug]?.title || d.title}
                {saved[d.slug]?.is_active === false && <span className="lg-off">· pasif</span>}
                {dirty[d.slug] && <span className="dirty-dot" title="Kaydedilmemiş değişiklik" />}
              </button>
            ))}
          </div>

          <div className="content-section legal-editor">
            <div className="legal-meta-row">
              <div className="field">
                <label>Başlık</label>
                <input
                  value={cur.title || ""}
                  maxLength={120}
                  placeholder="ör. Gizlilik Politikası"
                  disabled={!canEdit}
                  onChange={(e) => patch("title", e.target.value)}
                />
              </div>
              <div className="field" style={{ maxWidth: 140 }}>
                <label>Sürüm</label>
                <input
                  value={cur.version || ""}
                  maxLength={20}
                  placeholder="ör. 2.0"
                  disabled={!canEdit}
                  onChange={(e) => patch("version", e.target.value)}
                />
              </div>
            </div>

            <div className="field">
              <label>İçerik</label>
              <MarkdownEditor
                value={cur.body_md || ""}
                onChange={(text) => patch("body_md", text)}
                placeholder="Doküman metnini buraya yazın…"
                header={{ title: cur.title, version: cur.version }}
                readOnly={!canEdit}
                textareaRef={bodyRef}
                preview={fillPreview}
                toolbar={
                  canEdit && (
                    <div className="lg-var-bar" role="group" aria-label="Değişken ekle">
                      <span className="lg-var-bar-label">{"{ }"} Değişken ekle</span>
                      {VARS.map(([ph, , label]) => (
                        <button
                          key={ph}
                          type="button"
                          className="lg-var-chip"
                          onClick={() => insertVar(ph)}
                          title={`{{${ph}}} — imlecin olduğu yere ekler`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  )
                }
              />
            </div>

            <div className="legal-actions">
              {canEdit && (
                <button className="btn-primary" disabled={saving || !dirty[active]} onClick={save}>
                  {saving ? "Kaydediliyor…" : dirty[active] ? "Kaydet" : "Kaydedildi ✓"}
                </button>
              )}
              {(published || updated) && (
                <span className="legal-hint">
                  {published && `Yayın: ${published}`}
                  {published && updated && " · "}
                  {updated && `Son güncelleme: ${updated}`}
                </span>
              )}
              <label className="lg-visible">
                <span>Uygulamada ve sitede göster</span>
                <span className="switch">
                  <input
                    type="checkbox"
                    checked={cur.is_active !== false}
                    disabled={!canEdit}
                    onChange={(e) => patch("is_active", e.target.checked)}
                  />
                  <span className="slider" />
                </span>
              </label>
            </div>
          </div>
        </>
      )}

      {/* Değişkenler + Onay sürümü yan yana (editörün hemen altında, sayfa kısa kalsın) */}
      <div className="lg-bottom">
      {/* Değişkenler — company.info */}
      <div className="content-section">
        <div className="content-head">
          <h2>
            Değişkenler
            {companyDirty && <span className="dirty-dot" title="Kaydedilmemiş değişiklik" />}
          </h2>
        </div>
        <p className="hint">
          Metindeki {"{{…}}"} yer tutucuları bu değerlerle doldurulur (web sitesinin alt bilgisi ve İletişim
          sayfası da aynı bilgileri kullanır). Boş bırakılan değer metinde “[… girilecek]” olarak görünür.
        </p>
        <div className="lg-var-grid">
          {VARS.map(([ph, k, label, max, empty]) => (
            <div key={k} className={"field" + (k === "address" || k === "legalName" || k === "tradeName" ? " span-2" : "")}>
              <label htmlFor={`lv-${k}`}>
                {label}
                <code>{`{{${ph}}}`}</code>
              </label>
              <input
                id={`lv-${k}`}
                value={company?.[k] || ""}
                maxLength={max}
                placeholder={empty}
                disabled={!canEditCompany}
                inputMode={k === "taxNumber" ? "numeric" : k === "email" ? "email" : undefined}
                onChange={(e) => {
                  const val = k === "taxNumber" ? e.target.value.replace(/\D/g, "") : e.target.value;
                  setCompany((c) => ({ ...(c || {}), [k]: val }));
                  setCompanyDirty(true);
                }}
              />
            </div>
          ))}
        </div>
        {canEditCompany && (
          <div className="lg-sec-actions">
            <button className="btn-primary" disabled={companySaving || !companyDirty} onClick={saveCompany}>
              {companySaving ? "Kaydediliyor…" : companyDirty ? "Kaydet" : "Kaydedildi ✓"}
            </button>
            <span className="legal-hint">Kaydedince yaklaşık 1 dakikada yansır.</span>
          </div>
        )}
      </div>

      {/* Onay sürümü — legal.terms_version */}
      <div className="content-section">
        <div className="content-head">
          <h2>Onay sürümü</h2>
        </div>
        <p className="hint">
          Kullanıcının onayladığı koşulların sürümü. Bu değer değişince uygulama herkesten koşulları yeniden
          onaylamasını ister. Koşullarda esaslı bir değişiklik yaptıysan artır.
        </p>
        <div className="lg-sec-actions">
          <div className="field" style={{ maxWidth: 160 }}>
            <label htmlFor="lg-terms">Geçerli sözleşme sürümü</label>
            <input
              id="lg-terms"
              value={terms}
              maxLength={20}
              placeholder="ör. 1.0 → 1.1"
              disabled={!canEditTerms}
              onChange={(e) => setTerms(e.target.value)}
            />
          </div>
          {canEditTerms && (
            <button
              className="btn-primary"
              style={{ alignSelf: "flex-end" }}
              disabled={termsSaving || terms.trim() === (termsSaved ?? "")}
              onClick={saveTerms}
            >
              {termsSaving ? "Kaydediliyor…" : "Güncelle"}
            </button>
          )}
        </div>
      </div>

      </div>

      {creating && (
        <NewDocModal
          existing={list.map((d) => d.slug)}
          nextSort={list.reduce((m, d) => Math.max(m, Number(d.sort) || 0), 0) + 10}
          onClose={() => setCreating(false)}
          onCreated={(row) => {
            setList((prev) => [...prev, { slug: row.slug, title: row.title, sort: row.sort }]);
            setDocs((prev) => ({ ...prev, [row.slug]: row }));
            setSaved((prev) => ({ ...prev, [row.slug]: row }));
            setActive(row.slug);
            setCreating(false);
            toast.success("Metin oluşturuldu (pasif). İçeriği yazıp “Uygulamada ve sitede göster”i aç.");
          }}
        />
      )}
    </div>
  );
}

function NewDocModal({ existing, nextSort, onClose, onCreated }) {
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    const t = title.trim();
    const s = (slug.trim() || slugify(t, 40)).slice(0, 40);
    if (!t) {
      toast.error("Başlık zorunlu.");
      return;
    }
    if (!/^[a-z0-9-]{2,40}$/.test(s)) {
      toast.error("Kısa ad 2–40 karakter; küçük harf, rakam ve tire.");
      return;
    }
    if (existing.includes(s)) {
      toast.error("Bu kısa adla bir metin zaten var.");
      return;
    }
    setBusy(true);
    try {
      const row = await saveRow("legal_documents", {
        slug: s,
        title: t,
        body_md: `# ${t}\n\n`,
        version: "1.0",
        sort: nextSort,
        is_active: false,
      });
      onCreated(row);
    } catch (e) {
      toast.error("Oluşturulamadı: " + errText(e));
      setBusy(false);
    }
  }

  return (
    <div className="modal-overlay" onClick={() => !busy && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Yeni yasal metin</h3>
          <button className="modal-x" onClick={onClose} disabled={busy} aria-label="Kapat">
            ✕
          </button>
        </div>
        <p className="modal-sub">
          Yeni metin pasif olarak oluşturulur; içeriği yazıp “Uygulamada ve sitede göster”i açınca görünür.
        </p>
        <div className="field" style={{ marginBottom: 14 }}>
          <label htmlFor="nd-title">Başlık</label>
          <input
            id="nd-title"
            value={title}
            maxLength={120}
            placeholder="ör. Çerez Politikası"
            autoFocus
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="nd-slug">Kısa ad (uygulama bağlantısı)</label>
          <input
            id="nd-slug"
            value={slug}
            maxLength={40}
            placeholder={slugify(title, 40) || "cerez-politikasi"}
            onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
          />
          <span className="field-hint">Boş bırakılırsa başlıktan üretilir. Uygulama metni bu adla açar.</span>
        </div>
        <div className="modal-actions">
          <button className="btn-secondary" onClick={onClose} disabled={busy}>
            Vazgeç
          </button>
          <button className="btn-primary" onClick={submit} disabled={busy}>
            {busy ? "Oluşturuluyor…" : "Oluştur"}
          </button>
        </div>
      </div>
    </div>
  );
}

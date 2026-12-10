import { useEffect, useRef, useState } from "react";
import { Braces, Info, Plus, Save } from "lucide-react";
import { errText } from "../lib/api";
import { useCrud } from "../lib/hooks";
import { useCan } from "../lib/panelAccess";
import { fmtDateTime, ID_RE, resolveId } from "../lib/format";
import MarkdownEditor from "../components/MarkdownEditor.jsx";
import SettingsForm from "../components/SettingsForm.jsx";
import { validateCompanyInfo } from "../components/SiteInfo.jsx";
import { useToast } from "../components/Toast.jsx";
import { Empty, ErrorBox, Field, Loading, Modal, PageHead, Pill, Switch, useConfirm } from "../components/ui.jsx";

/**
 * Yasal metin değişkenleri — public.legal_fill() ile AYNI liste.
 * [yer tutucu, company.info alanı, etiket, en fazla karakter, boşken ne kullanılır]
 */
const VARS = [
  ["company.legalName", "legalName", "Ticari unvan / ad soyad", 160, "Boşsa metinde “[Ticari unvan girilecek]” yazar"],
  ["company.tradeName", "tradeName", "İşletme adı", 80, "Boşsa işletme bilgilerindeki ad"],
  ["company.address", "address", "Açık adres", 240, "Boşsa işletme bilgilerindeki adres"],
  ["company.email", "email", "E-posta", 120, "KVKK ve hesap silme talepleri"],
  ["company.phone", "phone", "Telefon", 30, "Boşsa işletme bilgilerindeki telefon"],
  ["company.taxOffice", "taxOffice", "Vergi dairesi", 80, "Antakya"],
  ["company.taxNumber", "taxNumber", "Vergi / T.C. kimlik no", 11, "10 veya 11 hane"],
  ["siteUrl", "siteUrl", "Web sitesi", 120, "https://serenitycafetr.com"],
  ["app.name", "appName", "Uygulama adı", 60, "Serenity Cafe"],
];

/** Değişkenlerin değerleri (company.info) — her satırda değer girişi + metne ekle. */
function VariableRows({ value, onChange, disabled, onInsert, canInsert }) {
  const v = value && typeof value === "object" ? value : {};
  return (
    <div className="var-list">
      {VARS.map(([ph, k, label, max, hint]) => (
        <div key={ph} className="var-row">
          <label className="var-meta" htmlFor={`lv-${k}`}>
            <b>{label}</b>
            <code>{`{{${ph}}}`}</code>
          </label>
          <input
            id={`lv-${k}`}
            value={v[k] || ""}
            maxLength={max}
            placeholder={hint}
            disabled={disabled}
            inputMode={k === "taxNumber" ? "numeric" : k === "email" ? "email" : undefined}
            onChange={(e) => onChange({ ...v, [k]: k === "taxNumber" ? e.target.value.replace(/\D/g, "") : e.target.value })}
          />
          <button type="button" className="mini-btn" onClick={() => onInsert(ph)} disabled={!canInsert} title="İmlecin olduğu yere ekler">
            <Plus size={13} aria-hidden="true" /> Metne ekle
          </button>
        </div>
      ))}
    </div>
  );
}

export default function LegalPanel() {
  const canEdit = useCan("legal", true);
  const toast = useToast();
  const confirm = useConfirm();
  const crud = useCrud("legal_documents", { key: "slug", order: [["sort", true], ["slug", true]] });
  const [active, setActive] = useState(null);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const bodyRef = useRef(null);

  // Yer tutucuyu editörde imlecin olduğu yere ekler (seçili metnin yerine geçer).
  function insertVar(ph) {
    if (!draft || !canEdit) return;
    const token = `{{${ph}}}`;
    const el = bodyRef.current;
    const text = draft.body_md || "";
    const start = el ? el.selectionStart : text.length;
    const end = el ? el.selectionEnd : text.length;
    setDraft({ ...draft, body_md: text.slice(0, start) + token + text.slice(end) });
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  }

  const doc = crud.rows.find((d) => d.slug === active) || null;
  useEffect(() => {
    if (!active && crud.rows.length) setActive(crud.rows[0].slug);
  }, [active, crud.rows]);
  useEffect(() => {
    if (doc) setDraft({ title: doc.title, body_md: doc.body_md, version: doc.version, is_active: doc.is_active });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc?.slug, doc?.version, doc?.updated_at, doc?.is_active]);

  const dirty = doc && draft && (draft.title !== doc.title || draft.body_md !== doc.body_md || draft.version !== doc.version || draft.is_active !== doc.is_active);
  const textChanged = doc && draft && (draft.title !== doc.title || draft.body_md !== doc.body_md);

  async function pick(slug) {
    if (dirty && !(await confirm({ title: "Kaydedilmemiş değişiklikler", body: "Değişiklikler kaybolacak. Devam edilsin mi?", confirmLabel: "Devam", danger: true }))) return;
    setActive(slug);
  }

  async function save() {
    if (!draft.title.trim()) return toast.error("Başlık zorunlu.");
    const version = String(draft.version || "").trim();
    if (!version) return toast.error("Sürüm boş olamaz.");
    if (
      textChanged &&
      !(await confirm({
        title: "Metin yayımlansın mı?",
        body:
          version === doc.version
            ? `Metin değişti ama sürüm hâlâ v${version}. Önemli bir değişiklikse önce sürümü artır. Yine de yayımlansın mı?`
            : `Sürüm v${doc.version} → v${version} olacak ve yayın tarihi bugüne güncellenecek. Uygulamada hemen görünür.`,
        confirmLabel: "Yayımla",
      }))
    )
      return;
    setBusy(true);
    try {
      const row = await crud.save(
        { title: draft.title.trim(), body_md: draft.body_md, version, is_active: draft.is_active, ...(textChanged ? { published_at: new Date().toISOString() } : {}) },
        doc.slug,
      );
      toast.success(textChanged ? `Yayımlandı — sürüm v${row.version}.` : "Kaydedildi.");
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="wrap wide">
      <PageHead
        title="Yasal"
        sub="Kullanım koşulları, gizlilik politikası, KVKK aydınlatma metni ve diğerleri — uygulamada Markdown olarak gösterilir."
        actions={
          canEdit && (
            <button type="button" className="btn-secondary" onClick={() => setCreating(true)}>
              <Plus size={15} aria-hidden="true" /> Yeni metin
            </button>
          )
        }
      />
      <div className="note-box" role="note">
        <Info size={16} aria-hidden="true" />
        <span>
          Burada yayımlanan metin yaklaşık 1 dakika içinde hem uygulamada hem web sitesinde görünür. Şirket bilgilerini metne elle yazma:
          editörün üstündeki <b>değişkenleri</b> kullan, değerlerini aşağıdaki <b>Değişkenler</b> bölümünden gir. Koşullarda esaslı bir değişiklik
          yaptıysan <b>Onay sürümü</b>nü artır: uygulama, kullanıcılardan yeniden onay ister.
        </span>
      </div>
      <ErrorBox error={crud.error} onRetry={crud.reload} />
      {crud.loading && !crud.rows.length ? (
        <Loading />
      ) : !crud.rows.length ? (
        <Empty icon="📄">Henüz yasal metin yok.</Empty>
      ) : (
        <div className="legal-layout">
          <nav className="legal-nav" aria-label="Metinler">
            {crud.rows.map((d) => (
              <button key={d.slug} type="button" className={"legal-tab" + (d.slug === active ? " active" : "")} onClick={() => pick(d.slug)} aria-current={d.slug === active ? "page" : undefined}>
                <b>{d.title}</b>
                <small>
                  {d.slug} · v{d.version}
                  {!d.is_active && " · pasif"}
                </small>
              </button>
            ))}
          </nav>
          {doc && draft && (
            <div className="legal-editor">
              <div className="legal-head">
                <Field label="Başlık" id="lg-title" className="grow">
                  <input id="lg-title" value={draft.title} maxLength={120} disabled={!canEdit} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
                </Field>
                <Field label="Sürüm" id="lg-ver" className="legal-ver">
                  <input id="lg-ver" value={draft.version || ""} maxLength={20} disabled={!canEdit} onChange={(e) => setDraft({ ...draft, version: e.target.value })} />
                </Field>
                <div className="legal-meta">
                  <Pill cls="info">v{doc.version}</Pill>
                  <small>{doc.published_at ? `Yayın: ${fmtDateTime(doc.published_at)}` : "Yayımlanmadı"}</small>
                </div>
              </div>
              <MarkdownEditor
                value={draft.body_md}
                onChange={(v) => setDraft({ ...draft, body_md: v })}
                readOnly={!canEdit}
                placeholder="# Başlık\n\nMetin…"
                textareaRef={bodyRef}
                toolbar={
                  canEdit && (
                    <div className="var-bar" role="group" aria-label="Değişken ekle">
                      <span className="var-bar-label">
                        <Braces size={14} aria-hidden="true" /> Değişken ekle
                      </span>
                      {VARS.map(([ph, , label]) => (
                        <button key={ph} type="button" className="var-chip" onClick={() => insertVar(ph)} title={`{{${ph}}}`}>
                          {label}
                        </button>
                      ))}
                    </div>
                  )
                }
              />
              <div className="legal-foot">
                <Switch label="Uygulamada ve sitede göster" checked={draft.is_active} disabled={!canEdit} onChange={(v) => setDraft({ ...draft, is_active: v })} />
                {canEdit && (
                  <button type="button" className="btn-primary" onClick={save} disabled={busy || !dirty}>
                    <Save size={15} aria-hidden="true" /> {busy ? "Kaydediliyor…" : textChanged ? "Yeni sürümü yayımla" : "Kaydet"}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
      <div className="legal-settings">
        <SettingsForm
          title="Değişkenler"
          sub="Metindeki {{…}} yer tutucuları bu değerlerle doldurulur (web sitesinin alt bilgisi ve İletişim sayfası da aynı bilgileri kullanır). Boş bırakılan değer metinde “[… girilecek]” olarak görünür. Kaydedince ~1 dakikada yansır."
          fields={[
            {
              key: "company.info",
              label: "Şirket bilgileri",
              wide: true,
              validate: validateCompanyInfo,
              render: (v, set, { disabled }) => <VariableRows value={v} onChange={set} disabled={disabled} onInsert={insertVar} canInsert={canEdit && !!draft} />,
            },
          ]}
        />
        <SettingsForm
          title="Onay sürümü"
          sub="Kullanıcının onayladığı koşulların sürümü. Bu değer değişince uygulama herkesten koşulları yeniden onaylamasını ister."
          fields={[{ key: "legal.terms_version", label: "Geçerli sözleşme sürümü", type: "text", maxLength: 20, hint: "Ör. 1.0 → 1.1", validate: (v) => (v && String(v).trim() ? null : "Sürüm boş olamaz.") }]}
        />
      </div>
      {creating && (
        <NewDoc
          onClose={() => setCreating(false)}
          onCreate={async (v) => {
            const row = await crud.save(v, null);
            setActive(row.slug);
            setCreating(false);
            toast.success("Metin oluşturuldu.");
          }}
        />
      )}
    </div>
  );
}

function NewDoc({ onClose, onCreate }) {
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit() {
    const s = resolveId(slug, title, 40);
    if (!title.trim()) return toast.error("Başlık zorunlu.");
    if (!ID_RE(40).test(s)) return toast.error("Kısa ad 2–40 karakter; küçük harf, rakam ve tire.");
    setBusy(true);
    try {
      await onCreate({ slug: s, title: title.trim(), body_md: `# ${title.trim()}\n\n`, version: "1.0", published_at: new Date().toISOString(), is_active: false });
    } catch (e) {
      toast.error(errText(e));
      setBusy(false);
    }
  }
  return (
    <Modal
      title="Yeni yasal metin"
      onClose={onClose}
      busy={busy}
      size="sm"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
            Vazgeç
          </button>
          <button type="button" className="btn-primary" onClick={submit} disabled={busy}>
            Oluştur
          </button>
        </>
      }
    >
      <div className="form-stack">
        <Field label="Başlık" id="nd-title" required>
          <input id="nd-title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="Çerez Politikası" />
        </Field>
        <Field label="Kısa ad (uygulama bağlantısı)" id="nd-slug" hint="Boş bırakılırsa başlıktan üretilir. Uygulama metni bu adla açar.">
          <input id="nd-slug" value={slug} maxLength={40} onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))} placeholder="cerez-politikasi" />
        </Field>
        <p className="field-hint">Yeni metin pasif olarak oluşturulur; içeriği yazıp “Uygulamada göster”i açınca görünür.</p>
      </div>
    </Modal>
  );
}

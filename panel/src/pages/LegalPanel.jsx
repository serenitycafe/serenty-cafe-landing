import { useEffect, useState } from "react";
import { Info, Scale, Plus, Save } from "lucide-react";
import { errText } from "../lib/api";
import { useCrud } from "../lib/hooks";
import { useCan } from "../lib/panelAccess";
import { fmtDateTime, ID_RE, resolveId } from "../lib/format";
import MarkdownEditor from "../components/MarkdownEditor.jsx";
import SettingsForm from "../components/SettingsForm.jsx";
import { useToast } from "../components/Toast.jsx";
import { Empty, ErrorBox, Field, Loading, Modal, PageHead, Pill, Switch, useConfirm } from "../components/ui.jsx";

/** public.legal_fill() ile aynı liste. */
const PLACEHOLDERS = ["company.legalName", "company.address", "company.email", "company.phone", "company.taxOffice", "company.taxNumber", "siteUrl", "app.name"];

export default function LegalPanel() {
  const canEdit = useCan("legal", true);
  const toast = useToast();
  const confirm = useConfirm();
  const crud = useCrud("legal_documents", { key: "slug", order: [["sort", true], ["slug", true]] });
  const [active, setActive] = useState(null);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);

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
        icon={Scale}
        title="Yasal metinler"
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
          Burada yayımlanan metin yaklaşık 1 dakika içinde hem uygulamada hem web sitesinde görünür. Şirket bilgilerini elle yazma; şu yer tutucuları kullan,
          <b>İçerik → Şirket bilgileri</b> sayfasındaki değerlerle doldurulur: {PLACEHOLDERS.map((p, i) => (
            <span key={p}>
              {i ? ", " : ""}
              <code>{`{{${p}}}`}</code>
            </span>
          ))}
          . Koşullarda esaslı bir değişiklik yaptıysan aşağıdaki <b>legal.terms_version</b> değerini artır: uygulama, kullanıcılardan yeniden onay ister.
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
              <MarkdownEditor value={draft.body_md} onChange={(v) => setDraft({ ...draft, body_md: v })} readOnly={!canEdit} placeholder="# Başlık\n\nMetin…" />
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

import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import MarkdownEditor from "../components/MarkdownEditor.jsx";
import { useToast } from "../components/Toast.jsx";

const DOCS = [
  { type: "terms_of_service", label: "Kullanım Koşulları" },
  { type: "privacy_policy", label: "Gizlilik Politikası" },
];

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

export default function LegalPanel() {
  const [active, setActive] = useState("terms_of_service");
  const [docs, setDocs] = useState({}); // type -> { title, content, version, updated_at }
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState({}); // type -> bool
  const toast = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("legal_documents")
      .select("type, title, content, version, updated_at");
    if (!error && data) {
      const map = {};
      data.forEach((d) => (map[d.type] = d));
      setDocs(map);
    } else if (error) {
      toast.error("Yüklenemedi: " + error.message);
    }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const cur = docs[active] || { title: "", content: "", version: "1.0" };

  function patch(field, value) {
    setDocs((prev) => ({
      ...prev,
      [active]: { ...(prev[active] || {}), type: active, [field]: value },
    }));
    setDirty((d) => ({ ...d, [active]: true }));
  }

  async function save() {
    setSaving(true);
    const nowIso = new Date().toISOString();
    const { error } = await supabase.from("legal_documents").upsert(
      {
        type: active,
        title: cur.title,
        content: cur.content,
        version: cur.version || "1.0",
        updated_at: nowIso,
      },
      { onConflict: "type" }
    );
    setSaving(false);
    if (error) {
      toast.error("Kaydedilemedi: " + error.message);
    } else {
      setDocs((prev) => ({
        ...prev,
        [active]: { ...(prev[active] || {}), updated_at: nowIso },
      }));
      setDirty((d) => ({ ...d, [active]: false }));
      toast.success(DOCS.find((d) => d.type === active).label + " kaydedildi");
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

  const updated = fmt(cur.updated_at);

  return (
    <div className="wrap">
      <div className="page-head">
        <div>
          <h1>Yasal Dokümanlar</h1>
          <p className="page-sub">
            Uygulamadaki Kullanım Koşulları ve Gizlilik Politikası metinlerini düzenle.
            Kaydettiğin an uygulamada güncellenir.
          </p>
        </div>
      </div>

      {/* Doküman seçimi */}
      <div className="rv-tabs">
        {DOCS.map((d) => (
          <button
            key={d.type}
            className={"rv-tab" + (active === d.type ? " active" : "")}
            onClick={() => setActive(d.type)}
          >
            {d.label}
            {dirty[d.type] && <span className="dirty-dot" title="Kaydedilmemiş değişiklik" />}
          </button>
        ))}
      </div>

      <div className="content-section legal-editor">
        <div className="legal-meta-row">
          <div className="field">
            <label>Başlık</label>
            <input
              value={cur.title || ""}
              placeholder="ör. Gizlilik Politikası"
              onChange={(e) => patch("title", e.target.value)}
            />
          </div>
          <div className="field" style={{ maxWidth: 140 }}>
            <label>Sürüm</label>
            <input
              value={cur.version || ""}
              placeholder="ör. 2.0"
              onChange={(e) => patch("version", e.target.value)}
            />
          </div>
        </div>

        <div className="field">
          <label>İçerik</label>
          <MarkdownEditor
            value={cur.content || ""}
            onChange={(text) => patch("content", text)}
            placeholder="Doküman metnini buraya yazın…"
            header={{ title: cur.title, version: cur.version }}
          />
        </div>

        <div className="legal-actions">
          <button
            className="btn-primary"
            disabled={saving || !dirty[active]}
            onClick={save}
          >
            {saving ? "Kaydediliyor…" : dirty[active] ? "Kaydet" : "Kaydedildi ✓"}
          </button>
          {updated && (
            <span className="legal-hint">Son güncelleme: {updated}</span>
          )}
        </div>
      </div>
    </div>
  );
}

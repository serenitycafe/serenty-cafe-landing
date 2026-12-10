import { useState } from "react";
import { Copy, Pencil, Plus, Trash2 } from "lucide-react";
import { errText } from "../lib/api";
import { useToast } from "./Toast.jsx";
import { Empty, ErrorBox, Modal, Pill, Section, SortButtons, useConfirm } from "./ui.jsx";

/**
 * Liste + düzenleme penceresi kalıbı (katalog tabloları için).
 *
 *  crud        useCrud(...) sonucu
 *  keyField    birincil anahtar sütunu
 *  columns     [{ label, render(row), className }]
 *  blank()     yeni kayıt için varsayılan taslak
 *  renderForm(draft, set, { isNew, readOnly })
 *  validate(draft, { isNew }) → hata metni | null
 *  toDb(draft, { isNew }) → tabloya yazılacak değerler
 *  rowLabel(row) → onay penceresinde görünen ad
 */
export default function CrudSection({
  title,
  sub,
  crud,
  keyField = "id",
  columns,
  blank,
  renderForm,
  validate,
  toDb,
  rowLabel = (r) => r.name || r.title || r[keyField],
  canEdit,
  sortable = true,
  modalSize = "lg",
  newLabel = "Yeni ekle",
  deleteHint,
  rows: rowsProp,
  toolbar,
  emptyText = "Henüz kayıt yok.",
  allowDuplicate = false,
  allowCreate = true,
  allowDelete = true,
  onSaved,
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const [editing, setEditing] = useState(null); // { draft, original }
  const [busy, setBusy] = useState(false);
  const [moving, setMoving] = useState(false);
  const rows = rowsProp || crud.rows;

  const open = (row) => setEditing({ draft: JSON.parse(JSON.stringify(row)), original: row[keyField] });
  const openNew = (base) => setEditing({ draft: base || blank(), original: null });
  const set = (patch) => setEditing((e) => ({ ...e, draft: { ...e.draft, ...(typeof patch === "function" ? patch(e.draft) : patch) } }));

  async function save() {
    const isNew = editing.original === null;
    const err = validate?.(editing.draft, { isNew });
    if (err) return toast.error(err);
    setBusy(true);
    try {
      const saved = await crud.save(toDb(editing.draft, { isNew }), editing.original);
      toast.success(isNew ? "Eklendi." : "Kaydedildi.");
      setEditing(null);
      onSaved?.(saved);
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove(row) {
    const ok = await confirm({
      title: "Silinsin mi?",
      body: (
        <>
          <b>{rowLabel(row)}</b> kalıcı olarak silinecek. {deleteHint || "Yalnız gizlemek istiyorsan “Aktif” anahtarını kapat."}
        </>
      ),
      confirmLabel: "Sil",
      danger: true,
    });
    if (!ok) return;
    try {
      await crud.remove(row[keyField]);
      toast.success("Silindi.");
      setEditing(null);
      onSaved?.(null);
    } catch (e) {
      toast.error(errText(e));
    }
  }

  async function move(row, dir) {
    setMoving(true);
    try {
      await crud.move(row, dir, rows);
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setMoving(false);
    }
  }

  const isNew = editing?.original === null;

  return (
    <Section
      title={title}
      sub={sub}
      actions={
        <>
          {toolbar}
          {canEdit && allowCreate && (
            <button type="button" className="btn-primary" onClick={() => openNew()}>
              <Plus size={15} aria-hidden="true" /> {newLabel}
            </button>
          )}
        </>
      }
    >
      <ErrorBox error={crud.error} onRetry={crud.reload} />
      {crud.loading && !rows.length ? (
        <div className="table-wrap">
          <div className="skel-rows">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="skel-bar" />
            ))}
          </div>
        </div>
      ) : !rows.length ? (
        <Empty>{emptyText}</Empty>
      ) : (
        <div className="table-wrap">
          <div className="table-scroll">
            <table className="dtable">
              <thead>
                <tr>
                  {sortable && canEdit && <th className="sort-th" aria-label="Sıra" />}
                  {columns.map((c, i) => (
                    <th key={i} className={c.className}>
                      {c.label}
                    </th>
                  ))}
                  <th className="actions-th" aria-label="İşlemler" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r[keyField]} className={r.is_active === false ? "inactive" : ""}>
                    {sortable && canEdit && (
                      <td className="sort-td">
                        <SortButtons disabled={moving} disabledUp={i === 0} disabledDown={i === rows.length - 1} onUp={() => move(r, -1)} onDown={() => move(r, 1)} />
                      </td>
                    )}
                    {columns.map((c, j) => (
                      <td key={j} className={c.className} data-label={c.label}>
                        {c.render(r)}
                      </td>
                    ))}
                    <td className="dt-actions-cell">
                      <div className="dt-actions">
                        <button type="button" className="mini-btn" onClick={() => open(r)}>
                          <Pencil size={13} aria-hidden="true" /> {canEdit ? "Düzenle" : "Görüntüle"}
                        </button>
                        {canEdit && allowCreate && allowDuplicate && (
                          <button
                            type="button"
                            className="mini-btn"
                            title="Kopyasını oluştur"
                            onClick={() => openNew({ ...JSON.parse(JSON.stringify(r)), [keyField]: `${r[keyField]}-kopya`, is_active: false })}
                          >
                            <Copy size={13} aria-hidden="true" /> Kopyala
                          </button>
                        )}
                        {canEdit && allowDelete && (
                          <button type="button" className="mini-btn danger" onClick={() => remove(r)} aria-label={`${rowLabel(r)} sil`}>
                            <Trash2 size={13} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {editing && (
        <Modal
          title={isNew ? newLabel : rowLabel(editing.draft) || "Düzenle"}
          sub={!isNew ? `Kimlik: ${editing.original}` : null}
          onClose={() => !busy && setEditing(null)}
          busy={busy}
          size={modalSize}
          footer={
            <>
              {!isNew && canEdit && allowDelete && (
                <button type="button" className="btn-danger-ghost foot-left" onClick={() => remove({ ...editing.draft, [keyField]: editing.original })} disabled={busy}>
                  <Trash2 size={15} aria-hidden="true" /> Sil
                </button>
              )}
              <button type="button" className="btn-secondary" onClick={() => setEditing(null)} disabled={busy}>
                {canEdit ? "Vazgeç" : "Kapat"}
              </button>
              {canEdit && (
                <button type="button" className="btn-primary" onClick={save} disabled={busy}>
                  {busy ? "Kaydediliyor…" : isNew ? "Ekle" : "Kaydet"}
                </button>
              )}
            </>
          }
        >
          <fieldset className="plain-fieldset" disabled={!canEdit || busy}>
            {renderForm(editing.draft, set, { isNew, readOnly: !canEdit })}
          </fieldset>
        </Modal>
      )}
    </Section>
  );
}

/** Aktif/pasif hapı — listelerde ortak. */
export function ActivePill({ active }) {
  return active ? <Pill cls="ok">Aktif</Pill> : <Pill cls="neutral">Pasif</Pill>;
}

/**
 * Yeni kayıtta düzenlenebilen kimlik alanı. Boş bırakılırsa addan üretilir (bkz. resolveId).
 */
export function IdField({ value, onChange, isNew, placeholder, max = 60, label = "Kimlik" }) {
  return (
    <div className="field">
      <label htmlFor="crud-id">{label}</label>
      <input
        id="crud-id"
        value={value || ""}
        placeholder={placeholder}
        disabled={!isNew}
        maxLength={max}
        onChange={(e) => onChange(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
      />
      <span className="field-hint">
        {isNew ? "Küçük harf, rakam ve tire. Boş bırakılırsa addan üretilir. Sonradan değiştirilemez." : "Kimlik değiştirilemez."}
      </span>
    </div>
  );
}

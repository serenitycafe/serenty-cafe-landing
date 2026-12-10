import { LoadState, ReadOnlyNote, SaveButton, useSettingsForm } from "./shared.jsx";

// Ayarlar → Hatırlatma › Hatırlatma Notu (Koordinat birebir).
// Tek ortak metin (app_settings kasa.staff_note → { text }); QR ekranındaki her personel aynı notu
// görür (components/StaffNoteBadge.jsx). ⚠️ Herkese açık okunur — gizli bilgi yazılmamalı.

const STAFF_NOTE_MAX = 160;

const FIELDS = [{ key: "kasa.staff_note", def: { text: "" }, description: "QR ekranı hatırlatma notu" }];

export default function StaffNoteSettings() {
  const f = useSettingsForm(FIELDS);
  if (f.loading || f.error) return <LoadState form={f} />;
  const staffNote = f.draft["kasa.staff_note"]?.text || "";
  const locked = !f.editable("kasa.staff_note") || f.saving;

  return (
    <section className="content-section">
      <div className="settings-card">
        <div className="settings-card-head">
          <div>
            <h3>Hatırlatma Notu</h3>
            <p className="settings-card-sub">
              QR ekranının başlığında, selamlamanın sağında <b>kırmızı ve büyük puntoyla</b> görünür. Tüm personel aynı
              notu görür; boş bırakırsan not çıkmaz.
            </p>
          </div>
          {f.canEdit && (
            // Metin alandan çıkınca kırpılır (onBlur); kayıt taslağı aynen yazar.
            <SaveButton saving={f.saving} onClick={() => f.save("Hatırlatma notu")} />
          )}
        </div>
        {!f.canEdit && <ReadOnlyNote keys={["kasa.staff_note"]} />}

        <div className="field">
          <label htmlFor="st-staff-note">
            Not ({staffNote.length}/{STAFF_NOTE_MAX})
          </label>
          <textarea
            id="st-staff-note"
            rows={2}
            maxLength={STAFF_NOTE_MAX}
            placeholder="ör. Bugün vitrin temizliği yapılacak 🧽"
            value={staffNote}
            disabled={locked}
            onChange={(e) => f.set("kasa.staff_note", { text: e.target.value })}
            onBlur={(e) => f.set("kasa.staff_note", { text: e.target.value.trim().slice(0, STAFF_NOTE_MAX) })}
          />
        </div>
        <p className="hint">
          Kasa ekranları notu en geç 1 dakika içinde alır. Bu metin herkese açık ayarlarda durur — şifre gibi gizli bilgi
          yazma.
        </p>
      </div>
    </section>
  );
}

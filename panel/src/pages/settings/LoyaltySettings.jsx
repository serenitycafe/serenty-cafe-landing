import { useCallback, useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { errText } from "../../lib/api";
import { useToast } from "../../components/Toast.jsx";
import { can, usePanelAccess } from "../../lib/panelAccess";
import { LEGACY, LIMITS, loyaltySummary } from "../../lib/loyalty";
import { clampInt, LoadState, NumBox, ReadOnlyNote, SaveButton, ToggleRow, useSettingsForm } from "./shared.jsx";
import { useLoyaltyItem } from "../../lib/loyaltyItem";

// Ayarlar → Sadakat & Kampanya › Sadakat / Doğum Günü (Koordinat SettingsPanel birebir).
//
// Kart kuralı (eşik + kart başına ücretsiz kahve) set_loyalty_config RPC'siyle yazılır:
// eşik değişince TÜM kartlardaki yapraklar oranı korunarak dönüştürülür ve önce sürüm
// kaydı alınır (geri alma: restore_loyalty_version). Diğer alanlar app_settings'e yazılır.
// Sunucu: serentycafe-app/supabase/migrations/20261212100400_settings_parity.sql

const RULE_KEYS = ["loyalty.stamp_goal", "loyalty.free_per_card"];

const LOYALTY_FIELDS = [
  { key: "loyalty.stamp_goal", def: LEGACY.stampsPerCard, int: LIMITS.stampsPerCard, description: "Ücretsiz ödül ürünü için yaprak" },
  { key: "loyalty.free_per_card", def: LEGACY.freePerCard, int: LIMITS.freePerCard, description: "Kart dolunca verilecek ücretsiz ödül ürünü" },
  { key: "loyalty.welcome_stamps", def: LEGACY.welcomeStamps, int: LIMITS.welcomeStamps, description: "Yeni üyeye hoş geldin yaprağı" },
  { key: "referral.reward_stamps", def: LEGACY.referralStamps, int: LIMITS.referralStamps, description: "Davet ödülü (yaprak, iki tarafa)" },
  { key: "referral.max_stamps", def: LEGACY.referralMaxStamps, int: LIMITS.referralMaxStamps, description: "Davetlerden kazanılabilecek toplam yaprak (0 = sınırsız)" },
  { key: "referral.window_days", def: LEGACY.referralWindowDays, int: LIMITS.referralWindowDays, description: "Davet kodu girme süresi (gün)" },
  { key: "loyalty.max_stamps_per_qr", def: LEGACY.maxCoffeesPerScan, int: LIMITS.maxStampsPerQr, is_public: false, description: "Tek QR ile en fazla yaprak" },
  { key: "loyalty.max_qr_per_day", def: LEGACY.maxQrPerDay, int: LIMITS.maxQrPerDay, is_public: false, description: "Müşteri başı günlük en fazla yaprak okutma" },
  { key: "loyalty.qr_ttl_seconds", def: LEGACY.qrTtlSeconds, int: LIMITS.qrTtlSeconds, is_public: false, description: "Kasa QR geçerlilik süresi (sn)" },
  { key: "gift.enabled", def: LEGACY.giftEnabled, description: "Ücretsiz ödül ürününü arkadaşa hediye etme" },
];

const range = (l) => `${l.min}–${l.max}`;

export function LoyaltySection() {
  const toast = useToast();
  const item = useLoyaltyItem();
  const u = item.name;
  const access = usePanelAccess();
  const f = useSettingsForm(LOYALTY_FIELDS);
  const d = f.draft;
  const [ruleSaving, setRuleSaving] = useState(false);
  const lock = (k) => !f.editable(k) || f.saving || ruleSaving;
  // Sadakat sürüm geçmişi: her eşik değişiminden önceki kartlar saklanır; buradan geri dönülür.
  const [versions, setVersions] = useState([]);
  const [restoring, setRestoring] = useState(null);
  const canRule = can(access, ["loyalty", "settings"], true);

  const loadVersions = useCallback(async () => {
    // Hata ayar yüklemesini BOZMAZ: geçmiş yalnız ek bilgidir.
    const { data } = await supabase.rpc("list_loyalty_versions", { p_limit: 20 });
    if (data?.success) setVersions(data.versions || []);
  }, []);
  useEffect(() => {
    loadVersions();
  }, [loadVersions]);

  if (f.loading || f.error) return <LoadState form={f} height={420} />;

  const goal = clampInt(d["loyalty.stamp_goal"], LIMITS.stampsPerCard.min, LIMITS.stampsPerCard.max, LEGACY.stampsPerCard);
  const free = clampInt(d["loyalty.free_per_card"], LIMITS.freePerCard.min, LIMITS.freePerCard.max, LEGACY.freePerCard);
  // Sunucudaki KAYITLI eşik — dönüşüm önizlemesinin kıyas noktası.
  const savedGoal = clampInt(f.saved["loyalty.stamp_goal"], LIMITS.stampsPerCard.min, LIMITS.stampsPerCard.max, LEGACY.stampsPerCard);
  const savedFree = clampInt(f.saved["loyalty.free_per_card"], LIMITS.freePerCard.min, LIMITS.freePerCard.max, LEGACY.freePerCard);
  const ruleDirty = goal !== savedGoal || free !== savedFree;

  async function saveAll() {
    // 1) Kart kuralı dışındaki alanlar (app_settings).
    const others = LOYALTY_FIELDS.map((x) => x.key).filter((k) => !RULE_KEYS.includes(k));
    if (!ruleDirty) {
      await f.save("Sadakat ayarları", { keys: others });
      return;
    }
    if (!canRule) {
      toast.error("Kart kuralını değiştirme yetkin yok (Sadakat modülünde düzenleme).");
      return;
    }
    const othersDirty = others.some((k) => String(f.draft[k]) !== String(f.saved[k]));
    if (othersDirty && !(await f.save("Sadakat ayarları", { keys: others }))) return;
    // 2) Kart kuralı — yaprak dönüşümü + sürüm kaydı tek işlemde (sunucu).
    setRuleSaving(true);
    const { data, error } = await supabase.rpc("set_loyalty_config", {
      p_stamps_per_card: goal,
      p_free_per_card: free,
    });
    setRuleSaving(false);
    if (error || data?.success === false) {
      console.error(error || data);
      toast.error("Kaydedilemedi: " + (error ? errText(error) : data?.message || "bilinmeyen hata"));
      return;
    }
    // Sonucu AÇIKÇA bildir: kaç kullanıcının yaprağı dönüştü.
    if (data?.changed) {
      toast.success(
        `${data.message} — ${data.users_updated} kullanıcı güncellendi` +
          (data.free_coffees_granted ? `, ${data.free_coffees_granted} ücretsiz ${u} tanımlandı` : ""),
      );
    } else {
      toast.success("Sadakat ayarı kaydedildi (yapraklar değişmedi)");
    }
    await f.reload();
    loadVersions();
  }

  /**
   * Bir sürüme geri dön — yapraklar ve ücretsiz kahveler o günkü hâline yazılır.
   * ⚠️ TERS ÖLÇEKLEME DEĞİL: eşiği elle eski değere çevirmek yaprakları geri getirmez.
   */
  async function restoreVersion(v) {
    const { data: dry, error: dryErr } = await supabase.rpc("restore_loyalty_version", { p_version_id: v.id, p_dry_run: true });
    if (dryErr || dry?.success === false) {
      toast.error("Geri alma denenemedi: " + (dryErr ? errText(dryErr) : dry?.message || "bilinmeyen hata"));
      return;
    }
    const ok = window.confirm(
      `${v.stamps_per_card} yapraklık sürüme dönülecek.\n\n` +
        `${dry.users_to_restore} kullanıcının yaprak ve ücretsiz ${u} sayısı ` +
        `bu sürümdeki hâline yazılacak.\n` +
        (dry.users_gone > 0 ? `${dry.users_gone} kullanıcı artık yok (atlanacak).\n` : "") +
        `\nBu işlem de sürümlenir — geri alınabilir.`,
    );
    if (!ok) return;
    setRestoring(v.id);
    const { data, error } = await supabase.rpc("restore_loyalty_version", { p_version_id: v.id });
    setRestoring(null);
    if (error || data?.success === false) {
      console.error(error || data);
      toast.error("Geri alınamadı: " + (error ? errText(error) : data?.message || "bilinmeyen hata"));
      return;
    }
    toast.success(data.message);
    await f.reload();
    loadVersions();
  }

  // Sunucudaki formülün AYNISI: ceil(n × yeni / eski)
  const conversion = (() => {
    if (goal === savedGoal) return null;
    const rows = [1, Math.ceil(savedGoal / 2), savedGoal - 1].filter((n, i, a) => n >= 1 && n < savedGoal && a.indexOf(n) === i);
    return (
      <div className="loyalty-warn">
        <b>
          {item.Name} sayısı {savedGoal} → {goal} değişecek.
        </b>{" "}
        Mevcut yapraklar şöyle dönüşür:
        <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
          {rows.map((n) => {
            const raw = Math.ceil((n * goal) / savedGoal);
            const cards = Math.floor(raw / goal);
            const rest = raw % goal;
            return (
              <li key={n}>
                {n}/{savedGoal} → {rest}/{goal}
                {cards > 0 && <> + {cards * free} ücretsiz {u}</>}
              </li>
            );
          })}
        </ul>
      </div>
    );
  })();

  return (
    <>
      <section className="content-card">
        <div className="content-head">
          <h2>Sadakat Sistemi</h2>
          <div className="content-actions">
            {f.canEdit && <SaveButton saving={f.saving || ruleSaving} onClick={saveAll} />}
          </div>
        </div>

        <p className="hint">
          Değişiklik <b>anında</b> geçerli olur; uygulamanın güncellenmesi gerekmez.
        </p>
        {!f.canEdit && <ReadOnlyNote keys={LOYALTY_FIELDS.map((x) => x.key)} />}

        <div className="settings-subhead">Kart kuralı</div>
        <div className="loyalty-nums">
          <NumBox
            label={`Kaç ${u} alınsın?`}
            hint={`Kartın dolması için gereken ${u} (${range(LIMITS.stampsPerCard)})`}
            value={d["loyalty.stamp_goal"]}
            onChange={(v) => f.set("loyalty.stamp_goal", v)}
            min={LIMITS.stampsPerCard.min}
            max={LIMITS.stampsPerCard.max}
            fallback={LEGACY.stampsPerCard}
            disabled={lock("loyalty.stamp_goal") || !canRule}
          />
          <NumBox
            label={`Kaç ${u} bedava?`}
            hint={`Kart dolunca verilecek ikram (${range(LIMITS.freePerCard)})`}
            value={d["loyalty.free_per_card"]}
            onChange={(v) => f.set("loyalty.free_per_card", v)}
            min={LIMITS.freePerCard.min}
            max={LIMITS.freePerCard.max}
            fallback={LEGACY.freePerCard}
            disabled={lock("loyalty.stamp_goal") || !canRule}
          />
          <NumBox
            label="Hoş geldin yaprağı"
            hint={`Yeni üyenin kartına ilk girişte eklenir (${LIMITS.welcomeStamps.min} = kapalı)`}
            value={d["loyalty.welcome_stamps"]}
            onChange={(v) => f.set("loyalty.welcome_stamps", v)}
            min={LIMITS.welcomeStamps.min}
            max={LIMITS.welcomeStamps.max}
            fallback={LEGACY.welcomeStamps}
            disabled={lock("loyalty.welcome_stamps")}
          />
        </div>

        {/* Davet ayarları ayrı grupta: kart kuralı HER müşteriyi etkiler, bunlar yalnız davet akışını. */}
        <div className="settings-subhead">Davet ödülü</div>
        <div className="loyalty-nums">
          <NumBox
            label="Davet ödülü (yaprak)"
            hint={`Davet edilen kişi İLK ${item.acc} aldığında verilir (${LIMITS.referralStamps.min} = kapalı)`}
            value={d["referral.reward_stamps"]}
            onChange={(v) => f.set("referral.reward_stamps", v)}
            min={LIMITS.referralStamps.min}
            max={LIMITS.referralStamps.max}
            fallback={LEGACY.referralStamps}
            disabled={lock("referral.reward_stamps")}
          />
          <NumBox
            label="Davet üst sınırı"
            hint={`Bir kişinin davetlerden kazanabileceği toplam yaprak (${LIMITS.referralMaxStamps.min} = sınırsız)`}
            value={d["referral.max_stamps"]}
            onChange={(v) => f.set("referral.max_stamps", v)}
            min={LIMITS.referralMaxStamps.min}
            max={LIMITS.referralMaxStamps.max}
            fallback={LEGACY.referralMaxStamps}
            disabled={lock("referral.max_stamps")}
          />
          <NumBox
            label="Davet kodu süresi (gün)"
            hint={`Yeni üye davet kodunu kayıttan sonra bu süre içinde girebilir (${range(LIMITS.referralWindowDays)})`}
            value={d["referral.window_days"]}
            onChange={(v) => f.set("referral.window_days", v)}
            min={LIMITS.referralWindowDays.min}
            max={LIMITS.referralWindowDays.max}
            fallback={LEGACY.referralWindowDays}
            disabled={lock("referral.window_days")}
          />
        </div>

        {/* CANLI ÖZET — kuralın müşteriye nasıl görüneceği. */}
        <div className="loyalty-preview">
          <span className="lp-badge">Kural</span>
          <b>{loyaltySummary(goal, free, item)}</b>
        </div>

        <div className="settings-subhead">Kasa QR sınırları</div>
        <div className="loyalty-nums">
          <NumBox
            label="Tek okutmada en fazla yaprak"
            hint={`Kasada “${u} adedi” üst sınırı — 1 = çoklu okutma kapalı (${range(LIMITS.maxStampsPerQr)})`}
            value={d["loyalty.max_stamps_per_qr"]}
            onChange={(v) => f.set("loyalty.max_stamps_per_qr", v)}
            min={LIMITS.maxStampsPerQr.min}
            max={LIMITS.maxStampsPerQr.max}
            fallback={LEGACY.maxCoffeesPerScan}
            disabled={lock("loyalty.max_stamps_per_qr")}
          />
          <NumBox
            label="Günlük okutma sınırı"
            hint={`Bir müşteriye günde en fazla kaç kez yaprak okutulur (${range(LIMITS.maxQrPerDay)})`}
            value={d["loyalty.max_qr_per_day"]}
            onChange={(v) => f.set("loyalty.max_qr_per_day", v)}
            min={LIMITS.maxQrPerDay.min}
            max={LIMITS.maxQrPerDay.max}
            fallback={LEGACY.maxQrPerDay}
            disabled={lock("loyalty.max_qr_per_day")}
          />
          <NumBox
            label="QR geçerlilik süresi (sn)"
            hint={`Kasa QR'ı bu süre sonunda yenilenir (${range(LIMITS.qrTtlSeconds)})`}
            value={d["loyalty.qr_ttl_seconds"]}
            onChange={(v) => f.set("loyalty.qr_ttl_seconds", v)}
            min={LIMITS.qrTtlSeconds.min}
            max={LIMITS.qrTtlSeconds.max}
            fallback={LEGACY.qrTtlSeconds}
            disabled={lock("loyalty.qr_ttl_seconds")}
          />
        </div>

        <ToggleRow
          label={`${item.Name} hediye etme`}
          desc={`Müşteri ücretsiz ${u} hakkını üye numarasıyla bir arkadaşının kartına gönderebilir`}
          checked={d["gift.enabled"] !== false}
          onChange={(v) => f.set("gift.enabled", v)}
          disabled={lock("gift.enabled")}
        />

        {/* ⚠️ TOPLU VERİ DEĞİŞİKLİĞİ UYARISI — dönüşüm kayıplıdır, geri dönüş sürüm geçmişinden. */}
        <p className="hint" style={{ borderLeft: "3px solid var(--accent)", paddingLeft: 10 }}>
          <b>Yapraklar otomatik dönüştürülür — bu işlem kayıplıdır.</b> {item.Name} sayısını değiştirirseniz mevcut yapraklar
          oranı korunarak yeniden hesaplanır, küsurat müşteri lehine yukarı yuvarlanır ve dolan kartlar ücretsiz {item.dat}{" "}
          çevrilir. <b>Eşiği eski değerine döndürmek yaprakları geri getirmez</b> — ikinci bir dönüşüm yapar. Geri almak
          için aşağıdaki <b>sürüm geçmişini</b> kullanın.
        </p>

        {conversion}

        {/* ============ SÜRÜM GEÇMİŞİ ============ */}
        {versions.length > 0 && (
          <div style={{ marginTop: 18 }}>
            <h3 style={{ fontSize: 15, margin: "0 0 4px" }}>Sürüm geçmişi</h3>
            <p className="hint" style={{ marginTop: 0 }}>
              Her {u} sayısı değişikliğinden <b>önceki</b> durum saklanır. Bir sürüme dönmek, o andaki yaprak ve
              ücretsiz {u} sayılarını aynen geri yazar.
            </p>
            <ul className="loyalty-versions">
              {versions.map((v) => (
                <li key={v.id} className="loyalty-version-row">
                  <div className="loyalty-version-info">
                    <b>
                      {v.stamps_per_card} {u} = {v.free_per_card} bedava
                      {v.next_stamps_per_card != null && <> → {v.next_stamps_per_card} {u}</>}
                    </b>
                    <span className="hint">
                      {new Date(v.created_at).toLocaleString("tr-TR")} · {v.snapshot_rows} kullanıcı
                      {v.created_by_name && v.created_by_name !== "—" && <> · {v.created_by_name}</>}
                      {v.restored_at && <> · geri alındı</>}
                    </span>
                  </div>
                  {canRule && (
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={restoring != null}
                      onClick={() => restoreVersion(v)}
                    >
                      {restoring === v.id ? "Dönülüyor…" : "Bu sürüme dön"}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        {/* Mekânda sayılma süresi (Koordinat: eski "Mekânda Kimler Var" sayfasından taşındı). */}
        <PresenceWindowSetting />
      </section>
    </>
  );
}

// "Mekânda sayılma süresi" — QR okutan müşteri mobil uygulamadaki "mekânda" listesinde
// bu kadar süre görünür (qr_presence / my_presence RPC'leri presence_settings.window_minutes'ı okur).
function PresenceWindowSetting() {
  const toast = useToast();
  const access = usePanelAccess();
  const editable = can(access, ["settings", "loyalty"], true);
  const [minutes, setMinutes] = useState(null);
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    supabase
      .from("presence_settings")
      .select("window_minutes")
      .eq("singleton", true)
      .single()
      .then(({ data, error: e }) => {
        if (e) setError(true);
        else setMinutes(data?.window_minutes ?? 120);
      });
  }, []);

  async function save(e) {
    e.preventDefault();
    const n = Number(minutes);
    if (!Number.isFinite(n) || n < 15 || n > 720) {
      toast.error("Süre 15–720 dakika arasında olmalı");
      return;
    }
    setSaving(true);
    const { data, error: err } = await supabase
      .from("presence_settings")
      .update({ window_minutes: Math.round(n), updated_at: new Date().toISOString() })
      .eq("singleton", true)
      .select("window_minutes");
    setSaving(false);
    if (err) toast.error("Kaydedilemedi: " + errText(err));
    else if (!data?.length) toast.error("Bu ayarı değiştirme yetkin yok.");
    else toast.success("Mekânda sayılma süresi kaydedildi");
  }

  return (
    <div className="settings-card">
      <div className="settings-card-head">
        <div>
          <h3>Mekânda sayılma süresi</h3>
          <p className="settings-card-sub">
            QR okutan müşteri uygulamadaki &quot;mekânda&quot; listesinde ne kadar süre görünsün.
          </p>
        </div>
      </div>

      {error ? (
        <p className="hint">Ayar okunamadı.</p>
      ) : minutes == null ? (
        <div className="skeleton-block" style={{ height: 72 }} />
      ) : (
        <form onSubmit={save} className="st-form">
          <div className="field">
            <label>Süre (dakika)</label>
            <input
              type="number"
              min={15}
              max={720}
              value={minutes}
              disabled={!editable}
              onChange={(e) => setMinutes(e.target.value)}
            />
            <span className="field-hint">
              15–720 dk. Varsayılan 120 (2 saat). Kısa tutmak listeyi daha &quot;canlı&quot; yapar; uzun tutmak daha
              kalabalık gösterir.
            </span>
          </div>
          {editable && (
            <button className="btn-primary" disabled={saving}>
              {saving ? "Kaydediliyor…" : "Kaydet"}
            </button>
          )}
        </form>
      )}
    </div>
  );
}

// =============================================================================
// DOĞUM GÜNÜ PASTASI
// =============================================================================
// Tek anahtar (birthday.enabled); mobil uygulama, kasa QR akışı ve günlük iş AYNI ayarı okur.
// Kayıt yoksa sunucu eski loyalty.birthday_notification anahtarına (varsayılan açık) düşer.
const BIRTHDAY_LIMITS = {
  minAccountAgeDays: { min: 0, max: 365 },
  minTotalCoffees: { min: 0, max: 100 },
};

const birthdayFields = (legacyOn) => [
  { key: "birthday.enabled", def: legacyOn, description: "Doğum günü pastası ikramı" },
  { key: "birthday.min_account_age_days", def: 30, int: BIRTHDAY_LIMITS.minAccountAgeDays, description: "Doğum günü ikramı: en az hesap yaşı (gün)" },
  { key: "birthday.min_total_coffees", def: 3, int: BIRTHDAY_LIMITS.minTotalCoffees, description: "Doğum günü ikramı: en az toplam alışveriş (yaprak)" },
];

export function BirthdaySection() {
  // birthday.enabled kaydı yoksa sunucu eski anahtara düşer; panel de aynı değeri göstersin.
  const legacy = useSettingsForm([{ key: "loyalty.birthday_notification", def: LEGACY.birthdayNotification }]);
  if (legacy.loading || legacy.error) return <LoadState form={legacy} height={300} />;
  return <BirthdayForm legacyOn={legacy.saved["loyalty.birthday_notification"] !== false} />;
}

function BirthdayForm({ legacyOn }) {
  const item = useLoyaltyItem();
  const [fields] = useState(() => birthdayFields(legacyOn));
  const f = useSettingsForm(fields);
  if (f.loading || f.error) return <LoadState form={f} height={300} />;
  const d = f.draft;
  const enabled = d["birthday.enabled"] === true;
  const lock = (k) => !f.editable(k) || f.saving;

  return (
    <section className="content-card">
      <div className="content-head">
        <h2>Doğum Günü Pastası</h2>
        <div className="content-actions">
          {f.canEdit && (
            // ⚠️ Sayılar kırpılarak gönderilir (useSettingsForm int) — boş kutu şartı sessizce kapatmaz.
            <SaveButton saving={f.saving} onClick={() => f.save("Doğum günü ikramı")} />
          )}
        </div>
      </div>

      <p className="hint">
        <b>Kapalıyken</b> hiçbir şey olmaz: bildirim gitmez, uygulamada kutlama çıkmaz, kasada pasta teslim edilemez.{" "}
        <b>Açıldığında</b> o gün doğum günü olan müşterilere sabah <b>10:00</b>&apos;da bildirim gider ve gün boyunca
        kasadan bir pasta ikram edilir.
      </p>
      {!f.canEdit && <ReadOnlyNote keys={fields.map((x) => x.key)} />}

      <ToggleRow
        label="Doğum günü ikramı"
        desc="Doğum gününde bildirim + bir pasta ikramı"
        checked={enabled}
        onChange={(v) => f.set("birthday.enabled", v)}
        disabled={lock("birthday.enabled")}
      />

      {/* Yönetici "kaydet"e basmadan önce sonucu bilsin. */}
      <div className="loyalty-compare">
        <div className={"loyalty-card" + (enabled ? "" : " active")}>
          <div className="lc-head">Kapalı {enabled ? "" : "· ŞU AN AKTİF"}</div>
          <ul>
            <li>Bildirim gönderilmez</li>
            <li>Uygulamada kutlama çıkmaz</li>
            <li>Kasada pasta teslimi yok</li>
          </ul>
        </div>
        <div className={"loyalty-card" + (enabled ? " active" : "")}>
          <div className="lc-head">Açık {enabled ? "· ŞU AN AKTİF" : ""}</div>
          <ul>
            <li>Sabah 10:00&apos;da doğum günü bildirimi</li>
            <li>Uygulamada kutlama + hatırlatma kartı</li>
            <li>Kasada QR ile bir pasta ikramı</li>
          </ul>
        </div>
      </div>

      {/* ============ SUİSTİMAL KORUMASI ============ */}
      <h3 style={{ fontSize: 15, margin: "18px 0 4px" }}>Suistimal koruması</h3>
      <p className="hint" style={{ marginTop: 0 }}>
        Hesabını silip yeniden kaydolan biri, yarının tarihini doğum günü yazarak sürekli pasta alabilir. Bu iki şart
        bunu engeller. <b>0 yazmak o şartı kapatır.</b>
      </p>

      <div className="loyalty-nums">
        <NumBox
          label="Hesap en az kaç günlük olmalı?"
          hint={`Doğum günü, kayıttan bu kadar gün sonra gelmeli (0–${BIRTHDAY_LIMITS.minAccountAgeDays.max})`}
          value={d["birthday.min_account_age_days"]}
          onChange={(v) => f.set("birthday.min_account_age_days", v)}
          min={BIRTHDAY_LIMITS.minAccountAgeDays.min}
          max={BIRTHDAY_LIMITS.minAccountAgeDays.max}
          fallback={30}
          disabled={lock("birthday.min_account_age_days")}
        />
        <NumBox
          label={`En az kaç ${item.name} alınmış olmalı?`}
          hint={`Pastayı hak etmek için müşteri olmak gerekir (0–${BIRTHDAY_LIMITS.minTotalCoffees.max})`}
          value={d["birthday.min_total_coffees"]}
          onChange={(v) => f.set("birthday.min_total_coffees", v)}
          min={BIRTHDAY_LIMITS.minTotalCoffees.min}
          max={BIRTHDAY_LIMITS.minTotalCoffees.max}
          fallback={3}
          disabled={lock("birthday.min_total_coffees")}
        />
      </div>

      <p className="hint" style={{ borderLeft: "3px solid var(--accent)", paddingLeft: 10 }}>
        <b>Not:</b> Hesap yaşı şartını uygulamanın yayında olduğu süreden yüksek tutarsanız <b>hiçbir müşteri</b> pasta
        alamaz. Uygulama olgunlaştıkça bu sayıyı artırabilirsiniz. Doğum tarihi bir kez girildikten sonra müşteri
        tarafından değiştirilemez.
      </p>

      {/* ⚠️ MALİYET UYARISI — anahtar bir harcama taahhüdü başlatıyor. */}
      <div className="loyalty-warn">
        <b>Dikkat:</b> Bu bir <b>ikram taahhüdüdür</b>. Açtığınız andan itibaren doğum günü olan her müşteriye bildirim
        gider ve o gün kasaya pasta için gelebilir. Açmadan önce <b>pasta stoğunun</b> ve <b>personelin</b> hazır
        olduğundan emin olun.
        <br />
        <br />
        Kurallar: Hak <b>yılda bir kez</b> ve <b>yalnızca doğum gününde</b> geçerlidir — ertesi güne devretmez. Doğum
        tarihi girmemiş müşteriler bu özelliği hiç görmez. Kasada müşterinin ekranında{" "}
        <b>&ldquo;🎂 DOĞUM GÜNÜ PASTASI&rdquo;</b> yazısı görünür.
        <br />
        <br />
        Değişiklik <b>anında</b> geçerli olur; uygulamanın güncellenmesi gerekmez.
      </div>
    </section>
  );
}

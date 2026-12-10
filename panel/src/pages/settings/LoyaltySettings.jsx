import { LEGACY, LIMITS, loyaltySummary } from "../../lib/loyalty";
import { clampInt, LoadState, NumBox, ReadOnlyNote, SaveButton, ToggleRow, useSettingsForm } from "./shared.jsx";

// Ayarlar → Sadakat & Kampanya. Koordinat'ın "Sadakat" ve "Doğum Günü" alt
// sekmeleri Serenity anahtarlarına eşlendi. Koordinat'taki bedava kahve adedi,
// sürüm geçmişi (geri alma), doğum günü pasta ikramı + suistimal koruması,
// saatli kampanya ve mekân penceresi Serenity'de karşılığı olmadığı için yok.

const LOYALTY_FIELDS = [
  { key: "loyalty.stamp_goal", def: LEGACY.stampsPerCard, int: LIMITS.stampsPerCard, description: "Ücretsiz kahve için yaprak" },
  { key: "loyalty.welcome_stamps", def: LEGACY.welcomeStamps, int: LIMITS.welcomeStamps, description: "Yeni üyeye hoş geldin yaprağı" },
  { key: "referral.reward_stamps", def: LEGACY.referralStamps, int: LIMITS.referralStamps, description: "Davet ödülü (yaprak, iki tarafa)" },
  { key: "referral.window_days", def: LEGACY.referralWindowDays, int: LIMITS.referralWindowDays, description: "Davet kodu girme süresi (gün)" },
  { key: "loyalty.max_stamps_per_qr", def: LEGACY.maxCoffeesPerScan, int: LIMITS.maxStampsPerQr, is_public: false, description: "Tek QR ile en fazla yaprak" },
  { key: "loyalty.max_qr_per_day", def: LEGACY.maxQrPerDay, int: LIMITS.maxQrPerDay, is_public: false, description: "Müşteri başı günlük en fazla yaprak okutma" },
  { key: "loyalty.qr_ttl_seconds", def: LEGACY.qrTtlSeconds, int: LIMITS.qrTtlSeconds, is_public: false, description: "Kasa QR geçerlilik süresi (sn)" },
  { key: "gift.enabled", def: LEGACY.giftEnabled, description: "Ücretsiz kahveyi arkadaşa hediye etme" },
];

const range = (l) => `${l.min}–${l.max}`;

export function LoyaltySection() {
  const f = useSettingsForm(LOYALTY_FIELDS);
  const d = f.draft;
  const lock = (k) => !f.editable(k) || f.saving;

  if (f.loading || f.error) return <LoadState form={f} height={420} />;

  const goal = clampInt(d["loyalty.stamp_goal"], LIMITS.stampsPerCard.min, LIMITS.stampsPerCard.max, LEGACY.stampsPerCard);
  const savedGoal = clampInt(f.saved["loyalty.stamp_goal"], LIMITS.stampsPerCard.min, LIMITS.stampsPerCard.max, LEGACY.stampsPerCard);

  return (
    <section className="content-card">
      <div className="content-head">
        <h2>Sadakat Sistemi</h2>
        <div className="content-actions">{f.canEdit && <SaveButton saving={f.saving} onClick={() => f.save("Sadakat ayarları")} />}</div>
      </div>

      <p className="hint">
        <b>Huzur Kartı:</b> her kahve bir <b>yaprak</b>; kart dolunca bir kahve bizden. Değişiklik <b>anında</b> geçerli olur; uygulamanın
        güncellenmesi gerekmez.
      </p>
      {!f.canEdit && <ReadOnlyNote keys={LOYALTY_FIELDS.map((x) => x.key)} />}

      <div className="settings-subhead">Kart kuralı</div>
      <div className="loyalty-nums">
        <NumBox
          label="Kaç kahve alınsın?"
          hint={`Kartın dolması için gereken yaprak (${range(LIMITS.stampsPerCard)})`}
          value={d["loyalty.stamp_goal"]}
          onChange={(v) => f.set("loyalty.stamp_goal", v)}
          min={LIMITS.stampsPerCard.min}
          max={LIMITS.stampsPerCard.max}
          fallback={LEGACY.stampsPerCard}
          disabled={lock("loyalty.stamp_goal")}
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

      <div className="settings-subhead">Davet ödülü</div>
      <div className="loyalty-nums">
        <NumBox
          label="Davet ödülü (yaprak)"
          hint={`Davet edilen İLK KAHVESİNİ aldığında iki tarafa da verilir (${LIMITS.referralStamps.min} = kapalı)`}
          value={d["referral.reward_stamps"]}
          onChange={(v) => f.set("referral.reward_stamps", v)}
          min={LIMITS.referralStamps.min}
          max={LIMITS.referralStamps.max}
          fallback={LEGACY.referralStamps}
          disabled={lock("referral.reward_stamps")}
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
        <b>{loyaltySummary(goal, 1)}</b>
      </div>

      <div className="settings-subhead">Kasa QR sınırları</div>
      <div className="loyalty-nums">
        <NumBox
          label="Tek okutmada en fazla yaprak"
          hint={`Kasada “kahve adedi” üst sınırı (${range(LIMITS.maxStampsPerQr)})`}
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
        label="Kahve hediye etme"
        desc="Müşteri ücretsiz kahvesini üye numarasıyla bir arkadaşının kartına gönderebilir"
        checked={d["gift.enabled"] !== false}
        onChange={(v) => f.set("gift.enabled", v)}
        disabled={lock("gift.enabled")}
      />

      <p className="hint" style={{ borderLeft: "3px solid var(--accent)", paddingLeft: 10 }}>
        <b>Mevcut yapraklar dönüştürülmez.</b> Yaprak sayısını değiştirirseniz müşterilerin kartındaki yapraklar olduğu
        gibi kalır; yeni kural bir sonraki okutmadan itibaren uygulanır.
      </p>

      {goal !== savedGoal && (
        <div className="loyalty-warn">
          <b>
            Kart {savedGoal} → {goal} yaprağa değişecek.
          </b>{" "}
          {goal < savedGoal
            ? `Kartında ${goal} veya daha fazla yaprağı olan müşterilerin kartı bir sonraki okutmada dolar ve ücretsiz kahveye çevrilir.`
            : `Kartı ${savedGoal - 1} yaprakta olan müşteri artık ${goal - savedGoal + 1} yaprak daha toplamalı.`}
        </div>
      )}
    </section>
  );
}

const BIRTHDAY_FIELDS = [
  { key: "loyalty.birthday_notification", def: LEGACY.birthdayNotification, is_public: false, description: "Doğum günü kutlama bildirimi" },
];

export function BirthdaySection() {
  const f = useSettingsForm(BIRTHDAY_FIELDS);
  if (f.loading || f.error) return <LoadState form={f} height={300} />;
  const on = f.draft["loyalty.birthday_notification"] !== false;

  return (
    <section className="content-card">
      <div className="content-head">
        <h2>Doğum Günü</h2>
        <div className="content-actions">{f.canEdit && <SaveButton saving={f.saving} onClick={() => f.save("Doğum günü bildirimi")} />}</div>
      </div>

      <p className="hint">
        <b>Açıkken</b> doğum günü olan üyelere sabah tek bir kutlama bildirimi gider ve kasada üye numarasıyla doğum
        günü ikramı sorulur. <b>Kapalıyken</b> bildirim gönderilmez.
      </p>
      {!f.canEdit && <ReadOnlyNote keys={BIRTHDAY_FIELDS.map((x) => x.key)} />}

      <ToggleRow
        label="Doğum günü bildirimi"
        desc="Doğum gününde sabah bir kutlama bildirimi"
        checked={on}
        onChange={(v) => f.set("loyalty.birthday_notification", v)}
        disabled={!f.editable("loyalty.birthday_notification") || f.saving}
      />

      <div className="loyalty-compare">
        <div className={"loyalty-card" + (on ? "" : " active")}>
          <div className="lc-head">Kapalı {on ? "" : "· ŞU AN AKTİF"}</div>
          <ul>
            <li>Bildirim gönderilmez</li>
            <li>Uygulamada kutlama mesajı çıkmaz</li>
          </ul>
        </div>
        <div className={"loyalty-card" + (on ? " active" : "")}>
          <div className="lc-head">Açık {on ? "· ŞU AN AKTİF" : ""}</div>
          <ul>
            <li>Sabah doğum günü bildirimi</li>
            <li>Yılda bir kez, yalnız doğum gününde</li>
            <li>Kasada üye numarasıyla ikram</li>
          </ul>
        </div>
      </div>

      <div className="loyalty-warn">
        <b>Not:</b> Doğum tarihi girmemiş üyeler bildirim almaz. Bildirim “Bugün Serenity&apos;ye uğra; doğum günü
        ikramın bizden” der — açmadan önce <b>personelin</b> ikramdan haberdar olduğundan emin olun.
        <br />
        <br />
        Değişiklik <b>anında</b> geçerli olur; uygulamanın güncellenmesi gerekmez.
      </div>
    </section>
  );
}

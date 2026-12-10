import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { supabase } from "../lib/supabase";
import { fetchPanelAccess } from "../lib/panelAccess";

export default function Login({ onSuccess }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null); // { text, kind }

  async function submit(e) {
    e?.preventDefault?.();
    if (!email.trim() || !password) {
      setMsg({ text: "E-posta ve şifre gerekli.", kind: "err" });
      return;
    }
    setBusy(true);
    setMsg({ text: "Giriş yapılıyor…", kind: "" });
    try {
      const res = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
      if (res.error) {
        const m = res.error.message || "";
        const code = res.error.code || "";
        throw new Error(
          code === "invalid_credentials" || /invalid login credentials/i.test(m)
            ? "E-posta veya şifre hatalı."
            : /rate|too many/i.test(m)
              ? "Çok fazla deneme yapıldı. Birkaç dakika sonra tekrar dene."
              : /fetch|network/i.test(m)
                ? "Sunucuya ulaşılamadı. İnternet bağlantını kontrol et."
                : /api ?key/i.test(m)
                  ? "Panel yapılandırması hatalı: VITE_SUPABASE_ANON_KEY geçersiz ya da başka bir projeye ait. Cloudflare Build değişkenlerini kontrol et."
                  : /not confirmed/i.test(m)
                    ? "Bu hesabın e-postası doğrulanmamış."
                    : `Giriş yapılamadı: ${m || "bilinmeyen hata"}`,
        );
      }
      if (!(await fetchPanelAccess())) {
        await supabase.auth.signOut({ scope: "local" });
        throw new Error("Bu hesabın panel yetkisi yok. Yöneticinden yetki iste.");
      }
      onSuccess?.();
    } catch (err) {
      setMsg({ text: err.message, kind: "err" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-wrap">
      <form className="login" onSubmit={submit} noValidate>
        <img className="login-logo" src={`${import.meta.env.BASE_URL}logo.png`} alt="Serenity Cafe" />
        <h1>Yönetim Paneli</h1>
        <p className="sub">Serenity Cafe panel hesabınla giriş yap.</p>
        <label htmlFor="email">E-posta</label>
        <input
          id="email"
          type="email"
          autoComplete="username"
          inputMode="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <label htmlFor="password">Şifre</label>
        <div className="pw-wrap">
          <input
            id="password"
            type={show ? "text" : "password"}
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <button type="button" className="pw-toggle" onClick={() => setShow((v) => !v)} aria-label={show ? "Şifreyi gizle" : "Şifreyi göster"}>
            {show ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>
        <button className="btn" type="submit" disabled={busy}>
          {busy ? "Giriş yapılıyor…" : "Giriş Yap"}
        </button>
        <div className={"status " + (msg?.kind || "")} role="status" aria-live="polite">
          {msg?.text}
        </div>
        <p className="login-foot">Harbiye · Defne / Hatay</p>
      </form>
    </div>
  );
}

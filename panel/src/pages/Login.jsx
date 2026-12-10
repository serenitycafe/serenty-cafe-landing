import { useState } from "react";
import { Eye, EyeOff, Lock, LogIn, Mail } from "lucide-react";
import { supabase } from "../lib/supabase";
import { fetchPanelAccess } from "../lib/panelAccess";

const BASE = import.meta.env.BASE_URL;

export default function Login({ onSuccess }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null); // { text, kind }

  async function submit(e) {
    e?.preventDefault?.();
    if (!email.trim() || !password) {
      setMsg({ text: "E-posta ve şifre gerekli", kind: "err" });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const res = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (res.error) throw new Error("E-posta veya şifre hatalı");
      let access;
      try {
        access = await fetchPanelAccess({ throwOnError: true });
      } catch (err) {
        await supabase.auth.signOut({ scope: "local" });
        console.error("my_panel_access", err);
        throw new Error(
          err.code === "42501"
            ? "Sunucu yetki kontrolüne izin vermiyor (my_panel_access). Yöneticiye bildir."
            : "Yetki kontrol edilemedi: " + err.message,
        );
      }
      if (!access) {
        // "local": yetkisiz hesabın telefonundaki oturumunu da düşürmesin
        await supabase.auth.signOut({ scope: "local" });
        throw new Error("Bu hesabın panel yetkisi yok");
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
      <aside className="login-hero" style={{ backgroundImage: `url(${BASE}login-bg.webp)` }}>
        <div className="login-hero-shade" />
        <div className="login-hero-top">
          <img src={`${BASE}logo-sm.png`} alt="" className="login-hero-logo" />
          <span>Serenity Cafe</span>
        </div>
        <div className="login-hero-copy">
          <h2>Her fincanı, her misafiri tek yerden yönet.</h2>
          <p>QR ile yaprak, kampanyalar, bildirimler ve analiz — Serenity yönetim paneli.</p>
        </div>
      </aside>

      <main className="login-side">
        <form className="login" onSubmit={submit} noValidate>
          <img src={`${BASE}logo-sm.png`} alt="Serenity Cafe" className="login-logo" />
          <h1>Tekrar hoş geldin</h1>
          <p className="sub">Yönetim paneline panel hesabınla giriş yap.</p>

          <label htmlFor="email">E-posta</label>
          <div className="login-field">
            <Mail size={17} aria-hidden="true" />
            <input
              id="email"
              type="email"
              inputMode="email"
              autoComplete="username"
              placeholder="ornek@serenitycafe.com"
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <label htmlFor="password">Şifre</label>
          <div className="login-field">
            <Lock size={17} aria-hidden="true" />
            <input
              id="password"
              type={showPw ? "text" : "password"}
              autoComplete="current-password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button
              type="button"
              className="login-eye"
              onClick={() => setShowPw((v) => !v)}
              aria-label={showPw ? "Şifreyi gizle" : "Şifreyi göster"}
            >
              {showPw ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </div>

          <button className="btn login-btn" type="submit" disabled={busy}>
            {busy ? <span className="login-spin" aria-hidden="true" /> : <LogIn size={18} aria-hidden="true" />}
            {busy ? "Giriş yapılıyor…" : "Giriş Yap"}
          </button>

          <div className={"status " + (msg?.kind || "")} role="status" aria-live="polite">
            {msg?.text}
          </div>

          <p className="login-foot">Hesabın yoksa veya şifreni unuttuysan panel yöneticisiyle iletişime geç.</p>
        </form>
      </main>
    </div>
  );
}

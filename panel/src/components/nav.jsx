import { lazy } from "react";
import {
  BarChart3, FerrisWheel, Gamepad2, Heart, LayoutTemplate, MessageSquare, QrCode, Scale, Send, Settings, Trophy, Users,
} from "lucide-react";
import { can } from "../lib/panelAccess";

// =============================================================================
// Menü ve sekmeli sayfalar — Koordinat panelinin düzeni (OPERASYON / İÇERİK /
// MÜŞTERİLER / ÖZEL / SİSTEM). Yetki anahtarları veritabanındaki panel_modules()
// ile aynıdır; bir sayfadaki her sekme kendi modülünün yetkisine bakar.
// =============================================================================

const QRScreen = lazy(() => import("../pages/QRScreen.jsx"));
const Activity = lazy(() => import("../pages/ActivityPanel.jsx"));
const Campaigns = lazy(() => import("../pages/CampaignsPanel.jsx"));
const Content = lazy(() => import("../pages/ContentPanel.jsx"));
const MenuPanel = lazy(() => import("../pages/MenuPanel.jsx"));
const Dashboard = lazy(() => import("../pages/Dashboard.jsx"));
const Analytics = lazy(() => import("../pages/AnalyticsPanel.jsx"));
const PanelUsers = lazy(() => import("../pages/PanelUsersPanel.jsx"));
const Audit = lazy(() => import("../pages/AuditPanel.jsx"));
const Advanced = lazy(() => import("../pages/SettingsPanel.jsx"));
const Appearance = lazy(() => import("../pages/SettingsTabs.jsx").then((m) => ({ default: m.AppearanceSettings })));
const LoyaltySettings = lazy(() => import("../pages/SettingsTabs.jsx").then((m) => ({ default: m.LoyaltySettings })));
const VersionSettings = lazy(() => import("../pages/SettingsTabs.jsx").then((m) => ({ default: m.VersionSettings })));
const SiteSettings = lazy(() => import("../pages/SettingsTabs.jsx").then((m) => ({ default: m.SiteSettings })));

const canAny = (access, mods, edit) => mods.some((m) => can(access, m, edit));

/** Sekmeli sayfalar. Rota yolu = sekme yolu; ilk sekme sayfanın kök adresidir. */
export const HUBS = {
  kasa: {
    base: "/kasa",
    title: "QR Ekranı",
    sub: "Kasada QR üret, üye numarasıyla yaprak ekle, ücretsiz kahve ve kupon kullandır.",
    tabs: [
      { key: "qr", path: "/kasa", label: "Kasa QR", module: "qr", el: <QRScreen /> },
      { key: "activity", path: "/kasa/hareketler", label: "Kasa hareketleri", module: "activity", el: <Activity /> },
    ],
  },
  icerik: {
    base: "/icerik",
    title: "Anasayfa İçeriği",
    sub: "Uygulamanın ana sayfasında görünen her şey: fırsatlar ve kampanyalar, Serenity Journal, hikâyeler ve menü.",
    tabs: [
      { key: "campaigns", path: "/icerik", label: "Fırsatlar & Kampanyalar", module: "campaigns", el: <Campaigns /> },
      { key: "journal", path: "/icerik/journal", label: "Journal", module: "content", el: <Content section="posts" /> },
      { key: "stories", path: "/icerik/hikayeler", label: "Hikâyeler", module: "content", el: <Content section="stories" /> },
      { key: "menu", path: "/icerik/menu", label: "Ürünler / Menü", module: "menu", el: <MenuPanel /> },
    ],
  },
  analiz: {
    base: "/analiz",
    title: "Analiz",
    sub: "Günün özeti ve dönemsel raporlar.",
    tabs: [
      { key: "dashboard", path: "/analiz", label: "Gösterge", module: "dashboard", el: <Dashboard /> },
      { key: "reports", path: "/analiz/raporlar", label: "Raporlar", module: "analytics", el: <Analytics /> },
    ],
  },
  ayarlar: {
    base: "/ayarlar",
    title: "Ayarlar",
    sub: "Panel görünümü, sadakat kuralları, uygulama sürümü, web sitesi bilgileri ve panel erişimi.",
    tabs: [
      { key: "look", path: "/ayarlar/gorunum", label: "Görünüm", el: <Appearance /> },
      { key: "loyalty", path: "/ayarlar/sadakat", label: "Sadakat & Kampanya", module: "loyalty", el: <LoyaltySettings /> },
      { key: "version", path: "/ayarlar/surum", label: "Sürüm", module: "settings", el: <VersionSettings /> },
      {
        key: "site",
        path: "/ayarlar/sirket",
        label: "Şirket & Site",
        anyOf: ["content", "settings"],
        writeIf: (a) => canAny(a, ["content", "settings"], true),
        module: "content",
        el: <SiteSettings />,
      },
      { key: "users", path: "/ayarlar/panel-kullanicilari", label: "Panel Kullanıcıları", adminOnly: true, el: <PanelUsers /> },
      { key: "audit", path: "/ayarlar/denetim", label: "Denetim Kaydı", module: "audit", el: <Audit /> },
      { key: "advanced", path: "/ayarlar/gelismis", label: "Gelişmiş", module: "settings", el: <Advanced /> },
    ],
  },
};

// Menü. hub: HUBS anahtarı (sekmelerinden biri görünürse menüde çıkar);
// module / adminOnly: tek sayfa. badge: bekleyen iş sayacı.
export const NAV_GROUPS = [
  {
    title: "Operasyon",
    items: [{ to: "/kasa", hub: "kasa", label: "QR Ekranı", icon: QrCode }],
  },
  {
    title: "İçerik",
    items: [
      { to: "/icerik", hub: "icerik", label: "Anasayfa İçeriği", icon: LayoutTemplate },
      { to: "/gorus", module: "feedback", label: "Öneri & Şikayet", icon: MessageSquare, badge: "feedback" },
      { to: "/bildirimler", module: "notifications", label: "Bildirim Gönder", icon: Send },
    ],
  },
  {
    title: "Müşteriler",
    items: [
      { to: "/kahve-dostlari", module: "customers", label: "Kahve Dostları", icon: Heart },
      { to: "/kullanicilar", module: "customers", label: "Kullanıcılar", icon: Users },
      { to: "/seviyeler", module: "loyalty", label: "Seviyeler & Rozetler", icon: Trophy },
      { to: "/analiz", hub: "analiz", label: "Analiz", icon: BarChart3 },
    ],
  },
  {
    title: "Özel",
    items: [
      { to: "/cark", module: "wheel", label: "Günün Çarkı", icon: FerrisWheel },
      { to: "/oyunlar", module: "games", label: "Oyunlar", icon: Gamepad2 },
    ],
  },
  {
    title: "Sistem",
    items: [
      { to: "/ayarlar", hub: "ayarlar", label: "Ayarlar", icon: Settings },
      { to: "/yasal", module: "legal", label: "Yasal", icon: Scale },
    ],
  },
];

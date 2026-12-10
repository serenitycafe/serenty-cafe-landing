// Uygulamaya gömülü görsellerin anahtarları (serentycafe-app/src/data/photos.js ile aynı).
// Veritabanında image_url boşsa image_key kullanılır; panel önizlemesi için bu görsellerin
// küçültülmüş kopyaları public/app-images altındadır.
const GROUPS = [
  { prefix: "p", count: 20, label: "Ürün" },
  { prefix: "o", count: 4, label: "Fırsat" },
  { prefix: "s", count: 5, label: "Hikâye" },
  { prefix: "b", count: 4, label: "Journal" },
];

export const APP_IMAGES = {};
export const IMAGE_GROUPS = GROUPS.map((g) => ({
  label: g.label,
  keys: Array.from({ length: g.count }, (_, i) => {
    const k = `${g.prefix}${i + 1}`;
    APP_IMAGES[k] = `${import.meta.env.BASE_URL}app-images/${k}.webp`;
    return k;
  }),
}));

export const IMAGE_KEYS = Object.keys(APP_IMAGES);

/** Kayıt için gösterilecek görsel: image_url ?? image_key eşlemesi. */
export function imageSrc(row, urlField = "image_url", keyField = "image_key") {
  if (!row) return null;
  if (row[urlField]) return row[urlField];
  const k = row[keyField];
  return (k && APP_IMAGES[k]) || null;
}

// Sidebar rozet sayaçlarını hemen tazelemek için olay adı. Bir panel bekleyen
// işi kapattığında (başvuru onay/ret, sohbet okundu) çağırır; yoksa rozet
// bir sonraki rota değişimine ya da dakikalık tazelemeye kadar eski kalırdı.
export const NAV_BADGES_REFRESH = "nav-badges:refresh";

export function refreshNavBadges() {
  window.dispatchEvent(new Event(NAV_BADGES_REFRESH));
}

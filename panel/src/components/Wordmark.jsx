/** "Serenity" (Playfair) + aralıklı "CAFE" — logodaki kilit düzenin sade hali. */
export default function Wordmark({ small, className = "" }) {
  return (
    <span className={"wordmark" + (small ? " sm" : "") + (className ? " " + className : "")} role="img" aria-label="Serenity Cafe">
      <span className="wm-name" aria-hidden="true">Serenity</span>
      <span className="wm-cafe" aria-hidden="true">
        <i />
        CAFE
        <i />
      </span>
    </span>
  );
}

import { IBM_Plex_Mono, Instrument_Sans } from "next/font/google";
import Link from "next/link";
import dynamic from "next/dynamic";

const Cashback = dynamic(
  () => import("@/components/Cashback").then((m) => m.Cashback),
  { ssr: false, loading: () => null }
);

const Reconocimientos = dynamic(
  () => import("@/components/Reconocimientos").then((m) => m.Reconocimientos),
  { ssr: false, loading: () => null }
);

const MerchantCashout = dynamic(
  () => import("@/components/MerchantCashout").then((m) => m.MerchantCashout),
  { ssr: false, loading: () => null }
);

const sans = Instrument_Sans({ subsets: ["latin"], weight: ["400", "600", "700"] });
const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "600"] });

const fg = "#e9ecf3";
const fgMuted = "rgba(233,236,243,0.58)";
const border = "#2a2340";
const accent = "#14F195";

export default function MerchantPage() {
  return (
    <main
      className={sans.className}
      style={{
        minHeight: "100vh",
        maxWidth: 640,
        margin: "0 auto",
        padding: "56px 28px 80px",
      }}
    >
      <Link
        href="/"
        className={mono.className}
        style={{ fontSize: 12, color: fgMuted, textDecoration: "none" }}
      >
        ← Cashout
      </Link>

      <h1
        style={{
          margin: "24px 0 12px",
          fontSize: "clamp(1.75rem, 4vw, 2.25rem)",
          fontWeight: 700,
          color: fg,
        }}
      >
        Comercio — <span style={{ color: accent }}>Cashout</span>
      </h1>

      <p style={{ margin: "0 0 32px", fontSize: 16, lineHeight: 1.55, color: fgMuted }}>
        Escanea el QR del receptor o pega la PDA. Firma{" "}
        <code style={{ color: accent, fontFamily: mono.style.fontFamily, fontSize: 13 }}>
          validate_cashout
        </code>{" "}
        — recibes 99.75%, 0.25% al tesoro del protocolo.
      </p>

      <div
        style={{
          padding: "24px",
          border: `1px solid ${border}`,
          borderRadius: 12,
          background: "#151223",
        }}
      >
        <MerchantCashout />
      </div>

      <h2
        id="cashback"
        style={{ margin: "40px 0 8px", fontSize: 20, fontWeight: 700, color: fg }}
      >
        Cashback del comercio
      </h2>
      <p style={{ margin: "0 0 20px", fontSize: 14, lineHeight: 1.55, color: fgMuted }}>
        Token-2022 propio del comercio. En cada cobro, el receptor recibe un porcentaje del monto como
        cashback, en la misma transacción que{" "}
        <code style={{ color: accent, fontFamily: mono.style.fontFamily, fontSize: 13 }}>validate_cashout</code>.
      </p>
      <div
        style={{
          padding: "24px",
          border: `1px solid ${border}`,
          borderRadius: 12,
          background: "#151223",
        }}
      >
        <Cashback />
      </div>

      <h2
        id="reconocimientos"
        style={{ margin: "40px 0 8px", fontSize: 20, fontWeight: 700, color: fg }}
      >
        Reconocimientos del comercio
      </h2>
      <p style={{ margin: "0 0 20px", fontSize: 14, lineHeight: 1.55, color: fgMuted }}>
        NFTs con Metaplex Core. Cada cobro emite un comprobante para el receptor en la misma transacción, y los
        cobros 1, 3 y 5 de cada receptor son reconocimientos.
      </p>
      <div
        style={{
          padding: "24px",
          border: `1px solid ${border}`,
          borderRadius: 12,
          background: "#151223",
        }}
      >
        <Reconocimientos />
      </div>
    </main>
  );
}

"use client";

/**
 * Reconocimientos — comprobantes NFT del comercio (día 3: NFTs con Metaplex Core).
 *
 * - Crea la colección Core "Reconocimientos <comercio>" con la URI de metadata
 *   (o usa una colección existente de la que el comercio sea autoridad).
 * - En cada cobro, MerchantCashout agrega un comprobante Core a la misma
 *   transacción; los cobros 1, 3 y 5 de cada receptor son "Reconocimiento N cobros".
 * - Consulta los comprobantes de cualquier receptor (sin firma).
 */

import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { useEffect, useState } from "react";

import { HITOS, URI_POR_DEFECTO, deOwner, proximoHito, type Emitido } from "@/lib/certificados";
import { friendlyError } from "@/lib/errors";
import {
  crearColeccion,
  guardarConfig,
  leerComprobantes,
  leerConfig,
  type ConfigReconocimientos,
} from "@/lib/reconocimientos";

const accent = "#14F195";
const purple = "#AB6BFF";
const surface = "#151223";
const border = "#2a2340";
const fg = "#e9ecf3";
const fgMuted = "rgba(233,236,243,0.58)";
const errorColor = "#ff6b6b";
const mono = "ui-monospace, monospace";

const explorerTx = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
const coreAsset = (a: string) => `https://core.metaplex.com/explorer/${a}?env=devnet`;

export function Reconocimientos() {
  const { connection } = useConnection();
  const { publicKey, sendTransaction, connected } = useWallet();

  const [config, setConfig] = useState<ConfigReconocimientos | null>(null);
  const [nombreComercio, setNombreComercio] = useState("Cashout");
  const [uri, setUri] = useState(URI_POR_DEFECTO);
  const [coleccionExistente, setColeccionExistente] = useState("");
  const [consulta, setConsulta] = useState("");
  const [resultado, setResultado] = useState<Emitido[] | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<{ texto: string; sig?: string } | null>(null);

  useEffect(() => {
    setConfig(publicKey ? leerConfig(publicKey) : null);
  }, [publicKey]);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    setOk(null);
    try {
      await fn();
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(null);
    }
  };

  const crear = () =>
    run("crear", async () => {
      if (!publicKey) return;
      const r = await crearColeccion({ connection, sendTransaction, comercio: publicKey, nombreComercio, uri });
      const c = { coleccion: r.coleccion, uri: r.uri };
      guardarConfig(publicKey, c);
      setConfig(c);
      setOk({ texto: `Colección creada: ${r.coleccion}`, sig: r.signature });
    });

  const usarExistente = () =>
    run("existente", async () => {
      if (!publicKey) return;
      const coleccion = new PublicKey(coleccionExistente.trim()).toBase58();
      const c = { coleccion, uri: uri.trim() || URI_POR_DEFECTO };
      guardarConfig(publicKey, c);
      setConfig(c);
      setOk({ texto: "Colección configurada (debes ser su autoridad para emitir)" });
    });

  const olvidar = () => {
    if (!publicKey) return;
    guardarConfig(publicKey, null);
    setConfig(null);
    setResultado(null);
    setTotal(null);
  };

  const consultar = () =>
    run("consultar", async () => {
      if (!config) throw new Error("Primero crea o configura la colección");
      const todos = await leerComprobantes(connection, config.coleccion);
      setTotal(todos.length);
      const wallet = consulta.trim() ? new PublicKey(consulta.trim()).toBase58() : null;
      const lista = wallet ? deOwner(wallet, todos) : todos;
      setResultado(lista.sort((a, b) => a.cobro - b.cobro));
    });

  if (!connected || !publicKey) {
    return <p style={{ margin: 0, fontSize: 13, color: fgMuted, fontFamily: mono }}>Conecta la wallet del comercio.</p>;
  }

  const cobrosReceptor = consulta.trim() && resultado ? resultado.length : null;
  const siguiente = cobrosReceptor !== null ? proximoHito(cobrosReceptor) : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {config ? (
        <div style={box}>
          <span style={label}>Colección configurada</span>
          <a href={coreAsset(config.coleccion)} target="_blank" rel="noreferrer" style={{ color: accent, fontFamily: mono, fontSize: 12, wordBreak: "break-all" }}>
            {config.coleccion} ↗
          </a>
          <span style={{ color: fgMuted, fontFamily: mono, fontSize: 12, wordBreak: "break-all" }}>Metadata: {config.uri}</span>
          <span style={{ color: fgMuted, fontFamily: mono, fontSize: 12 }}>
            Cada cobro emite un comprobante en la misma transacción. Hitos: {HITOS.join(", ")} cobros.
          </span>
          <button style={{ ...btn(false), background: "transparent", color: fgMuted, border: `1px solid ${border}` }} onClick={olvidar}>
            Usar otra colección
          </button>
        </div>
      ) : (
        <div style={box}>
          <span style={label}>1 · Crear colección (Metaplex Core)</span>
          <input style={input} value={nombreComercio} onChange={(e) => setNombreComercio(e.target.value)} placeholder="Nombre del comercio" />
          <input style={input} value={uri} onChange={(e) => setUri(e.target.value)} placeholder="URL pública de metadata.json" />
          <span style={{ color: fgMuted, fontSize: 12, fontFamily: mono }}>
            Se llamará “Reconocimientos {nombreComercio.trim() || "…"}”. La URL debe ser pública (raw de GitHub).
          </span>
          <button style={btn(busy === "crear")} disabled={!!busy} onClick={crear}>
            {busy === "crear" ? "Firmando…" : "Crear colección"}
          </button>
          <span style={{ ...label, marginTop: 8 }}>o usar una colección existente</span>
          <input style={input} value={coleccionExistente} onChange={(e) => setColeccionExistente(e.target.value)} placeholder="Dirección de la colección" />
          <button style={btn(busy === "existente")} disabled={!!busy || !coleccionExistente.trim()} onClick={usarExistente}>
            Usar esta colección
          </button>
        </div>
      )}

      <div style={box}>
        <span style={label}>2 · Consultar comprobantes (sin firma)</span>
        <div style={{ display: "flex", gap: 8 }}>
          <input style={{ ...input, flex: 1 }} value={consulta} onChange={(e) => setConsulta(e.target.value)} placeholder="Wallet del receptor (vacío = todos)" />
          <button style={btn(busy === "consultar")} disabled={!!busy || !config} onClick={consultar}>
            {busy === "consultar" ? "Leyendo…" : "Consultar"}
          </button>
        </div>
        {resultado && (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{ color: fgMuted, fontFamily: mono, fontSize: 12 }}>
              {cobrosReceptor !== null
                ? `${cobrosReceptor} cobro(s) de esta wallet · ${siguiente ? `próximo reconocimiento en el cobro ${siguiente}` : "ya alcanzó todos los hitos"}`
                : `${total} comprobante(s) en la colección`}
            </span>
            {resultado.map((e) => (
              <a key={e.direccion} href={coreAsset(e.direccion)} target="_blank" rel="noreferrer" style={{ color: e.hito ? accent : fg, fontFamily: mono, fontSize: 12 }}>
                {e.hito ? "🏅" : "🧾"} Cobro #{e.cobro} · reserva {e.reserva.slice(0, 4)}…{e.reserva.slice(-4)} · {e.direccion.slice(0, 4)}…{e.direccion.slice(-4)} ↗
              </a>
            ))}
          </div>
        )}
      </div>

      {ok && (
        <p style={{ margin: 0, fontSize: 13, color: accent, fontFamily: mono, wordBreak: "break-all" }}>
          ✓ {ok.texto}{" "}
          {ok.sig && (
            <a href={explorerTx(ok.sig)} target="_blank" rel="noreferrer" style={{ color: purple }}>
              ver en Explorer ↗
            </a>
          )}
        </p>
      )}
      {error && <p style={{ margin: 0, fontSize: 13, color: errorColor, fontFamily: mono }}>✕ {error}</p>}
    </div>
  );
}

const box: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 8,
  padding: 14,
  border: `1px solid ${border}`,
  borderRadius: 8,
  background: surface,
};
const label: React.CSSProperties = {
  fontSize: 11,
  color: accent,
  fontFamily: mono,
  letterSpacing: "0.1em",
  textTransform: "uppercase",
};
const input: React.CSSProperties = {
  padding: "8px 10px",
  fontSize: 13,
  fontFamily: mono,
  color: fg,
  background: "#0c0a14",
  border: `1px solid ${border}`,
  borderRadius: 6,
};
function btn(active: boolean): React.CSSProperties {
  return {
    padding: "8px 12px",
    fontSize: 13,
    fontFamily: mono,
    fontWeight: 600,
    color: "#0c0a14",
    background: active ? "rgba(20,241,149,0.6)" : "linear-gradient(90deg, #9945FF 0%, #14F195 100%)",
    border: "none",
    borderRadius: 6,
    cursor: "pointer",
  };
}

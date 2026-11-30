"use client";

/**
 * Cashback — programa de lealtad del comercio (día 2: Tokens SPL y Token Extensions).
 *
 * - Crea el token de cashback (Token-2022 con MetadataPointer, TokenMetadata
 *   y PermanentDelegate, 2 decimales) y emite 1,000,000 de reserva al comercio.
 * - O usa un mint existente (no se validan sus autoridades ni decimales).
 * - Ajusta el porcentaje de cashback que se paga en cada cobro.
 * - Consulta el saldo de cashback de cualquier wallet (sin firma).
 * - Recupera cashback de una wallet como permanent delegate.
 */

import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { useCallback, useEffect, useState } from "react";

import { RESERVA_INICIAL, aTokens } from "@/lib/cashback";
import { friendlyError } from "@/lib/errors";
import {
  crearTokenCashback,
  guardarConfig,
  leerConfig,
  recuperarCashback,
  saldoCashback,
  type ConfigCashback,
} from "@/lib/lealtad";

const accent = "#14F195";
const purple = "#AB6BFF";
const surface = "#151223";
const border = "#2a2340";
const fg = "#e9ecf3";
const fgMuted = "rgba(233,236,243,0.58)";
const errorColor = "#ff6b6b";
const mono = "ui-monospace, monospace";

const explorerTx = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
const explorerAddr = (a: string) => `https://explorer.solana.com/address/${a}?cluster=devnet`;

export function Cashback() {
  const { connection } = useConnection();
  const { publicKey, sendTransaction, connected } = useWallet();

  const [config, setConfig] = useState<ConfigCashback | null>(null);
  const [nombre, setNombre] = useState("Cashback Cashout");
  const [simbolo, setSimbolo] = useState("CSHB");
  const [mintExistente, setMintExistente] = useState("");
  const [porcentaje, setPorcentaje] = useState("1");
  const [consulta, setConsulta] = useState("");
  const [saldo, setSaldo] = useState<string | null>(null);
  const [reserva, setReserva] = useState<string | null>(null);
  const [recuperarDe, setRecuperarDe] = useState("");
  const [recuperarCant, setRecuperarCant] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<{ texto: string; sig?: string } | null>(null);

  const refrescarReserva = useCallback(
    async (c: ConfigCashback | null) => {
      if (!publicKey || !c) return setReserva(null);
      const s = await saldoCashback(connection, new PublicKey(c.mint), publicKey);
      setReserva(aTokens(s));
    },
    [connection, publicKey]
  );

  useEffect(() => {
    if (!publicKey) return setConfig(null);
    const c = leerConfig(publicKey);
    setConfig(c);
    if (c) setPorcentaje(String(c.porcentaje));
    void refrescarReserva(c);
  }, [publicKey, refrescarReserva]);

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
      const { mint, signature } = await crearTokenCashback({
        connection,
        sendTransaction,
        comercio: publicKey,
        nombre,
        simbolo,
      });
      const c: ConfigCashback = {
        mint: mint.toBase58(),
        porcentaje: Number(porcentaje) || 1,
        nombre: nombre.trim(),
        simbolo: simbolo.trim().toUpperCase(),
      };
      guardarConfig(publicKey, c);
      setConfig(c);
      await refrescarReserva(c);
      setOk({ texto: `Token ${c.simbolo} creado con ${RESERVA_INICIAL.toLocaleString()} de reserva`, sig: signature });
    });

  const usarExistente = () =>
    run("existente", async () => {
      if (!publicKey) return;
      const mint = new PublicKey(mintExistente.trim());
      const c: ConfigCashback = { mint: mint.toBase58(), porcentaje: Number(porcentaje) || 1 };
      guardarConfig(publicKey, c);
      setConfig(c);
      await refrescarReserva(c);
      setOk({ texto: "Mint configurado (no se validaron sus autoridades ni decimales)" });
    });

  const guardarPorcentaje = () =>
    run("porcentaje", async () => {
      if (!publicKey || !config) return;
      const p = Number(porcentaje);
      if (!Number.isFinite(p) || p < 0 || p > 100) throw new Error("El porcentaje debe estar entre 0 y 100");
      const c = { ...config, porcentaje: p };
      guardarConfig(publicKey, c);
      setConfig(c);
      setOk({ texto: `Cashback actualizado a ${p}% por cobro` });
    });

  const consultar = () =>
    run("consultar", async () => {
      if (!config) throw new Error("Primero configura el token de cashback");
      const owner = new PublicKey(consulta.trim());
      const s = await saldoCashback(connection, new PublicKey(config.mint), owner);
      setSaldo(`${aTokens(s)} ${config.simbolo ?? ""}`.trim());
    });

  const recuperar = () =>
    run("recuperar", async () => {
      if (!publicKey || !config) throw new Error("Primero configura el token de cashback");
      const { signature, cantidad } = await recuperarCashback({
        connection,
        sendTransaction,
        comercio: publicKey,
        config,
        beneficiario: new PublicKey(recuperarDe.trim()),
        cantidadTokens: recuperarCant ? Number(recuperarCant) : undefined,
      });
      await refrescarReserva(config);
      setOk({ texto: `Recuperados ${aTokens(cantidad)} ${config.simbolo ?? ""} a la reserva`, sig: signature });
    });

  if (!connected || !publicKey) {
    return <p style={{ margin: 0, fontSize: 13, color: fgMuted, fontFamily: mono }}>Conecta la wallet del comercio.</p>;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {config ? (
        <div style={box}>
          <span style={label}>Token de cashback configurado</span>
          <a href={explorerAddr(config.mint)} target="_blank" rel="noreferrer" style={{ color: accent, fontFamily: mono, fontSize: 12, wordBreak: "break-all" }}>
            {config.nombre ? `${config.nombre} (${config.simbolo}) · ` : ""}
            {config.mint} ↗
          </a>
          <span style={{ color: fgMuted, fontFamily: mono, fontSize: 12 }}>
            Reserva del comercio: {reserva ?? "…"} {config.simbolo ?? ""} · Cashback por cobro: {config.porcentaje}%
          </span>
        </div>
      ) : (
        <div style={box}>
          <span style={label}>1 · Crear token de cashback (Token-2022)</span>
          <input style={input} value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre" />
          <input style={input} value={simbolo} onChange={(e) => setSimbolo(e.target.value)} placeholder="Símbolo" />
          <span style={{ color: fgMuted, fontSize: 12, fontFamily: mono }}>
            2 decimales · {RESERVA_INICIAL.toLocaleString()} de reserva · MetadataPointer + TokenMetadata + PermanentDelegate
          </span>
          <button style={btn(busy === "crear")} disabled={!!busy} onClick={crear}>
            {busy === "crear" ? "Firmando…" : "Crear token y reserva"}
          </button>
          <span style={{ ...label, marginTop: 8 }}>o usar un mint existente (Token-2022, del que seas autoridad)</span>
          <input style={input} value={mintExistente} onChange={(e) => setMintExistente(e.target.value)} placeholder="Dirección del mint" />
          <button style={btn(busy === "existente")} disabled={!!busy || !mintExistente.trim()} onClick={usarExistente}>
            Usar este mint
          </button>
        </div>
      )}

      <div style={box}>
        <span style={label}>2 · Porcentaje de cashback por cobro</span>
        <div style={{ display: "flex", gap: 8 }}>
          <input style={{ ...input, flex: 1 }} type="number" min={0} max={100} step="0.1" value={porcentaje} onChange={(e) => setPorcentaje(e.target.value)} />
          <button style={btn(busy === "porcentaje")} disabled={!!busy || !config} onClick={guardarPorcentaje}>
            Guardar %
          </button>
        </div>
      </div>

      <div style={box}>
        <span style={label}>3 · Consultar saldo de cashback (sin firma)</span>
        <div style={{ display: "flex", gap: 8 }}>
          <input style={{ ...input, flex: 1 }} value={consulta} onChange={(e) => setConsulta(e.target.value)} placeholder="Wallet" />
          <button style={btn(busy === "consultar")} disabled={!!busy || !consulta.trim()} onClick={consultar}>
            Consultar
          </button>
        </div>
        {saldo && <span style={{ color: accent, fontFamily: mono, fontSize: 13 }}>Saldo: {saldo}</span>}
      </div>

      <div style={box}>
        <span style={label}>4 · Recuperar cashback (permanent delegate)</span>
        <input style={input} value={recuperarDe} onChange={(e) => setRecuperarDe(e.target.value)} placeholder="Wallet del beneficiario" />
        <input style={input} type="number" min={0} step="0.01" value={recuperarCant} onChange={(e) => setRecuperarCant(e.target.value)} placeholder="Cantidad (vacío = todo el saldo)" />
        <button style={btn(busy === "recuperar")} disabled={!!busy || !config || !recuperarDe.trim()} onClick={recuperar}>
          {busy === "recuperar" ? "Firmando…" : "Recuperar a la reserva"}
        </button>
        <span style={{ color: fgMuted, fontSize: 12, fontFamily: mono }}>
          El beneficiario no firma: el comercio actúa como permanent delegate del mint.
        </span>
      </div>

      {ok && (
        <p style={{ margin: 0, fontSize: 13, color: accent, fontFamily: mono }}>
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

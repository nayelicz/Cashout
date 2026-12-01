"use client";

/**
 * MerchantCashout — comercio liquida reserva vía Blink Action
 *
 * Flujo:
 *   1. Conectar wallet del comercio (whitelist on-chain)
 *   2. Pegar PDA de la reserva (QR del receptor o mensaje)
 *   3. POST /api/actions/cashout → firmar validate_cashout
 */

import { friendlyError } from "@/lib/errors";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey, Transaction } from "@solana/web3.js";
import { agregarCashbackAlCobro, leerConfig, leerReserva } from "@/lib/lealtad";
import {
  agregarComprobanteAlCobro,
  leerConfig as leerConfigReconocimientos,
} from "@/lib/reconocimientos";
import { useCallback, useState } from "react";
import { ConnectButton } from "./ConnectButton";

const accent = "#14F195";
const surface = "#151223";
const border = "#2a2340";
const fg = "#e9ecf3";
const fgMuted = "rgba(233,236,243,0.58)";
const errorColor = "#ff6b6b";

type Status = "idle" | "fetching" | "signing" | "confirming" | "done" | "error";

export function MerchantCashout() {
  const { connection } = useConnection();
  const { publicKey, sendTransaction, connected } = useWallet();

  const [pda, setPda] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [signature, setSignature] = useState<string | null>(null);
  const [beneficiario, setBeneficiario] = useState("");
  const [cashbackMsg, setCashbackMsg] = useState<string | null>(null);
  const [comprobanteMsg, setComprobanteMsg] = useState<{ texto: string; asset: string } | null>(null);

  const handleCashout = useCallback(async () => {
    if (!publicKey || !connected || !pda.trim()) return;

    setStatus("fetching");
    setError(null);
    setMessage(null);
    setSignature(null);
    setCashbackMsg(null);
    setComprobanteMsg(null);

    try {
      const res = await fetch(
        `/api/actions/cashout?pda=${encodeURIComponent(pda.trim())}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ account: publicKey.toBase58() }),
        }
      );

      const data = (await res.json()) as {
        transaction?: string;
        message?: string;
      };

      if (!res.ok) {
        throw new Error(data.message ?? `Error ${res.status}`);
      }

      if (!data.transaction) {
        throw new Error("La Action no devolvió transacción.");
      }

      setMessage(data.message ?? null);

      const tx = Transaction.from(Buffer.from(data.transaction, "base64"));

      // Día 2 · cashback: si el comercio configuró su token, el cashback va en
      // la MISMA transacción que validate_cashout (ambos ocurren o ninguno).
      const config = leerConfig(publicKey);
      let cashback: Awaited<ReturnType<typeof agregarCashbackAlCobro>> = null;
      if (beneficiario.trim() && !config) {
        throw new Error("Para dar cashback primero configura tu token en la sección Cashback.");
      }
      const configNft = leerConfigReconocimientos(publicKey);
      const reservaPda = new PublicKey(pda.trim());
      const reserva = config || configNft ? await leerReserva(connection, reservaPda) : null;
      if (config && reserva) {
        cashback = await agregarCashbackAlCobro({
          connection,
          tx,
          comercio: publicKey,
          config,
          reserva,
          beneficiario: beneficiario.trim() ? new PublicKey(beneficiario.trim()) : undefined,
        });
      }

      // Día 3 · reconocimientos: si el comercio tiene colección Core, el
      // comprobante del cobro también va en la MISMA transacción.
      let comprobante: Awaited<ReturnType<typeof agregarComprobanteAlCobro>> | null = null;
      if (configNft && reserva) {
        comprobante = await agregarComprobanteAlCobro({
          connection,
          tx,
          comercio: publicKey,
          config: configNft,
          reservaPda,
          receptor: reserva.receiver,
          owner: beneficiario.trim() ? new PublicKey(beneficiario.trim()) : undefined,
        });
      }

      setStatus("signing");
      const sig = await sendTransaction(tx, connection, {
        signers: comprobante ? [comprobante.firmante] : [],
      });

      setStatus("confirming");
      const { blockhash, lastValidBlockHeight } =
        await connection.getLatestBlockhash();
      const conf = await connection.confirmTransaction(
        { signature: sig, blockhash, lastValidBlockHeight },
        "confirmed"
      );
      if (conf.value.err) {
        throw new Error(`La transacción falló on-chain: ${JSON.stringify(conf.value.err)}`);
      }

      setSignature(sig);
      if (cashback) {
        const b = cashback.beneficiario.toBase58();
        setCashbackMsg(`Cashback: ${cashback.texto} → ${b.slice(0, 4)}…${b.slice(-4)}`);
      }
      if (comprobante) {
        const extra = comprobante.proximo ? ` · próximo reconocimiento en el cobro ${comprobante.proximo}` : "";
        setComprobanteMsg({ texto: `${comprobante.nombre}${extra}`, asset: comprobante.asset });
      }
      setStatus("done");
    } catch (err) {
      setStatus("error");
      setError(friendlyError(err));
    }
  }, [publicKey, connected, pda, beneficiario, connection, sendTransaction]);

  const statusLabel: Record<Status, string> = {
    idle: "Liquidar reserva",
    fetching: "Preparando transacción…",
    signing: "Firma en la wallet…",
    confirming: "Confirmando on-chain…",
    done: "✓ Cashout completado",
    error: "Reintentar",
  };

  const isLoading = ["fetching", "signing", "confirming"].includes(status);
  const isDone = status === "done";
  const canSubmit = connected && pda.trim().length > 0;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <p style={{ margin: 0, fontSize: 13, color: fgMuted, fontFamily: "ui-monospace, monospace" }}>
        {connected
          ? "Wallet comercio conectada — debe estar en whitelist devnet."
          : "Conecta la wallet del comercio registrado on-chain."}
      </p>
      <ConnectButton />

      <label style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <span
          style={{
            fontSize: 12,
            color: accent,
            fontFamily: "ui-monospace, monospace",
            letterSpacing: "0.12em",
            textTransform: "uppercase",
          }}
        >
          Reservation PDA
        </span>
        <input
          type="text"
          value={pda}
          onChange={(e) => setPda(e.target.value)}
          placeholder="Pega la PDA de la reserva"
          disabled={isLoading || isDone}
          style={{
            padding: "12px 14px",
            background: surface,
            border: `1px solid ${border}`,
            borderRadius: 8,
            color: fg,
            fontSize: 13,
            fontFamily: "ui-monospace, monospace",
          }}
        />
      </label>

      <label style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <span
          style={{
            fontSize: 12,
            color: accent,
            fontFamily: "ui-monospace, monospace",
            letterSpacing: "0.12em",
            textTransform: "uppercase",
          }}
        >
          Wallet que recibe el cashback y el comprobante (opcional)
        </span>
        <input
          type="text"
          value={beneficiario}
          onChange={(e) => setBeneficiario(e.target.value)}
          placeholder="Vacío = el receptor de la remesa"
          disabled={isLoading || isDone}
          style={{
            padding: "12px 14px",
            background: surface,
            border: `1px solid ${border}`,
            borderRadius: 8,
            color: fg,
            fontSize: 13,
            fontFamily: "ui-monospace, monospace",
          }}
        />
      </label>

      {message && (
        <p style={{ margin: 0, fontSize: 13, color: fgMuted, lineHeight: 1.5 }}>
          {message}
        </p>
      )}

      <button
        onClick={() => void handleCashout()}
        disabled={!canSubmit || isLoading || isDone}
        style={{
          padding: "12px 20px",
          background: isDone
            ? `${accent}22`
            : canSubmit && !isLoading
            ? accent
            : `${accent}33`,
          color: isDone ? accent : "#0c0a14",
          border: isDone ? `1px solid ${accent}44` : "none",
          borderRadius: 8,
          fontSize: 14,
          fontWeight: 600,
          cursor: !canSubmit || isLoading || isDone ? "not-allowed" : "pointer",
          fontFamily: "inherit",
        }}
      >
        {statusLabel[status]}
      </button>

      {error && (
        <p style={{ margin: 0, fontSize: 13, color: errorColor, fontFamily: "ui-monospace, monospace" }}>
          ✕ {error}
        </p>
      )}

      {cashbackMsg && (
        <p style={{ margin: 0, fontSize: 13, color: accent, fontFamily: "ui-monospace, monospace" }}>
          🎁 {cashbackMsg}
        </p>
      )}

      {comprobanteMsg && (
        <a
          href={`https://core.metaplex.com/explorer/${comprobanteMsg.asset}?env=devnet`}
          target="_blank"
          rel="noopener noreferrer"
          style={{ fontSize: 13, color: accent, fontFamily: "ui-monospace, monospace", textDecoration: "none" }}
        >
          🏅 {comprobanteMsg.texto} ↗
        </a>
      )}

      {signature && (
        <a
          href={`https://explorer.solana.com/tx/${signature}?cluster=devnet`}
          target="_blank"
          rel="noopener noreferrer"
          style={{
            fontSize: 12,
            color: accent,
            textDecoration: "none",
            fontFamily: "ui-monospace, monospace",
          }}
        >
          {signature.slice(0, 12)}…{signature.slice(-8)} ↗ Explorer
        </a>
      )}

      <p style={{ margin: 0, fontSize: 12, color: fgMuted, lineHeight: 1.55 }}>
        Alternativa Blink:{" "}
        <a
          href={`https://dial.to/?action=solana-action:${typeof window !== "undefined" ? window.location.origin : "https://web-coral-pi-66.vercel.app"}/api/actions/cashout?pda=${encodeURIComponent(pda.trim() || "<pda>")}`}
          target="_blank"
          rel="noopener noreferrer"
          style={{ color: accent }}
        >
          Dial.to
        </a>
      </p>
    </div>
  );
}

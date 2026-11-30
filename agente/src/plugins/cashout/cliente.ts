/**
 * Cliente de solo lectura del programa Cashout.
 *
 * Construye un `Program` de Anchor a partir del IDL de ESTE despliegue
 * (`web/idl/remesa_liquidez.json`, generado con `anchor build`) y expone
 * helpers para leer cuentas por RPC. Ninguna función de aquí firma ni envía
 * transacciones: el agente solo consulta estado.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { AnchorProvider, Program, type Idl } from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import type { SolanaAgentKit } from "solana-agent-kit";

import type { RemesaLiquidez } from "../../../../web/types/remesa_liquidez";

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_IDL = resolve(HERE, "../../../../web/idl/remesa_liquidez.json");

export const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");

export type CashoutProgram = Program<RemesaLiquidez>;

let cached: { key: string; program: CashoutProgram } | null = null;

/** Programa Anchor de solo lectura sobre la conexión del agente. */
export function getProgram(connection: Connection): CashoutProgram {
  const idlPath = process.env.CASHOUT_IDL_PATH ?? DEFAULT_IDL;
  const key = `${connection.rpcEndpoint}|${idlPath}|${process.env.CASHOUT_PROGRAM_ID ?? ""}`;
  if (cached?.key === key) return cached.program;

  const idl = JSON.parse(readFileSync(idlPath, "utf8")) as Idl & { address: string };
  if (process.env.CASHOUT_PROGRAM_ID) idl.address = process.env.CASHOUT_PROGRAM_ID;

  // Wallet de lectura: Anchor la exige, pero nunca se usa para firmar.
  const readOnly = Keypair.generate();
  const provider = new AnchorProvider(
    connection,
    {
      publicKey: readOnly.publicKey,
      signTransaction: async () => {
        throw new Error("El agente Cashout es de solo lectura");
      },
      signAllTransactions: async () => {
        throw new Error("El agente Cashout es de solo lectura");
      },
    },
    { commitment: "confirmed" }
  );
  const program = new Program(idl, provider) as unknown as CashoutProgram;
  cached = { key, program };
  return program;
}

export const programFor = (agent: SolanaAgentKit) => getProgram(agent.connection);

// ── PDAs (mismas seeds que programs/remesa-liquidez/src) ─────────────────
export const pda = {
  config: (pid: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from("config")], pid)[0],
  merchant: (pid: PublicKey, merchant: PublicKey) =>
    PublicKey.findProgramAddressSync([Buffer.from("merchant"), merchant.toBuffer()], pid)[0],
  reservation: (pid: PublicKey, receiver: PublicKey) =>
    PublicKey.findProgramAddressSync([Buffer.from("reservation"), receiver.toBuffer()], pid)[0],
  treasury: (pid: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from("treasury")], pid)[0],
};

// ── Formato ──────────────────────────────────────────────────────────────
const decimalsCache = new Map<string, number>();

/** Decimales del mint (leídos on-chain y cacheados). */
export async function mintDecimals(connection: Connection, mint: PublicKey): Promise<number> {
  const k = mint.toBase58();
  if (decimalsCache.has(k)) return decimalsCache.get(k)!;
  const info = await connection.getParsedAccountInfo(mint);
  const parsed = (info.value?.data as { parsed?: { info?: { decimals?: number } } })?.parsed;
  const d = parsed?.info?.decimals ?? 6;
  decimalsCache.set(k, d);
  return d;
}

export function formatAmount(raw: bigint | number | string, decimals: number): string {
  const n = BigInt(raw.toString());
  const base = 10n ** BigInt(decimals);
  const whole = n / base;
  const frac = (n % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole.toString();
}

export const isoDate = (unix: number) => new Date(unix * 1000).toISOString();

export function parsePubkey(value: string, field: string): PublicKey {
  try {
    return new PublicKey(value.trim());
  } catch {
    throw new Error(`${field} no es una dirección de Solana válida: "${value}"`);
  }
}

/** Reserva on-chain → objeto plano y legible para el modelo. */
export async function describeReservation(
  connection: Connection,
  address: PublicKey,
  r: {
    sender: PublicKey;
    receiver: PublicKey;
    merchant: PublicKey;
    mint: PublicKey;
    amount: { toString(): string };
    expiresAt: { toNumber(): number };
    isVerified: boolean;
    status: Record<string, unknown>;
  }
) {
  const decimals = await mintDecimals(connection, r.mint);
  const expiresAt = r.expiresAt.toNumber();
  const now = Math.floor(Date.now() / 1000);
  return {
    pda: address.toBase58(),
    remitente: r.sender.toBase58(),
    receptor: r.receiver.toBase58(),
    comercio: r.merchant.equals(PublicKey.default) ? "abierto (cualquier comercio activo)" : r.merchant.toBase58(),
    mint: r.mint.toBase58(),
    monto: formatAmount(r.amount.toString(), decimals),
    estado: Object.keys(r.status)[0] ?? "desconocido",
    verificada: r.isVerified,
    vence: isoDate(expiresAt),
    vencida: now >= expiresAt,
  };
}

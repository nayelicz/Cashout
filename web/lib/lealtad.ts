/**
 * Programa de lealtad del comercio: operaciones FIRMADAS y configuración.
 *
 * - La configuración (mint y porcentaje) se guarda en localStorage con una
 *   clave ligada a la wallet del comercio: `cashback:<wallet>`.
 * - Quién firma:
 *     crear token y reserva  → wallet del comercio + keypair nuevo del mint
 *     cobro con cashback     → wallet del comercio (validate_cashout + transfer)
 *     recuperar cashback     → wallet del comercio, como permanent delegate
 *     consultar saldo        → nadie
 *   El receptor/beneficiario nunca firma.
 */
import { Program, type Idl } from "@coral-xyz/anchor";
import type { WalletAdapterProps } from "@solana/wallet-adapter-base";
import {
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  type TransactionInstruction,
} from "@solana/web3.js";

import {
  DECIMALES,
  aTokens,
  ata,
  cashbackBase,
  ixRecuperar,
  ixsCashback,
  ixsCrearToken,
  tamanoMint,
} from "./cashback";
import idlJson from "@/idl/remesa_liquidez.json";

export interface ConfigCashback {
  mint: string;
  porcentaje: number;
  nombre?: string;
  simbolo?: string;
}

type SendTx = WalletAdapterProps["sendTransaction"];

// ── Configuración en localStorage ─────────────────────────────────────────
const clave = (wallet: PublicKey) => `cashback:${wallet.toBase58()}`;

export function leerConfig(wallet: PublicKey): ConfigCashback | null {
  try {
    const raw = localStorage.getItem(clave(wallet));
    if (!raw) return null;
    const c = JSON.parse(raw) as ConfigCashback;
    new PublicKey(c.mint); // valida
    return c;
  } catch {
    return null;
  }
}

export function guardarConfig(wallet: PublicKey, config: ConfigCashback) {
  try {
    localStorage.setItem(clave(wallet), JSON.stringify(config));
  } catch {
    /* almacenamiento no disponible: la config solo vive en esta sesión */
  }
}

// ── Envío y confirmación ─────────────────────────────────────────────────
export async function enviarTx(
  connection: Connection,
  sendTransaction: SendTx,
  payer: PublicKey,
  ixs: TransactionInstruction[] | Transaction,
  signers: Keypair[] = []
): Promise<string> {
  const latest = await connection.getLatestBlockhash("confirmed");
  const tx = ixs instanceof Transaction ? ixs : new Transaction().add(...ixs);
  tx.feePayer = payer;
  tx.recentBlockhash = latest.blockhash;
  const sig = await sendTransaction(tx, connection, { signers });
  await confirmarEnvio(connection, sig, latest);
  return sig;
}

/** Confirma y revisa el `err` de la confirmación (una tx puede "confirmar" fallida). */
export async function confirmarEnvio(
  connection: Connection,
  signature: string,
  latest: { blockhash: string; lastValidBlockHeight: number }
) {
  const res = await connection.confirmTransaction({ signature, ...latest }, "confirmed");
  if (res.value.err) {
    throw new Error(`La transacción falló on-chain: ${JSON.stringify(res.value.err)}`);
  }
}

// ── Operaciones ──────────────────────────────────────────────────────────

/** Crea el token Token-2022 con extensiones y emite la reserva inicial al comercio. */
export async function crearTokenCashback(args: {
  connection: Connection;
  sendTransaction: SendTx;
  comercio: PublicKey;
  nombre: string;
  simbolo: string;
}): Promise<{ mint: PublicKey; signature: string }> {
  const { connection, sendTransaction, comercio, nombre, simbolo } = args;
  if (!nombre.trim() || !simbolo.trim()) throw new Error("Indica nombre y símbolo del token");

  const mintKp = Keypair.generate();
  const { espacioMint, espacioTotal } = tamanoMint(mintKp.publicKey, comercio, nombre, simbolo);
  // La renta cubre el mint con extensiones + la metadata que se agrega después.
  const lamports = await connection.getMinimumBalanceForRentExemption(espacioTotal);

  const ixs = ixsCrearToken({
    comercio,
    mint: mintKp.publicKey,
    nombre: nombre.trim(),
    simbolo: simbolo.trim().toUpperCase(),
    lamports,
    espacioMint,
  });
  const signature = await enviarTx(connection, sendTransaction, comercio, ixs, [mintKp]);
  return { mint: mintKp.publicKey, signature };
}

/** Saldo de cashback de cualquier wallet (sin firma). */
export async function saldoCashback(connection: Connection, mint: PublicKey, owner: PublicKey) {
  try {
    const bal = await connection.getTokenAccountBalance(ata(mint, owner), "confirmed");
    return BigInt(bal.value.amount);
  } catch {
    return 0n; // la ATA todavía no existe
  }
}

/** Lee la reserva on-chain (monto, mint, receptor) antes de cobrarla. */
export async function leerReserva(connection: Connection, pda: PublicKey) {
  const program = new Program(idlJson as unknown as Idl, { connection });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = (await (program.account as any).turnReservation.fetch(pda)) as {
    amount: { toString(): string };
    mint: PublicKey;
    receiver: PublicKey;
  };
  return { amount: BigInt(r.amount.toString()), mint: r.mint, receiver: r.receiver };
}

/** Decimales de un mint leídos on-chain. */
async function decimalesDe(connection: Connection, mint: PublicKey): Promise<number> {
  const info = await connection.getParsedAccountInfo(mint);
  const parsed = (info.value?.data as { parsed?: { info?: { decimals?: number } } })?.parsed;
  if (parsed?.info?.decimals === undefined) throw new Error("No se pudieron leer los decimales del mint");
  return parsed.info.decimals;
}

/**
 * Agrega el cashback a la transacción de cobro (validate_cashout) que ya armó
 * la Action, para que ambas cosas ocurran juntas o no ocurra ninguna.
 * El monto y el mint se leen de la reserva on-chain ANTES del cobro.
 */
export async function agregarCashbackAlCobro(args: {
  connection: Connection;
  tx: Transaction;
  comercio: PublicKey;
  config: ConfigCashback;
  reserva: { amount: bigint; mint: PublicKey; receiver: PublicKey };
  beneficiario?: PublicKey;
}): Promise<{ beneficiario: PublicKey; cantidad: bigint; texto: string } | null> {
  const { connection, tx, comercio, config, reserva } = args;
  const beneficiario = args.beneficiario ?? reserva.receiver;
  const decimalesRemesa = await decimalesDe(connection, reserva.mint);
  const cantidad = cashbackBase(reserva.amount, decimalesRemesa, config.porcentaje);
  if (cantidad <= 0n) return null;

  const mint = new PublicKey(config.mint);
  tx.add(...ixsCashback({ comercio, mint, beneficiario, cantidad }));
  return {
    beneficiario,
    cantidad,
    texto: `${aTokens(cantidad)} ${config.simbolo ?? "tokens"}`,
  };
}

/**
 * Recupera cashback de un beneficiario a la reserva, como permanent delegate.
 * Recupera el mínimo entre lo solicitado y el saldo real del beneficiario.
 */
export async function recuperarCashback(args: {
  connection: Connection;
  sendTransaction: SendTx;
  comercio: PublicKey;
  config: ConfigCashback;
  beneficiario: PublicKey;
  cantidadTokens?: number; // vacío = todo el saldo
}): Promise<{ signature: string; cantidad: bigint }> {
  const { connection, sendTransaction, comercio, config, beneficiario } = args;
  const mint = new PublicKey(config.mint);
  const saldo = await saldoCashback(connection, mint, beneficiario);
  if (saldo === 0n) throw new Error("Ese beneficiario no tiene cashback de este token");

  const solicitada =
    args.cantidadTokens && args.cantidadTokens > 0
      ? BigInt(Math.round(args.cantidadTokens * 10 ** DECIMALES))
      : saldo;
  const cantidad = solicitada < saldo ? solicitada : saldo;

  const signature = await enviarTx(connection, sendTransaction, comercio, [
    ixRecuperar({ comercio, mint, beneficiario, cantidad }),
  ]);
  return { signature, cantidad };
}

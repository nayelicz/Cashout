/**
 * Reconocimientos del comercio: operaciones FIRMADAS y configuración.
 *
 * - La configuración (colección y URI) se guarda en localStorage con una
 *   clave ligada a la wallet del comercio: `reconocimientos:<wallet>`.
 * - Quién firma:
 *     crear colección        → comercio + keypair nuevo de la colección
 *     cobro con comprobante  → comercio + keypair nuevo del Asset
 *                              (validate_cashout + cashback + Core create)
 *     consultar comprobantes → nadie
 *   El receptor nunca firma.
 */
import type { WalletAdapterProps } from "@solana/wallet-adapter-base";
import { Connection, Keypair, PublicKey, Transaction } from "@solana/web3.js";

import {
  proximoHito,
  siguienteCobro,
  uriMetadata,
  yaTieneComprobante,
  nombreComprobante,
  type Emitido,
} from "./certificados";
import { crearUmi, ixsColeccion, ixsComprobante, leerEmitidos } from "./certificadoCore";
import { enviarTx } from "./lealtad";

export interface ConfigReconocimientos {
  coleccion: string;
  uri: string;
}

type SendTx = WalletAdapterProps["sendTransaction"];

// ── Configuración en localStorage ─────────────────────────────────────────
const clave = (wallet: PublicKey) => `reconocimientos:${wallet.toBase58()}`;

export function leerConfig(wallet: PublicKey): ConfigReconocimientos | null {
  try {
    const raw = localStorage.getItem(clave(wallet));
    if (!raw) return null;
    const c = JSON.parse(raw) as ConfigReconocimientos;
    new PublicKey(c.coleccion); // valida
    return c;
  } catch {
    return null;
  }
}

export function guardarConfig(wallet: PublicKey, config: ConfigReconocimientos | null) {
  try {
    if (config) localStorage.setItem(clave(wallet), JSON.stringify(config));
    else localStorage.removeItem(clave(wallet));
  } catch {
    /* almacenamiento no disponible: la config solo vive en esta sesión */
  }
}

const umiDe = (connection: Connection) => crearUmi(connection.rpcEndpoint);

// ── Operaciones ──────────────────────────────────────────────────────────

/** Crea la colección Core "Reconocimientos <comercio>". */
export async function crearColeccion(args: {
  connection: Connection;
  sendTransaction: SendTx;
  comercio: PublicKey;
  nombreComercio: string;
  uri: string;
}): Promise<{ coleccion: string; uri: string; signature: string }> {
  const { connection, sendTransaction, comercio } = args;
  const nombre = args.nombreComercio.trim();
  if (!nombre) throw new Error("Indica el nombre del comercio");
  if (nombre.length > 24) throw new Error("El nombre del comercio debe tener máximo 24 caracteres");
  const uri = uriMetadata(args.uri);

  const c = ixsColeccion(umiDe(connection), comercio, `Reconocimientos ${nombre}`, uri);
  const signature = await enviarTx(connection, sendTransaction, comercio, c.ixs, [c.firmante]);
  return { coleccion: c.direccion, uri, signature };
}

/** Comprobantes emitidos en la colección (sin firma). */
export const leerComprobantes = (connection: Connection, coleccion: string): Promise<Emitido[]> =>
  leerEmitidos(umiDe(connection), coleccion);

/**
 * Agrega el comprobante Core a la transacción de cobro que ya armó la Action,
 * para que el cobro, el cashback y el comprobante ocurran juntos o ninguno.
 * Devuelve el keypair del Asset, que debe firmar la transacción.
 */
export async function agregarComprobanteAlCobro(args: {
  connection: Connection;
  tx: Transaction;
  comercio: PublicKey;
  config: ConfigReconocimientos;
  reservaPda: PublicKey;
  receptor: PublicKey;
  owner?: PublicKey;
}): Promise<{
  firmante: Keypair;
  asset: string;
  cobro: number;
  nombre: string;
  proximo: number | null;
}> {
  const { connection, tx, comercio, config, reservaPda, receptor } = args;
  const emitidos = await leerComprobantes(connection, config.coleccion);
  if (yaTieneComprobante(reservaPda.toBase58(), emitidos)) {
    throw new Error("Esta reserva ya tiene comprobante.");
  }
  const owner = args.owner ?? receptor;
  const cobro = siguienteCobro(owner.toBase58(), emitidos);
  const c = ixsComprobante(umiDe(connection), comercio, config.coleccion, owner, { cobro, reserva: reservaPda }, config.uri);
  tx.add(...c.ixs);
  return {
    firmante: c.firmante,
    asset: c.direccion,
    cobro,
    nombre: nombreComprobante(cobro),
    proximo: proximoHito(cobro),
  };
}

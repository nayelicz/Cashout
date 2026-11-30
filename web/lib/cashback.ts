/**
 * Cashback del comercio con Token-2022 (día 2: Tokens SPL y Token Extensions).
 *
 * Funciones PURAS: construyen instrucciones y hacen cálculos. No usan la red
 * ni firman; las operaciones firmadas viven en `lealtad.ts`.
 *
 * Extensiones del mint:
 *   - MetadataPointer → apunta al propio mint
 *   - TokenMetadata   → nombre y símbolo guardados en el mint (sin URI externa)
 *   - PermanentDelegate → el comercio puede mover tokens de cualquier cuenta
 *     de este mint (se usa para recuperar el cashback)
 *
 * Todas las instrucciones usan TOKEN_2022_PROGRAM_ID: mezclarlo con el
 * programa clásico produce ATAs distintas o instrucciones incompatibles.
 */
import {
  ExtensionType,
  LENGTH_SIZE,
  TOKEN_2022_PROGRAM_ID,
  TYPE_SIZE,
  createAssociatedTokenAccountIdempotentInstruction,
  createInitializeMetadataPointerInstruction,
  createInitializeMintInstruction,
  createInitializePermanentDelegateInstruction,
  createMintToCheckedInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
  getMintLen,
} from "@solana/spl-token";
import { createInitializeInstruction, pack, type TokenMetadata } from "@solana/spl-token-metadata";
import { PublicKey, SystemProgram, type TransactionInstruction } from "@solana/web3.js";

export const DECIMALES = 2; // 1 token = 100 unidades base
export const RESERVA_INICIAL = 1_000_000; // tokens emitidos a la ATA del comercio
export const PROGRAMA_TOKEN = TOKEN_2022_PROGRAM_ID;

/** Tokens (número) → unidades base (bigint). */
export function aBase(tokens: number, decimales = DECIMALES): bigint {
  return BigInt(Math.round(tokens * 10 ** decimales));
}

/** Unidades base → texto en tokens, p. ej. 225n → "2.25". */
export function aTokens(base: bigint, decimales = DECIMALES): string {
  const neg = base < 0n;
  const abs = neg ? -base : base;
  const d = 10n ** BigInt(decimales);
  const frac = (abs % d).toString().padStart(decimales, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${abs / d}${frac ? `.${frac}` : ""}`;
}

/**
 * Cashback en unidades base del token de cashback, redondeando hacia abajo.
 *
 * @param montoBase  monto de la remesa en unidades base de SU mint (p. ej. 6 decimales)
 * @param decimalesMonto decimales del mint de la remesa
 * @param porcentaje 0–100, admite decimales (p. ej. 2.5)
 *
 * Ejemplo: remesa de 45 (45_000_000 con 6 decimales) al 5 % → 225n (= 2.25 tokens)
 */
export function cashbackBase(montoBase: bigint, decimalesMonto: number, porcentaje: number): bigint {
  if (!Number.isFinite(porcentaje) || porcentaje < 0 || porcentaje > 100) {
    throw new Error("El porcentaje de cashback debe estar entre 0 y 100");
  }
  const bps = BigInt(Math.round(porcentaje * 100)); // puntos base (1 % = 100)
  const num = montoBase * bps * 10n ** BigInt(DECIMALES);
  const den = 10_000n * 10n ** BigInt(decimalesMonto);
  return num / den; // división entera = redondeo hacia abajo
}

/** ATA de `owner` para el mint de cashback (siempre con Token-2022). */
export function ata(mint: PublicKey, owner: PublicKey): PublicKey {
  return getAssociatedTokenAddressSync(mint, owner, true, PROGRAMA_TOKEN);
}

/** Tamaño y renta necesarios para el mint con sus extensiones y metadata. */
export function tamanoMint(mint: PublicKey, comercio: PublicKey, nombre: string, simbolo: string) {
  const metadata: TokenMetadata = {
    mint,
    updateAuthority: comercio,
    name: nombre,
    symbol: simbolo,
    uri: "",
    additionalMetadata: [],
  };
  const espacioMint = getMintLen([ExtensionType.MetadataPointer, ExtensionType.PermanentDelegate]);
  const espacioMetadata = TYPE_SIZE + LENGTH_SIZE + pack(metadata).length;
  return { espacioMint, espacioTotal: espacioMint + espacioMetadata };
}

/**
 * Instrucciones para crear el token de cashback y su reserva:
 * cuenta del mint → MetadataPointer → PermanentDelegate → InitializeMint
 * → TokenMetadata → ATA de reserva del comercio → mintToChecked (reserva).
 *
 * Firmantes: el comercio (pagador y autoridad) y el keypair nuevo del mint.
 */
export function ixsCrearToken(args: {
  comercio: PublicKey;
  mint: PublicKey;
  nombre: string;
  simbolo: string;
  lamports: number;
  espacioMint: number;
}): TransactionInstruction[] {
  const { comercio, mint, nombre, simbolo, lamports, espacioMint } = args;
  const reserva = ata(mint, comercio);
  return [
    SystemProgram.createAccount({
      fromPubkey: comercio,
      newAccountPubkey: mint,
      space: espacioMint,
      lamports,
      programId: PROGRAMA_TOKEN,
    }),
    // Las extensiones del mint se inicializan ANTES del mint.
    createInitializeMetadataPointerInstruction(mint, comercio, mint, PROGRAMA_TOKEN),
    createInitializePermanentDelegateInstruction(mint, comercio, PROGRAMA_TOKEN),
    // Mint authority = comercio; sin freeze authority (null).
    createInitializeMintInstruction(mint, DECIMALES, comercio, null, PROGRAMA_TOKEN),
    createInitializeInstruction({
      programId: PROGRAMA_TOKEN,
      metadata: mint,
      updateAuthority: comercio,
      mint,
      mintAuthority: comercio,
      name: nombre,
      symbol: simbolo,
      uri: "",
    }),
    createAssociatedTokenAccountIdempotentInstruction(comercio, reserva, comercio, mint, PROGRAMA_TOKEN),
    createMintToCheckedInstruction(
      mint,
      reserva,
      comercio,
      aBase(RESERVA_INICIAL),
      DECIMALES,
      [],
      PROGRAMA_TOKEN
    ),
  ];
}

/**
 * Cashback: crea (idempotente) la ATA del beneficiario y le transfiere
 * `cantidad` desde la reserva del comercio. Firma: el comercio.
 */
export function ixsCashback(args: {
  comercio: PublicKey;
  mint: PublicKey;
  beneficiario: PublicKey;
  cantidad: bigint;
}): TransactionInstruction[] {
  const { comercio, mint, beneficiario, cantidad } = args;
  const destino = ata(mint, beneficiario);
  return [
    createAssociatedTokenAccountIdempotentInstruction(comercio, destino, beneficiario, mint, PROGRAMA_TOKEN),
    createTransferCheckedInstruction(
      ata(mint, comercio),
      mint,
      destino,
      comercio,
      cantidad,
      DECIMALES,
      [],
      PROGRAMA_TOKEN
    ),
  ];
}

/**
 * Recuperación: transfiere desde la ATA del beneficiario de vuelta a la
 * reserva. El comercio firma como PERMANENT DELEGATE (el titular no firma).
 */
export function ixRecuperar(args: {
  comercio: PublicKey;
  mint: PublicKey;
  beneficiario: PublicKey;
  cantidad: bigint;
}): TransactionInstruction {
  const { comercio, mint, beneficiario, cantidad } = args;
  return createTransferCheckedInstruction(
    ata(mint, beneficiario),
    mint,
    ata(mint, comercio),
    comercio, // permanent delegate
    cantidad,
    DECIMALES,
    [],
    PROGRAMA_TOKEN
  );
}

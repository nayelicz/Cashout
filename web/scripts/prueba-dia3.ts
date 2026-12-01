/**
 * Prueba sin red del día 3 (reconocimientos con Metaplex Core).
 *
 *   cd web && npx tsx scripts/prueba-dia3.ts
 *
 * 1. Hitos, nombres y conteo de cobros por receptor.
 * 2. Arma la transacción COMPLETA de un cobro, igual que /merchant:
 *    validate_cashout + cashback Token-2022 + comprobante Core,
 *    y comprueba que cabe en una transacción (1232 bytes) con sus firmantes.
 * 3. Comprueba que el comprobante lleva la colección, el owner y los atributos.
 */
import assert from "node:assert/strict";
import { Program, type Idl } from "@coral-xyz/anchor";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import {
  Connection,
  Keypair,
  PublicKey,
  SYSVAR_RENT_PUBKEY,
  SystemProgram,
  Transaction,
} from "@solana/web3.js";
import { MPL_CORE_PROGRAM_ID } from "@metaplex-foundation/mpl-core";

import idlJson from "../idl/remesa_liquidez.json";
import { cashbackBase, ixsCashback } from "../lib/cashback";
import {
  HITOS,
  nombreComprobante,
  proximoHito,
  siguienteCobro,
  uriMetadata,
  yaTieneComprobante,
  URI_POR_DEFECTO,
  type Emitido,
} from "../lib/certificados";
import { crearUmi, ixsColeccion, ixsComprobante } from "../lib/certificadoCore";

const k = () => Keypair.generate().publicKey;

// ── 1. Lógica pura ─────────────────────────────────────────────────────
assert.deepEqual(HITOS, [1, 3, 5]);
assert.equal(nombreComprobante(1), "Reconocimiento 1 cobro");
assert.equal(nombreComprobante(2), "Comprobante de cobro #2");
assert.equal(nombreComprobante(3), "Reconocimiento 3 cobros");
assert.equal(nombreComprobante(5), "Reconocimiento 5 cobros");
assert.equal(nombreComprobante(6), "Comprobante de cobro #6");
assert.equal(proximoHito(1), 3);
assert.equal(proximoHito(4), 5);
assert.equal(proximoHito(5), null);

const ana = k().toBase58();
const beto = k().toBase58();
const emitidos: Emitido[] = [
  { direccion: "a1", owner: ana, cobro: 1, hito: 1, reserva: "r1" },
  { direccion: "a2", owner: ana, cobro: 2, hito: null, reserva: "r2" },
  { direccion: "b1", owner: beto, cobro: 1, hito: 1, reserva: "r3" },
];
assert.equal(siguienteCobro(ana, emitidos), 3, "Ana va por su tercer cobro");
assert.equal(siguienteCobro(beto, emitidos), 2);
assert.equal(siguienteCobro(k().toBase58(), emitidos), 1, "una wallet nueva empieza en 1");
assert.equal(yaTieneComprobante("r2", emitidos), true);
assert.equal(yaTieneComprobante("r9", emitidos), false);

assert.equal(
  uriMetadata("https://github.com/nayelicz/Cashout/blob/main/docs/nft/metadata.json"),
  URI_POR_DEFECTO,
  "convierte el enlace blob de GitHub en raw"
);
assert.throws(() => uriMetadata("http://inseguro.com/m.json"));
assert.throws(() => uriMetadata("no es url"));
assert.throws(() => uriMetadata("https://ejemplo.com/" + "a".repeat(90)), "máximo 100 caracteres");
console.log("✓ hitos, nombres, conteo por wallet y URI");

// ── 2. Transacción completa del cobro ──────────────────────────────────
const connection = new Connection("http://127.0.0.1:8899"); // no se usa la red
const program = new Program(idlJson as unknown as Idl, { connection });
const umi = crearUmi("http://127.0.0.1:8899");

const comercio = k();
const receptor = k();
const reservaPda = k();
const coleccion = ixsColeccion(umi, comercio, "Reconocimientos Cashout", URI_POR_DEFECTO);

async function txCobro(cobro: number) {
  const ixCobro = await program.methods
    .validateCashout()
    .accountsStrict({
      merchant: comercio,
      merchantWhitelist: k(),
      sender: k(),
      reservation: reservaPda,
      mint: k(),
      vault: k(),
      merchantTokenAccount: k(),
      treasuryAuthority: k(),
      treasuryTokenAccount: k(),
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
      rent: SYSVAR_RENT_PUBKEY,
    })
    .instruction();

  const tx = new Transaction({ feePayer: comercio, blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 0 });
  tx.add(ixCobro);
  tx.add(
    ...ixsCashback({
      comercio,
      mint: k(),
      beneficiario: receptor,
      cantidad: cashbackBase(45_000_000n, 6, 5),
    })
  );
  const c = ixsComprobante(umi, comercio, coleccion.direccion, receptor, { cobro, reserva: reservaPda }, URI_POR_DEFECTO);
  tx.add(...c.ixs);
  return { tx, c };
}

async function main() {
for (const cobro of [1, 2, 3, 5, 10]) {
  const { tx, c } = await txCobro(cobro);
  const firmantes = tx.compileMessage().header.numRequiredSignatures;
  assert.equal(firmantes, 2, "firman solo el comercio y el Asset nuevo");
  const bytes = tx.serialize({ requireAllSignatures: false, verifySignatures: false }).length;
  // Margen para las instrucciones de prioridad que algunas wallets agregan (~100 bytes).
  assert.ok(bytes <= 1232 - 60, `la transacción del cobro ${cobro} mide ${bytes} bytes (máx. 1232, con margen)`);

  // ── 3. El comprobante: programa, colección, owner, nombre y atributos ──
  const core = c.ixs.find((ix) => ix.programId.toBase58() === MPL_CORE_PROGRAM_ID.toString());
  assert.ok(core, "hay una instrucción de Metaplex Core");
  const cuentas = core.keys.map((a) => a.pubkey.toBase58());
  assert.ok(cuentas.includes(coleccion.direccion), "va dentro de la colección");
  assert.ok(cuentas.includes(receptor.toBase58()), "el owner es el receptor");
  assert.ok(core.keys.find((a) => a.pubkey.equals(c.firmante.publicKey))?.isSigner, "el Asset firma");
  const datos = core.data.toString("utf8");
  for (const texto of [nombreComprobante(cobro), `${cobro}`, reservaPda.toBase58(), URI_POR_DEFECTO]) {
    assert.ok(datos.includes(texto), `los datos incluyen ${texto}`);
  }
  console.log(`✓ cobro ${String(cobro).padStart(2)}: "${nombreComprobante(cobro)}" · ${bytes} bytes · ${firmantes} firmantes`);
}

// La colección: 2 firmantes (comercio + colección)
const txCol = new Transaction({ feePayer: comercio, blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 0 }).add(...coleccion.ixs);
assert.equal(txCol.compileMessage().header.numRequiredSignatures, 2);
console.log("✓ colección: firman el comercio y la cuenta de la colección");
console.log("\nTodo bien. La prueba real (emitir en Devnet) se hace desde /merchant.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

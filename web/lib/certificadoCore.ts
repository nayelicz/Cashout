/**
 * Instrucciones de Metaplex Core construidas con Umi y convertidas a web3.js.
 *
 * Umi solo ARMA las instrucciones: no envía ni firma. La wallet del navegador
 * firma con el wallet adapter, igual que en el resto de Cashout. Por eso se
 * usa un "noop signer" para el comercio y el adaptador `umi-web3js-adapters`.
 */
import { Keypair, PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { createUmi } from "@metaplex-foundation/umi-bundle-defaults";
import {
  createNoopSigner,
  generateSigner,
  publicKey,
  type KeypairSigner,
  type TransactionBuilder,
  type Umi,
} from "@metaplex-foundation/umi";
import { create, createCollection, fetchAssetsByCollection, mplCore } from "@metaplex-foundation/mpl-core";
import { toWeb3JsInstruction } from "@metaplex-foundation/umi-web3js-adapters";

import { hitoAlcanzado, nombreComprobante, type Emitido } from "./certificados";

export const crearUmi = (endpoint: string) => createUmi(endpoint).use(mplCore());

/** Instrucciones web3.js + keypair de la cuenta nueva (colección o Asset). */
export type Construido = {
  ixs: TransactionInstruction[];
  firmante: Keypair;
  direccion: string;
};

function aWeb3(builder: TransactionBuilder, cuentaNueva: KeypairSigner): Construido {
  return {
    ixs: builder.getInstructions().map(toWeb3JsInstruction),
    firmante: Keypair.fromSecretKey(cuentaNueva.secretKey),
    direccion: cuentaNueva.publicKey.toString(),
  };
}

/** Colección Core del comercio. Firmantes: comercio + keypair de la colección. */
export function ixsColeccion(umi: Umi, comercio: PublicKey, nombre: string, uri: string): Construido {
  const autoridad = createNoopSigner(publicKey(comercio.toBase58()));
  const coleccion = generateSigner(umi);
  return aWeb3(
    createCollection(umi, {
      collection: coleccion,
      name: nombre,
      uri,
      payer: autoridad,
      updateAuthority: autoridad.publicKey,
    }),
    coleccion
  );
}

export type DatosComprobante = {
  cobro: number;
  reserva: PublicKey;
};

/**
 * Comprobante Core de un cobro, dentro de la colección del comercio.
 * - owner: quien recibe el NFT (receptor o la wallet indicada)
 * - Attributes: cobro, hito y reserva (liga el comprobante con su cobro).
 *   Se mantienen cortos: el comprobante va en la misma transacción que
 *   validate_cashout y el cashback, y todo debe caber en 1232 bytes.
 * - PermanentFreezeDelegate con frozen: true y autoridad UpdateAuthority:
 *   el comprobante nace congelado (no se transfiere) y solo el comercio,
 *   como autoridad de la colección, puede descongelarlo.
 * Firmantes: comercio (autoridad de la colección y pagador) + keypair del Asset.
 */
export function ixsComprobante(
  umi: Umi,
  comercio: PublicKey,
  coleccion: string,
  owner: PublicKey,
  datos: DatosComprobante,
  uri: string
): Construido {
  const autoridad = createNoopSigner(publicKey(comercio.toBase58()));
  const asset = generateSigner(umi);
  const hito = hitoAlcanzado(datos.cobro);
  return aWeb3(
    create(umi, {
      asset,
      collection: { publicKey: publicKey(coleccion), oracles: [], lifecycleHooks: [] },
      owner: publicKey(owner.toBase58()),
      authority: autoridad,
      payer: autoridad,
      name: nombreComprobante(datos.cobro),
      uri,
      plugins: [
        {
          type: "Attributes",
          attributeList: [
            { key: "cobro", value: String(datos.cobro) },
            { key: "hito", value: hito ? String(hito) : "no" },
            { key: "reserva", value: datos.reserva.toBase58() },
          ],
        },
        {
          type: "PermanentFreezeDelegate",
          frozen: true,
          authority: { type: "UpdateAuthority" },
        },
      ],
    }),
    asset
  );
}

/** Lee todos los comprobantes de la colección y sus atributos. */
export async function leerEmitidos(umi: Umi, coleccion: string): Promise<Emitido[]> {
  const assets = await fetchAssetsByCollection(umi, publicKey(coleccion));
  return assets.map((asset) => {
    const attr = Object.fromEntries(
      (asset.attributes?.attributeList ?? []).map((item) => [item.key, item.value])
    );
    const hito = Number(attr.hito);
    return {
      direccion: asset.publicKey.toString(),
      owner: asset.owner.toString(),
      cobro: Number(attr.cobro) || 0,
      hito: Number.isFinite(hito) && hito > 0 ? hito : null,
      reserva: attr.reserva ?? "",
    };
  });
}

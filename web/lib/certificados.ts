/**
 * Reconocimientos del comercio con Metaplex Core (día 3).
 *
 * Funciones PURAS: nombres, hitos, conteo y validación de la URI.
 * No usan la red ni firman.
 *
 * En la guía, el negocio emite un reconocimiento cuando el cliente llega a
 * 1, 3 o 5 compras, leyendo un contador guardado en la cuenta del cliente.
 * Cashout no guarda ese contador (la reserva se cierra al cobrarse), así que
 * cada cobro emite un comprobante Core dentro de la colección del comercio y
 * el número de cobro se calcula contando los comprobantes de esa wallet
 * (el owner del NFT: el receptor, o la wallet que indique el comercio).
 * Los cobros 1, 3 y 5 se nombran "Reconocimiento N cobros".
 */

export const HITOS = [1, 3, 5];

/** Comprobante leído de la colección (atributos del Asset). */
export type Emitido = {
  direccion: string;
  owner: string;
  cobro: number;
  hito: number | null;
  reserva: string;
};

export const hitoAlcanzado = (cobro: number): number | null =>
  HITOS.includes(cobro) ? cobro : null;

/** Nombre del Asset: los hitos son reconocimientos, el resto comprobantes. */
export function nombreComprobante(cobro: number): string {
  const hito = hitoAlcanzado(cobro);
  if (hito) return `Reconocimiento ${hito} ${hito === 1 ? "cobro" : "cobros"}`;
  return `Comprobante de cobro #${cobro}`;
}

/** Comprobantes de una wallet en la colección. */
export const deOwner = (owner: string, emitidos: Emitido[]) =>
  emitidos.filter((e) => e.owner === owner);

/** Número que le toca al siguiente cobro de esta wallet. */
export const siguienteCobro = (owner: string, emitidos: Emitido[]) =>
  deOwner(owner, emitidos).length + 1;

/** Una reserva solo puede tener un comprobante. */
export const yaTieneComprobante = (reserva: string, emitidos: Emitido[]) =>
  emitidos.some((e) => e.reserva === reserva);

/** Próximo hito después de `cobro`, o null si ya pasó todos. */
export const proximoHito = (cobro: number) => HITOS.find((h) => h > cobro) ?? null;

/**
 * URI pública de la metadata. Acepta un enlace "blob" de GitHub y lo
 * convierte al enlace raw.
 */
export function uriMetadata(valor: string): string {
  let uri = valor.trim();
  const blob = uri.match(/^https:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/(.+)$/);
  if (blob) uri = `https://raw.githubusercontent.com/${blob[1]}/${blob[2]}/${blob[3]}`;
  if (!/^https:\/\/\S+$/.test(uri)) throw new Error("La metadata debe ser una URL https pública.");
  // El comprobante viaja en la misma transacción del cobro: una URI larga
  // puede pasarse del límite de 1232 bytes.
  if (uri.length > 100) throw new Error("La URL de la metadata es demasiado larga (máximo 100 caracteres).");
  return uri;
}

/** Metadata incluida en el repo, servida por GitHub. */
export const URI_POR_DEFECTO =
  "https://raw.githubusercontent.com/nayelicz/Cashout/main/docs/nft/metadata.json";

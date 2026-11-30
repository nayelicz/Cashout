/**
 * Tool: reservas activas, opcionalmente filtradas por remitente o receptor.
 * Usa filtros memcmp sobre la cuenta TurnReservation:
 *   offset 8  → sender (32 bytes) · offset 40 → receiver (32 bytes)
 */
import type { GetProgramAccountsFilter } from "@solana/web3.js";
import type { SolanaAgentKit } from "solana-agent-kit";

import { describeReservation, parsePubkey, programFor } from "../cliente";

export interface ListarReservasInput {
  remitente?: string;
  receptor?: string;
  soloVencidas?: boolean;
  soloVerificadas?: boolean;
}

export async function listarReservas(agent: SolanaAgentKit, input: ListarReservasInput = {}) {
  const program = programFor(agent);
  const filters: GetProgramAccountsFilter[] = [];
  if (input.remitente) {
    filters.push({ memcmp: { offset: 8, bytes: parsePubkey(input.remitente, "remitente").toBase58() } });
  }
  if (input.receptor) {
    filters.push({ memcmp: { offset: 40, bytes: parsePubkey(input.receptor, "receptor").toBase58() } });
  }

  const accounts = await program.account.turnReservation.all(filters);
  let reservas = await Promise.all(
    accounts.map(({ publicKey, account }) => describeReservation(agent.connection, publicKey, account))
  );
  if (input.soloVencidas) reservas = reservas.filter((r) => r.vencida);
  if (input.soloVerificadas) reservas = reservas.filter((r) => r.verificada);
  reservas.sort((a, b) => a.vence.localeCompare(b.vence));

  return { total: reservas.length, filtros: input, reservas };
}

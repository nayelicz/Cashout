/**
 * Tool: detalle de una reserva por su PDA o por la wallet del receptor
 * (la PDA se deriva de ["reservation", receptor]).
 */
import type { PublicKey } from "@solana/web3.js";
import type { SolanaAgentKit } from "solana-agent-kit";

import { describeReservation, parsePubkey, pda, programFor } from "../cliente";

export async function consultarReserva(
  agent: SolanaAgentKit,
  input: { pda?: string; receptor?: string }
) {
  const program = programFor(agent);
  let address: PublicKey;
  if (input.pda) address = parsePubkey(input.pda, "pda");
  else if (input.receptor) address = pda.reservation(program.programId, parsePubkey(input.receptor, "receptor"));
  else throw new Error("Indica la PDA de la reserva o la wallet del receptor");

  const info = await agent.connection.getAccountInfo(address);
  if (info && !info.owner.equals(program.programId)) {
    return {
      pda: address.toBase58(),
      existe: false,
      nota: "Esa dirección existe, pero no es una reserva de Cashout (pertenece a otro programa).",
    };
  }
  const r = info ? await program.account.turnReservation.fetchNullable(address) : null;
  if (!r) {
    return {
      pda: address.toBase58(),
      existe: false,
      nota: "No hay reserva activa en esa dirección: nunca existió, o ya se cobró o canceló (al hacerlo la cuenta se cierra).",
    };
  }
  return { existe: true, ...(await describeReservation(agent.connection, address, r)) };
}

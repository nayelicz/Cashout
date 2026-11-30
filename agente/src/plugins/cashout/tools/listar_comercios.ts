/**
 * Tool: comercios registrados en el whitelist (cuentas MerchantAccount).
 */
import type { SolanaAgentKit } from "solana-agent-kit";

import { programFor } from "../cliente";

export async function listarComercios(agent: SolanaAgentKit, soloActivos = false) {
  const program = programFor(agent);
  const merchants = await program.account.merchantAccount.all();
  const lista = merchants
    .map(({ publicKey, account }) => ({
      comercio: account.merchant.toBase58(),
      activo: account.active,
      registrado_por: account.admin.toBase58(),
      pda: publicKey.toBase58(),
    }))
    .filter((m) => !soloActivos || m.activo);
  return { total: lista.length, comercios: lista };
}

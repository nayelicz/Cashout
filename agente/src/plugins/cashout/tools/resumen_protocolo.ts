/**
 * Tool: resumen del protocolo Cashout leído on-chain.
 * Admin (Config), comercios del whitelist, reservas activas con monto
 * bloqueado por token y saldo acumulado en la tesorería.
 */
import { PublicKey } from "@solana/web3.js";
import type { SolanaAgentKit } from "solana-agent-kit";

import {
  TOKEN_PROGRAM_ID,
  formatAmount,
  mintDecimals,
  pda,
  programFor,
} from "../cliente";

export async function resumenProtocolo(agent: SolanaAgentKit) {
  const program = programFor(agent);
  const connection = agent.connection;
  const pid = program.programId;

  const configPda = pda.config(pid);
  const config = await program.account.config.fetchNullable(configPda);
  const merchants = await program.account.merchantAccount.all();
  const reservations = await program.account.turnReservation.all();

  const now = Math.floor(Date.now() / 1000);
  const locked = new Map<string, bigint>();
  let verificadas = 0;
  let vencidas = 0;
  for (const { account: r } of reservations) {
    const k = r.mint.toBase58();
    locked.set(k, (locked.get(k) ?? 0n) + BigInt(r.amount.toString()));
    if (r.isVerified) verificadas++;
    if (now >= r.expiresAt.toNumber()) vencidas++;
  }

  const montoBloqueado = await Promise.all(
    [...locked].map(async ([mint, raw]) => ({
      mint,
      monto: formatAmount(raw, await mintDecimals(connection, new PublicKey(mint))),
    }))
  );

  // Las bóvedas de tesorería son token accounts cuyo owner es la PDA "treasury".
  const treasury = pda.treasury(pid);
  const vaults = await connection.getParsedTokenAccountsByOwner(treasury, {
    programId: TOKEN_PROGRAM_ID,
  });
  const tesoreria = vaults.value.map(({ pubkey, account }) => {
    const info = (account.data as { parsed: { info: { mint: string; tokenAmount: { uiAmountString: string } } } }).parsed.info;
    return { boveda: pubkey.toBase58(), mint: info.mint, saldo: info.tokenAmount.uiAmountString };
  });

  return {
    programa: pid.toBase58(),
    rpc: connection.rpcEndpoint,
    config: config
      ? { pda: configPda.toBase58(), admin: config.admin.toBase58() }
      : { pda: configPda.toBase58(), admin: null, nota: "Config no inicializado" },
    comercios: {
      total: merchants.length,
      activos: merchants.filter((m) => m.account.active).length,
      inactivos: merchants.filter((m) => !m.account.active).length,
    },
    reservas_activas: {
      total: reservations.length,
      verificadas,
      sin_verificar: reservations.length - verificadas,
      vencidas,
      monto_bloqueado: montoBloqueado,
    },
    tesoreria: { autoridad: treasury.toBase58(), bovedas: tesoreria },
    nota: "Las reservas cobradas o canceladas se cierran on-chain; solo se cuentan las activas.",
  };
}

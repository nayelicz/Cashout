/**
 * Prueba las tools del plugin Cashout SIN modelo de lenguaje: ejecuta cada
 * action directamente contra el RPC y muestra el JSON que recibiría el LLM.
 *
 *   npx tsx src/prueba.ts        (o: npm run prueba)
 *   RESERVA_RECEPTOR=<wallet> npx tsx src/prueba.ts
 */
import "dotenv/config";

import { executeAction } from "solana-agent-kit";

import { crearAgenteSolana } from "./agente";

async function main() {
  const agent = crearAgenteSolana();
  console.log(`RPC: ${agent.connection.rpcEndpoint}\n`);

  const owner = (process.env.OWNER_WALLET || process.env.OWNER || "").trim();
  const receptor = process.env.RESERVA_RECEPTOR?.trim();
  const casos: [string, Record<string, unknown>][] = [
    ["CASHOUT_RESUMEN_PROTOCOLO", {}],
    ["CASHOUT_LISTAR_COMERCIOS", { soloActivos: false }],
    ["CASHOUT_LISTAR_RESERVAS", owner ? { remitente: owner } : {}],
    // Caso sin registro por defecto: la reserva de la demo ya se cobró y su cuenta se cerró.
    ["CASHOUT_CONSULTAR_RESERVA", receptor ? { receptor } : { pda: "Feun9GyBvPuGNk5cqkkaSDEsHxXA5VDrraPpkZPGABS" }],
  ];

  for (const [name, input] of casos) {
    const action = agent.actions.find((a) => a.name === name)!;
    const result = await executeAction(action, agent, input);
    console.log(`── ${name} ${JSON.stringify(input)}`);
    console.log(JSON.stringify(result, null, 2), "\n");
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

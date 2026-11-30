import { z } from "zod";
import type { Action } from "solana-agent-kit";

import { listarReservas } from "../tools/listar_reservas";

const listarReservasAction: Action = {
  name: "CASHOUT_LISTAR_RESERVAS",
  similes: [
    "mis reservas",
    "remesas pendientes",
    "reservas de una wallet",
    "qué remesas tengo por cobrar",
    "reservas vencidas",
  ],
  description:
    "Lista las reservas (remesas) activas on-chain con monto, receptor, comercio asignado, si están verificadas y su vencimiento. Se puede filtrar por wallet del remitente o del receptor, y quedarse solo con vencidas o verificadas. Si el usuario dice 'mis reservas', usa su wallet como remitente.",
  examples: [
    [
      {
        input: { remitente: "G5ALA1WQiiZPrJJbNe7gNAjHaKofN6PR8syqDZ8wE56N" },
        output: { status: "success", total: 1, reservas: [{ monto: "10", verificada: false }] },
        explanation: "Reservas enviadas por una wallet",
      },
    ],
  ],
  schema: z.object({
    remitente: z.string().optional().describe("Wallet (base58) de quien envía la remesa"),
    receptor: z.string().optional().describe("Wallet (base58) de quien recibe la remesa"),
    soloVencidas: z.boolean().optional().describe("true para mostrar solo reservas vencidas"),
    soloVerificadas: z.boolean().optional().describe("true para mostrar solo reservas ya verificadas"),
  }),
  handler: async (agent, input) => {
    try {
      return { status: "success", ...(await listarReservas(agent, input)) };
    } catch (e) {
      return { status: "error", message: (e as Error).message };
    }
  },
};

export default listarReservasAction;

import { z } from "zod";
import type { Action } from "solana-agent-kit";

import { listarComercios } from "../tools/listar_comercios";

const listarComerciosAction: Action = {
  name: "CASHOUT_LISTAR_COMERCIOS",
  similes: ["lista de comercios", "comercios registrados", "whitelist", "dónde puedo cobrar"],
  description:
    "Lista los comercios del whitelist de Cashout (los únicos que pueden liquidar una remesa en efectivo), con su wallet y si están activos.",
  examples: [
    [
      {
        input: { soloActivos: true },
        output: { status: "success", total: 1, comercios: [{ comercio: "HHmH…yHpc", activo: true }] },
        explanation: "Comercios activos que pueden pagar efectivo",
      },
    ],
  ],
  schema: z.object({
    soloActivos: z.boolean().optional().describe("true para mostrar solo comercios activos"),
  }),
  handler: async (agent, input) => {
    try {
      return { status: "success", ...(await listarComercios(agent, Boolean(input.soloActivos))) };
    } catch (e) {
      return { status: "error", message: (e as Error).message };
    }
  },
};

export default listarComerciosAction;

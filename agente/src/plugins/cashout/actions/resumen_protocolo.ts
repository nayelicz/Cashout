import { z } from "zod";
import type { Action } from "solana-agent-kit";

import { resumenProtocolo } from "../tools/resumen_protocolo";

const resumenProtocoloAction: Action = {
  name: "CASHOUT_RESUMEN_PROTOCOLO",
  similes: [
    "resumen del protocolo",
    "estado general de cashout",
    "cuánto hay en la tesorería",
    "cuántos comercios y reservas hay",
    "quién es el admin",
  ],
  description:
    "Resumen general del programa Cashout leído on-chain: admin del protocolo, número de comercios (activos/inactivos), reservas activas (verificadas, vencidas, monto bloqueado por token) y saldo acumulado en la tesorería por comisiones (0.25%). Úsala para preguntas generales o de totales.",
  examples: [
    [
      {
        input: {},
        output: {
          status: "success",
          resumen: { comercios: { total: 2, activos: 2 }, reservas_activas: { total: 1 } },
        },
        explanation: "Panorama general del protocolo",
      },
    ],
  ],
  schema: z.object({}),
  handler: async (agent) => {
    try {
      return { status: "success", resumen: await resumenProtocolo(agent) };
    } catch (e) {
      return { status: "error", message: (e as Error).message };
    }
  },
};

export default resumenProtocoloAction;

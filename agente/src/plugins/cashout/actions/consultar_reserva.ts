import { z } from "zod";
import type { Action } from "solana-agent-kit";

import { consultarReserva } from "../tools/consultar_reserva";

const consultarReservaAction: Action = {
  name: "CASHOUT_CONSULTAR_RESERVA",
  similes: [
    "estado de una reserva",
    "ya se puede cobrar",
    "detalle de la remesa",
    "la reserva sigue activa",
  ],
  description:
    "Consulta una reserva concreta por su PDA o por la wallet del receptor: monto, remitente, comercio, si está verificada (lista para cobrar) y si venció. Si no existe, explica que pudo haberse cobrado o cancelado (la cuenta se cierra).",
  examples: [
    [
      {
        input: { receptor: "EdCtvqRHsSLVSKUtC79h6mgEGmSZGC45H7eEDUukSMSe" },
        output: { status: "success", existe: true, verificada: true, vencida: false },
        explanation: "Estado de la remesa de un receptor",
      },
    ],
  ],
  schema: z.object({
    pda: z.string().optional().describe("Dirección (PDA) de la reserva"),
    receptor: z.string().optional().describe("Wallet del receptor; se deriva la PDA"),
  }),
  handler: async (agent, input) => {
    try {
      return { status: "success", ...(await consultarReserva(agent, input)) };
    } catch (e) {
      return { status: "error", message: (e as Error).message };
    }
  },
};

export default consultarReservaAction;

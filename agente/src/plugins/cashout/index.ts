/**
 * Plugin Cashout para Solana Agent Kit.
 *
 * Cada capacidad es un par tool + action:
 *   - tools/   → la función que lee el estado por RPC (con el IDL desplegado)
 *   - actions/ → lo que ve el modelo: nombre, descripción, esquema y ejemplos
 *
 * Solo 4 acciones de lectura para no saturar la ventana de contexto de un
 * modelo local pequeño.
 */
import type { Plugin, SolanaAgentKit } from "solana-agent-kit";

import consultarReservaAction from "./actions/consultar_reserva";
import listarComerciosAction from "./actions/listar_comercios";
import listarReservasAction from "./actions/listar_reservas";
import resumenProtocoloAction from "./actions/resumen_protocolo";
import { consultarReserva } from "./tools/consultar_reserva";
import { listarComercios } from "./tools/listar_comercios";
import { listarReservas } from "./tools/listar_reservas";
import { resumenProtocolo } from "./tools/resumen_protocolo";

const CashoutPlugin = {
  name: "cashout",
  methods: {
    resumenProtocolo,
    listarComercios,
    listarReservas,
    consultarReserva,
  },
  actions: [
    resumenProtocoloAction,
    listarComerciosAction,
    listarReservasAction,
    consultarReservaAction,
  ],
  initialize(_agent: SolanaAgentKit) {
    // Sin estado: las tools leen la conexión del agente en cada llamada.
  },
} satisfies Plugin;

export default CashoutPlugin;

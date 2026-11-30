/**
 * Agente Cashout — conversación en la terminal.
 *
 *   LM Studio (modelo local con tool use + reasoning)
 *        ⇅  API compatible con OpenAI, temperatura 0
 *   LangGraph (agente ReAct)
 *        ⇅  tools generadas desde las actions del plugin
 *   Solana Agent Kit + plugin Cashout
 *        ⇅  RPC (solo lectura)
 *   Programa Cashout en Devnet
 */
import "dotenv/config";

import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

import { HumanMessage, type BaseMessage } from "@langchain/core/messages";
import { MemorySaver } from "@langchain/langgraph";
import { createReactAgent } from "@langchain/langgraph/prebuilt";
import { ChatOpenAI } from "@langchain/openai";
import { createLangchainTools } from "solana-agent-kit";

import { crearAgenteSolana } from "./agente";

const baseURL = process.env.LLM_BASE_URL ?? "http://localhost:1234/v1";
const model = process.env.LLM_MODEL ?? "qwen/qwen3-8b";
const owner = (process.env.OWNER_WALLET || process.env.OWNER || "").trim();

const SYSTEM = `Eres el asistente de Cashout, un protocolo de remesas en Solana (Devnet):
el remitente bloquea tokens en una reserva (escrow), aprueba la identidad del receptor y
un comercio del whitelist entrega el efectivo; el comercio recibe 99.75% y 0.25% va a la tesorería.
Las reservas cobradas o canceladas se cierran on-chain, así que solo existen las activas.

Reglas:
- Responde SIEMPRE en español, breve y puntual.
- Para cualquier dato del protocolo usa las herramientas; nunca inventes direcciones, montos ni estados.
- Si una herramienta devuelve error, explícalo en una frase.
${owner ? `- La wallet del usuario es ${owner}. Si dice "mis reservas" o "yo", usa esa wallet como remitente.` : ""}`;

const stripThinking = (text: string) => text.replace(/<think>[\s\S]*?<\/think>/g, "").trim();

function textOf(message: BaseMessage): string {
  const c = message.content;
  if (typeof c === "string") return c;
  return c.map((p) => ("text" in p ? p.text : "")).join("");
}

async function main() {
  const solana = crearAgenteSolana();
  const tools = createLangchainTools(solana, solana.actions);

  const llm = new ChatOpenAI({
    model,
    temperature: Number(process.env.LLM_TEMPERATURE ?? 0),
    apiKey: process.env.LLM_API_KEY ?? "lm-studio",
    configuration: { baseURL },
    maxRetries: 1,
  });

  const agent = createReactAgent({
    llm,
    tools,
    checkpointSaver: new MemorySaver(),
    prompt: SYSTEM,
  });
  const config = { configurable: { thread_id: "cashout-cli" } };

  console.log("\n💸 Agente Cashout listo");
  console.log(`   Modelo: ${model} @ ${baseURL}`);
  console.log(`   RPC:    ${solana.connection.rpcEndpoint}`);
  console.log(`   Tools:  ${solana.actions.map((a) => a.name).join(", ")}`);
  console.log('   Escribe tu pregunta (o "salir").\n');

  const rl = createInterface({ input, output });
  let closed = false;
  rl.on("close", () => (closed = true));
  while (!closed) {
    let question: string;
    try {
      question = (await rl.question("Tú › ")).trim();
    } catch {
      break; // stdin cerrado (Ctrl+D o fin de una entrada redirigida)
    }
    if (!question) continue;
    if (["salir", "exit", "quit"].includes(question.toLowerCase())) break;

    const started = Date.now();
    const elapsed = () => `${Math.round((Date.now() - started) / 1000)}s`;
    console.log("  ⏳ pensando… (con un modelo local, la primera respuesta tarda más mientras se carga)");
    const ticker = setInterval(() => console.log(`  ⏳ sigue trabajando… ${elapsed()}`), 20_000);

    try {
      const stream = await agent.stream(
        { messages: [new HumanMessage(question)] },
        { ...config, streamMode: "updates" }
      );
      let answer = "";
      for await (const chunk of stream) {
        if ("agent" in chunk) {
          for (const m of chunk.agent.messages as BaseMessage[]) {
            const calls = (m as { tool_calls?: { name: string; args: unknown }[] }).tool_calls ?? [];
            for (const call of calls) console.log(`  🔧 ${call.name} ${JSON.stringify(call.args)} (${elapsed()})`);
            const text = stripThinking(textOf(m));
            if (text) answer = text;
          }
        }
      }
      console.log(`\nAgente › ${answer || "(sin respuesta)"}\n  (${elapsed()})\n`);
    } catch (e) {
      const msg = (e as Error).message;
      if (/ECONNREFUSED|fetch failed|Connection error/i.test(msg)) {
        console.error(`\n✕ No hay conexión con el modelo en ${baseURL}. ¿Está LM Studio con el servidor encendido?\n`);
      } else {
        console.error(`\n✕ ${msg}\n`);
      }
    } finally {
      clearInterval(ticker);
    }
  }
  if (!closed) rl.close();
  console.log("¡Hasta luego!");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

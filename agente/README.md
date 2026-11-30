# Agente Cashout (día 1: agentes + RPC)

Agente de IA que responde en lenguaje natural sobre el estado **on-chain** del programa Cashout en Devnet. Usa:

- **Solana Agent Kit v2**, con un plugin propio (`src/plugins/cashout`).
- **LM Studio** como motor de inferencia local (API compatible con OpenAI), con **temperatura 0** para tener respuestas deterministas.
- **LangGraph** (agente ReAct): el modelo decide qué herramienta usar y con qué parámetros.
- El **IDL de este despliegue** (`web/idl/remesa_liquidez.json`), para leer las cuentas `Config`, `MerchantAccount` y `TurnReservation` por RPC.

El agente es **de solo lectura**: no firma ni envía transacciones.

```
LM Studio (modelo con tool use + reasoning)
     ⇅  http://localhost:1234/v1
LangGraph  ──  tools generadas desde las actions
     ⇅
Solana Agent Kit + plugin Cashout  ──  IDL desplegado
     ⇅  RPC (solo lectura)
Programa Cashout en Devnet (7nrJPFya…oxgQrX)
```

## Plugin: pares tool + action

Cada capacidad tiene un par de archivos:

- **tool** (`tools/*.ts`): la función que lee el estado por RPC.
- **action** (`actions/*.ts`): lo que ve el modelo, es decir nombre, descripción, esquema `zod` y ejemplos.

| Action (lo que ve el modelo) | Tool (lo que se ejecuta) | Responde preguntas como |
|---|---|---|
| `CASHOUT_RESUMEN_PROTOCOLO` | `resumenProtocolo` | ¿Quién es el admin? ¿Cuántos comercios y reservas hay? ¿Cuánto hay bloqueado y en la tesorería? |
| `CASHOUT_LISTAR_COMERCIOS` | `listarComercios` | ¿Qué comercios pueden pagar efectivo? |
| `CASHOUT_LISTAR_RESERVAS` | `listarReservas` | ¿Cuáles son mis reservas? ¿Hay reservas vencidas? (filtros `memcmp` por remitente/receptor) |
| `CASHOUT_CONSULTAR_RESERVA` | `consultarReserva` | ¿La reserva de esta wallet ya se puede cobrar? |

Son solo 4 acciones a propósito: cada action que se registra ocupa espacio en la **ventana de contexto**, y un modelo local pequeño se satura si se le cargan todas las de Solana Agent Kit.

## Configuración

1. **LM Studio:** descarga un modelo con las capacidades **Tool use** y **Reasoning** (por ejemplo, de la familia Qwen3, en una cuantización que quepa en tu equipo, como Q4_K_M). Cárgalo y enciende el servidor en **Developer → Start Server** (puerto 1234).
2. **Variables de entorno:**
   ```bash
   cd agente
   cp .env.example .env
   ```
   | Variable | Valor |
   |---|---|
   | `SOLANA_RPC_URL` (o `RPC_URL`) | `https://api.devnet.solana.com` |
   | `CASHOUT_PROGRAM_ID` | `7nrJPFyaGoRgDpGi4hakZ2sX9smCpoTUnLEhm4oxgQrX` |
   | `OWNER_WALLET` (o `OWNER`) | Tu wallet de Phantom, para preguntar "mis reservas" |
   | `LLM_BASE_URL` | `http://localhost:1234/v1`, o `http://<IP>:1234/v1` si LM Studio corre en otra máquina de tu red |
   | `LLM_MODEL` | El identificador del modelo que muestra LM Studio |
   | `SOLANA_PRIVATE_KEY` | Opcional; sin ella se usa una wallet efímera, porque todo es lectura |
3. **Dependencias:**
   ```bash
   npm install
   ```

### Alternativa: API compatible con Chat Completions

La guía del taller también permite usar una API remota compatible con Chat Completions. Como en el equipo de desarrollo los modelos locales no alcanzaron a cargar (Bonsai 27B superó los 8 minutos y Qwen3.5 4B no se pudo cargar), la demo final se hizo con **Groq** y el modelo **`qwen/qwen3.8-27b`** (con tools y reasoning). El código es el mismo; solo cambian tres variables del `.env`:

```
LLM_BASE_URL=https://api.groq.com/openai/v1
LLM_MODEL=qwen/qwen3.8-27b
LLM_API_KEY=gsk_...        # en .env, nunca en el repositorio
```

Con LM Studio (puerto 1235 en esta instalación) basta con `LLM_BASE_URL=http://localhost:1235/v1` y `LLM_MODEL=<id del modelo>`; el id se consulta con `curl http://localhost:1235/v1/models`.

## Ejecución

```bash
# 1) Probar las tools SIN modelo: ejecuta cada action contra el RPC y muestra el JSON
npx tsx src/prueba.ts
RESERVA_RECEPTOR=<wallet_receptor> npx tsx src/prueba.ts

# 2) Conversar con el agente (requiere LM Studio encendido)
npm start
```

Ejemplo de conversación:

```
Tú › ¿Cuántos comercios y reservas hay?
  🔧 CASHOUT_RESUMEN_PROTOCOLO {}
Agente › Hay 1 comercio activo y 2 reservas activas (1 verificada), con 35.5 tokens bloqueados.

Tú › ¿Cuáles son mis reservas?
  🔧 CASHOUT_LISTAR_RESERVAS {"remitente":"G5ALA1…E56N"}
Agente › Tienes 1 reserva de 10 tokens para EdCt…SMSe, verificada y vigente hasta el 27/11.
```

Una reserva cobrada o cancelada **se cierra on-chain** (aporte 2 del proyecto), así que el agente solo ve las reservas activas. Para el historial de una reserva cerrada, usa `solana transaction-history <PDA> --url devnet`.

## Cómo se comprobó

- `npm run typecheck`: compila sin errores.
- `npx tsx src/prueba.ts` contra un validador local con datos sembrados (config, 1 comercio, 2 reservas, 1 verificada): las 4 tools devuelven los datos correctos.
- `npm start` contra un servidor compatible con OpenAI que simula al modelo. Se verificó que se envían las 4 tools con `temperature: 0`, que el modelo puede pedir una tool, que el resultado vuelve al modelo y que la respuesta final sale sin las etiquetas `<think>`.
- Sin LM Studio encendido, el agente avisa: *"No hay conexión con el modelo… ¿Está LM Studio con el servidor encendido?"*.

## Resultado en Devnet

![Conversación con el agente](../docs/evidencias/13-agente-conversacion.png)

| Pregunta | Tool usada | Respuesta | Coincide con la app |
|---|---|---|---|
| ¿Cuántos comercios hay? | `CASHOUT_RESUMEN_PROTOCOLO` | 1 comercio, activo | ✅ comercio `HHmH…yHpc` registrado |
| ¿Cuáles son mis reservas? | `CASHOUT_LISTAR_RESERVAS` (remitente = `OWNER`) | No hay reservas activas | ✅ "Mis reservas" muestra 0 tras el cobro |
| ¿Cuánto tiene la tesorería? | `CASHOUT_RESUMEN_PROTOCOLO` | 0.025 del token `CtKs…6pbL` | ✅ 0.25 % del cobro de 10 tokens |
| ¿Se puede cobrar la reserva `Feun9Gy…`? | `CASHOUT_CONSULTAR_RESERVA` | No: no hay reserva activa (ya se cobró) | ✅ caso sin registro |

Prueba directa sin modelo: [`docs/evidencias/11-agente-prueba-directa.png`](../docs/evidencias/11-agente-prueba-directa.png)

## Evidencias para la entrega del taller 1

| Evidencia | Cómo obtenerla |
|---|---|
| Salida de la prueba directa (sin modelo) | `npx tsx src/prueba.ts`, captura de la terminal |
| Respuestas del asistente comparadas con la app | Preguntar en `npm start` "¿cuáles son mis reservas?" y compararlo con "Mis reservas" del frontend |
| Caso sin registro | Preguntar por una reserva que no existe (por ejemplo, una ya cobrada): el agente responde que no hay reserva activa (`existe: false`) |

No se incluye el `.env` real ni ninguna credencial.

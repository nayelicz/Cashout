# Cashout: remesas con retiro en efectivo sobre Solana

> **Ruta elegida: Proyecto propio.**
> Programa Anchor + cliente TypeScript coherente con su IDL + frontend Next.js con wallet, conectado a **Devnet**.

| | |
|---|---|
| **Program ID (Devnet)** | `7nrJPFyaGoRgDpGi4hakZ2sX9smCpoTUnLEhm4oxgQrX` · [Explorer](https://explorer.solana.com/address/7nrJPFyaGoRgDpGi4hakZ2sX9smCpoTUnLEhm4oxgQrX?cluster=devnet) |
| **Nombre para el certificado** | Nayeli Chávez Zamorate |
| **Correo de registro** | nayelic@gmail.com |
| **Versión de partida** | Proyecto base (`nayelicz/remesa-liquidez`, rama `feature/tia-updates`) |

---

## 1. Propósito

En LATAM, quien recibe una remesa muchas veces necesita **efectivo**. Cashout bloquea la remesa en un *escrow* on-chain y la libera solo cuando un **comercio autorizado** entrega el efectivo al receptor:

1. El **remitente** deposita tokens en una bóveda (PDA) a nombre del receptor, con fecha de vencimiento.
2. El remitente **aprueba la identidad** del receptor (`mark_verified`).
3. Un **comercio del whitelist** liquida (`validate_cashout`): recibe los tokens menos una comisión de 0.25 % que va a la tesorería, y la reserva se cierra.
4. Si no se cobra, la reserva puede **darse de baja** con reembolso, según reglas de permiso y tiempo.

Las integraciones de WhatsApp, voz (ElevenLabs), World ID y FX del proyecto base quedan **fuera del flujo evaluado**: el flujo completo se prueba solo con wallets de Devnet.

---

## 2. Modelo de cuentas (PDAs relacionadas)

| Cuenta | Seeds | Relación | Rol |
|---|---|---|---|
| `Config` | `["config"]` | singleton | Guarda la autoridad `admin` del protocolo |
| `MerchantAccount` | `["merchant", merchant]` | creada por `config.admin` | Whitelist de comercios (`active`) |
| `TurnReservation` | `["reservation", receiver]` | `sender`, `receiver`, `merchant`, `mint` | La remesa (estado, monto, vencimiento, verificación) |
| `vault` (token account) | `["vault", reservation]` | authority = reservation PDA | Custodia los tokens de la reserva |
| `treasury` / `treasury_vault` | `["treasury"]`, `["treasury_vault", mint]` | por mint | Acumula las comisiones |

## 3. Operaciones y reglas del programa

| Operación | Tipo | Quién puede | Regla aplicada en Rust |
|---|---|---|---|
| `initialize_config` | Crear | primer admin | PDA singleton (`init`) |
| `register_merchant` | Crear | **solo `config.admin`** | `constraint config.admin == admin` → `UnauthorizedAdmin` |
| `set_merchant_status` | Modificar | **solo `config.admin`** | idem → `UnauthorizedAdmin` |
| `initialize_reservation` | Crear | remitente (firma) | `amount > 0`, `expiry > 0`; transfiere al vault |
| `update_reservation` | Modificar | **solo el remitente original** | `has_one = sender`; solo `Active`, **sin verificar** y vigente (`ReservationLocked`, `ReservationExpired`, `NothingToUpdate`) |
| `mark_verified` | Modificar | solo el remitente original | `has_one = sender`; no repetir (`AlreadyVerified`) |
| `validate_cashout` | Modificar + **cierre** | comercio del whitelist activo | verificado, vigente, comercio asignado si lo hay; **cierra reserva y vault** (`close = sender`) |
| `cancel_reservation` | **Baja condicionada** | receptor o remitente | receptor: siempre; remitente: **solo después del vencimiento** (`WaitUntilExpiration`); otro: `UnauthorizedCancellation`. Reembolsa y cierra |
| `withdraw_treasury` | Modificar | solo `config.admin` | `UnauthorizedAdmin`, `InsufficientTreasury` |
| Lectura | Leer | cualquiera | Frontend: `program.account.turnReservation.all([memcmp sender])` |

**Equivalencia con los casos de "Pruebas y evidencias"** (los nombres cambian, las competencias son las mismas):

| Caso del curso | En Cashout |
|---|---|
| Registro (negocio) | `Config` + `MerchantAccount`: alta de comercio controlada por la autoridad |
| Cliente | `TurnReservation`: cuenta del remitente/receptor con su vault |
| Venta | `validate_cashout`: liquidación con comisión a tesorería |
| Baja de cliente | `cancel_reservation`: cierre condicionado por permiso y vencimiento |

---

## 4. Aporte propio (qué añadí o corregí y cómo se comprueba)

Partí de mi proyecto base. Estos son los cambios **funcionales** de esta entrega; cada uno tiene pruebas marcadas `[aporte]` en `tests/remesa-liquidez.ts`.

| # | Cambio | Antes | Ahora | Prueba |
|---|---|---|---|---|
| 1 | **Corrección de autoridad** en `register_merchant` | Cualquier wallet podía registrarse como comercio y cobrar reservas abiertas | Solo `config.admin` | `register_merchant: non-admin cannot whitelist itself (UnauthorizedAdmin)` |
| 2 | **Corrección de ciclo de vida**: cierre al cobrar | La reserva quedaba en `Completed`; como la PDA es `["reservation", receiver]`, **ese receptor ya no podía recibir otra remesa** y el rent quedaba bloqueado | `validate_cashout` cierra reserva y vault, y el rent vuelve al remitente | `cashout closes the reservation + vault…`, `same receiver can get a second remittance…`, `cashout rejects a wrong sender account` |
| 3 | **Nueva operación** `update_reservation` | El remitente no podía corregir su reserva | Extiende el vencimiento y/o cambia el comercio; bloqueada una vez verificada | 4 pruebas `update_reservation: …` (éxito, otro firmante, bloqueada, vacía) |
| 4 | Error correcto en `set_merchant_status` | Devolvía `UnauthorizedCancellation` | Valida contra `Config` y devuelve `UnauthorizedAdmin` | `set_merchant_status: non-admin is rejected…` |
| 5 | **Frontend: "Mis reservas"** | Solo crear y verificar | Lee las cuentas del remitente; permite aprobar, extender y cancelar; simula antes de firmar; confirma, refresca y traduce los errores del programa al español | Capturas en `docs/evidencias/` |
| 6 | Reproducibilidad | Dependía de USDC devnet, backend y servicios externos | `yarn demo-token:devnet` crea y fondea un token de prueba; devcontainer para Codespaces; lockfile compatible con platform-tools v1.51 | Pasos de la sección 6 |

Usé IA como apoyo; revisé, entiendo y probé cada cambio integrado.

---

## 5. Estructura

```
programs/remesa-liquidez/src/   Programa Anchor (Rust)
  instructions/update_reservation.rs   ← nueva
  instructions/register_merchant.rs    ← autoridad corregida
  instructions/validate_cashout.rs     ← cierre al liquidar
tests/remesa-liquidez.ts        24 pruebas (9 nuevas [aporte])
client/index.ts                 Cliente TS (builders de instrucciones + PDAs)
web/idl/remesa_liquidez.json    IDL de esta versión
web/types/remesa_liquidez.ts    Tipos TS generados del IDL
web/                            Frontend Next.js + wallet adapter
  components/MyReservations.tsx ← lectura / update / cancel
  lib/errors.ts                 ← errores del programa en español
scripts/                        demo-token, register-merchants, e2e (Devnet)
migrations/deploy.ts            initialize_config tras desplegar
agente/                         Agente de IA (día 1): Solana Agent Kit + LM Studio, lee el estado por RPC
  src/plugins/cashout/tools/    ← funciones de lectura (RPC + IDL)
  src/plugins/cashout/actions/  ← lo que ve el modelo (nombre, descripción, esquema)
docs/evidencias/                Capturas y salida de pruebas
```

---

## 6. Configuración y ejecución

### Requisitos
- Rust (el `rust-toolchain.toml` fija 1.89.0 para el host)
- Solana CLI **Agave 3.0.x** (platform-tools v1.51)
- Anchor CLI **0.32.1** (`cargo install anchor-cli --version 0.32.1`)
- Node 20+ y Yarn

**Codespaces:** abre el repo en un Codespace; `.devcontainer/setup.sh` instala todo.

### a) Pruebas locales
```bash
yarn install
anchor build
anchor test          # levanta solana-test-validator y corre las 24 pruebas
```

### b) Desplegar en Devnet
```bash
solana config set --url devnet
solana airdrop 2              # o https://faucet.solana.com (necesitas ~3 SOL)
anchor build
anchor keys sync              # pone TU program ID en declare_id!, Anchor.toml
anchor build                  # recompila con el ID correcto
anchor deploy --provider.cluster devnet
anchor migrate --provider.cluster devnet     # initialize_config (tu wallet = admin)
yarn anchor:sync-web          # copia IDL y tipos a web/
```
Después, actualiza el **Program ID** al inicio de este README y en `web/.env.local`.

### c) Datos de prueba en Devnet
```bash
# Comercio: registra la wallet que usarás en /merchant (solo el admin puede)
MERCHANT_PUBKEYS=<wallet_comercio> yarn register-merchants:devnet

# Token de prueba: fondea remitente y comercio, e imprime NEXT_PUBLIC_USDC_MINT
RECIPIENTS=<wallet_remitente>,<wallet_comercio> yarn demo-token:devnet
```

### d) Frontend
```bash
cp .env.example web/.env.local    # pega PROGRAM_ID y USDC_MINT
cd web && npm install --legacy-peer-deps && npm run dev
# http://localhost:3000  (Phantom/Solflare en Devnet)
```

### e) Flujos por script (opcional)
```bash
yarn e2e:devnet    # mint → reserva → verificación → cobro, imprime las firmas

# Baja condicionada: reserva con vencimiento de 15 s, rechazo WaitUntilExpiration
# antes de vencer y cancel_reservation exitoso después (reembolso + cierre)
DEMO_MINT=<mint> yarn demo-cancel:devnet
```

---

## 7. Cómo probarlo (guion de demo)

| Paso | Dónde | Qué esperar |
|---|---|---|
| 1. Conectar wallet | `/` | Wallet en Devnet |
| 2. Crear reserva | `/` · "01 initialize_reservation" | Firma → confirmación → enlace a Explorer |
| 3. Leer | `/` · "03 mis reservas" | Aparece la reserva (monto, vencimiento, estado) |
| 4. Modificar | "Extender 1 día" | `expires_at` aumenta tras confirmar |
| 5. Rechazo de baja | "Cancelar y reembolsar" antes de vencer | Mensaje: *solo puedes cancelar después del vencimiento* (`WaitUntilExpiration`) |
| 6. Aprobar receptor | "Aprobar receptor" | `verificada ✓` |
| 7. Edición bloqueada | "Extender 1 día" otra vez | Mensaje: *ya fue verificada y no se puede editar* (`ReservationLocked`) |
| 8. Cobro | `/merchant` con la wallet del comercio | Tokens al comercio, 0.25 % a tesorería; la reserva desaparece de "Mis reservas" (cerrada) |
| 9. Baja condicionada | `DEMO_MINT=<mint> yarn demo-cancel:devnet` | Rechazo `WaitUntilExpiration` antes de vencer; después, reembolso y cierre de cuenta |

## 8. Transacciones verificables (Devnet)

| Operación | Firma |
|---|---|
| Deploy del programa | [`CshY4sQQ…Mazbe`](https://explorer.solana.com/tx/CshY4sQQUN1AajzMmYTG7GZeetrkCpF7eWxebKXwzJvsBsLo12MK8gvKMCWwyYfzsfQVJ4p2m6XwGJfWn9Mazbe?cluster=devnet) |
| `initialize_config` | [`5KiNDVR5…jqpWU`](https://explorer.solana.com/tx/5KiNDVR5AwASuxXjUvhwdFCCSrUg3inLyYio9tdivuSXFAg8XGUhx5mrNh7MyE1vX55h9Rfrs1hnyxY9aV6jqpWU?cluster=devnet) |
| `register_merchant` | [`44tFKqX1…6FiJo`](https://explorer.solana.com/tx/44tFKqX1LmqQ4oFHzu8gRyWz3Zb8etnnyWBd2wj1gFSktMBm4i1e9kaYbBz2wZrMY7JiaEm5QdcRbGZaWbf6FiJo?cluster=devnet) |
| `initialize_reservation` | [`5o3aLSRa…DjUHKfVn`](https://explorer.solana.com/tx/5o3aLSRaC5QaXjX5w9oUcZpMTCcCZvpD5hw133S7iqjuhfc54NaimeFnLuLejY9NMHMLQWkJxTpT4mMEDjUHKfVn?cluster=devnet) |
| `update_reservation` | [`4Ejj38ap…R8oWEdWE`](https://explorer.solana.com/tx/4Ejj38apvg2AD7tQ7EKaCJSSfAiMb5misMujjiGAFkSt8iPVxT5oN6TJ8xkxHYmRvHpQEsokCCyhhZ68R8oWEdWE?cluster=devnet) |
| `mark_verified` | [`AtVksme7…gAmpY3z`](https://explorer.solana.com/tx/AtVksme7BPZhkNYUkHKWL6pvdy2WtisBofFS8HF7xY3FHLGNBkQGnW7LU9aCkkk3JF2PbEjTG7FUT2UxgAmpY3z?cluster=devnet) |
| `validate_cashout` | [`4HiGKq9Y…MLVf8krd`](https://explorer.solana.com/tx/4HiGKq9Yy9UPx6fmZHyBDWqAf6towaHVrVXWeH7jVaSqJfj2WRbdnFJLgGUrGMMc35FryJVUes9Fg4mFMLVf8krd?cluster=devnet) |
| `cancel_reservation` | [`3DYC2xiC…BZNbGES`](https://explorer.solana.com/tx/3DYC2xiCBsvohQsqKcnH4mj9AjPvpxcPbBXikRX1Qgnv5P75emNjxkD6W6RRGGW4DV8PBa6M5ZUJojsnoZBNbGES?cluster=devnet) — antes, el intento previo al vencimiento fue rechazado con `WaitUntilExpiration` |

Formato de enlace: `https://explorer.solana.com/tx/<firma>?cluster=devnet`

Salida de la suite de pruebas: [`docs/evidencias/pruebas-localnet.txt`](docs/evidencias/pruebas-localnet.txt)

### Capturas

| 1. Reserva creada | 2. Lectura: Mis reservas |
|---|---|
| ![Reserva creada](docs/evidencias/02-reserva-creada.png) | ![Mis reservas](docs/evidencias/03-mis-reservas.png) |
| **3. Modificación: extender 1 día** | **4. Regla: no cancelar antes de vencer** |
| ![Extender](docs/evidencias/04-extender.png) | ![Error al cancelar](docs/evidencias/05-error-cancelar.png) |
| **5. Receptor aprobado** | **6. Cobro del comercio** |
| ![Aprobada](docs/evidencias/06-aprobada.png) | ![Cobro](docs/evidencias/08-cobro-comercio.png) |

Baja condicionada en Devnet: [`docs/evidencias/cancelacion-devnet.txt`](docs/evidencias/cancelacion-devnet.txt) · Más capturas en [`docs/evidencias/`](docs/evidencias/)

---

## 9. Notas técnicas
- **Lockfile:** se fijaron `blake3 1.8.2`, `proc-macro-crate 3.3.0`, `indexmap 2.11.4` y `unicode-segmentation 1.12.0` porque sus versiones más nuevas requieren Rust/Cargo ≥ 1.85 (edition 2024), y el `cargo-build-sbf` de platform-tools v1.51 usa Cargo 1.84.
- La PDA de la reserva se deriva del receptor: **una reserva activa por receptor a la vez**. El cierre al cobrar (aporte 2) es lo que permite reutilizarla.
- `mark_verified` lo firma el remitente: en el proyecto base, su backend es quien valida la identidad (World ID) fuera de la cadena.

## 10. Extensiones del bootcamp

### Día 1: agente de IA que lee el estado por RPC

En la carpeta [`agente/`](agente/) hay un agente con **Solana Agent Kit v2**, un **modelo local en LM Studio** (temperatura 0) y un **plugin propio** con 4 pares *tool + action* de solo lectura. Usa el IDL de este despliegue y responde en lenguaje natural:

| Pregunta | Action que usa el modelo |
|---|---|
| ¿Quién es el admin? ¿Cuántos comercios y reservas hay? ¿Cuánto hay en la tesorería? | `CASHOUT_RESUMEN_PROTOCOLO` |
| ¿Qué comercios pueden pagar efectivo? | `CASHOUT_LISTAR_COMERCIOS` |
| ¿Cuáles son mis reservas? ¿Hay vencidas? | `CASHOUT_LISTAR_RESERVAS` |
| ¿La reserva de esta wallet ya se puede cobrar? | `CASHOUT_CONSULTAR_RESERVA` |

```bash
cd agente && cp .env.example .env && npm install
npx tsx src/prueba.ts   # tools sin modelo, directo contra Devnet
npm start        # conversación (con LM Studio encendido en :1234)
```

Detalles, configuración de LM Studio y cómo se probó: [`agente/README.md`](agente/README.md).

### Día 2: Tokens SPL y Token Extensions (cashback del comercio)

El comercio crea su propio **token de cashback con Token-2022** y, en cada cobro, el receptor recibe un porcentaje del monto **en la misma transacción que `validate_cashout`**. El programa de Rust, su IDL y sus cuentas **no cambian**: todo se integra desde el frontend, igual que en la guía del taller.

| Guía (registro de ventas) | Cashout |
|---|---|
| El negocio crea el token y la reserva | El **comercio** crea su token en `/merchant` → *Cashback del comercio* |
| Venta con cashback (`registrar_venta` + ATA + transferencia) | **Cobro con cashback** (`validate_cashout` + ATA del receptor + `transferChecked`) |
| Devolución con recuperación (permanent delegate) | **Recuperar cashback** (el comercio, como permanent delegate) |
| Configuración en `localStorage` (`cashback:<wallet>`) | Igual |

**Token-2022 y extensiones** ([`web/lib/cashback.ts`](web/lib/cashback.ts)):

| Extensión | Uso |
|---|---|
| `MetadataPointer` | Apunta al propio mint |
| `TokenMetadata` | Nombre y símbolo en el mint (p. ej. "Cashback Cashout", `CSHB`), sin URI externa |
| `PermanentDelegate` | El comercio puede recuperar tokens de cualquier cuenta de ese mint |

2 decimales · 1,000,000 de reserva a la ATA del comercio · sin freeze authority · todo con `TOKEN_2022_PROGRAM_ID`.

**Archivos:**

| Archivo | Responsabilidad |
|---|---|
| `web/lib/cashback.ts` | Funciones puras: `aBase`, `aTokens`, `cashbackBase` (redondeo hacia abajo, valida 0–100 %), `ata`, `ixsCrearToken`, `ixsCashback`, `ixRecuperar` |
| `web/lib/lealtad.ts` | Operaciones firmadas y config en `localStorage`: `crearTokenCashback`, `agregarCashbackAlCobro`, `recuperarCashback`, `saldoCashback`, `enviarTx`/`confirmarEnvio` (revisa `err`) |
| `web/components/Cashback.tsx` | Vista: crear token o usar uno existente, porcentaje, saldo de cualquier wallet (sin firma), recuperar |
| `web/components/MerchantCashout.tsx` | Campo opcional *wallet que recibe el cashback* (por defecto el receptor) y aviso del cashback pagado |

**Quién firma:** crear token → comercio + keypair del mint · cobro con cashback → comercio · recuperar → comercio (permanent delegate) · consultar saldo → nadie. El receptor nunca firma.

**Prueba (validador local):** remesa de 45 con 5 % → el receptor recibe **2.25 CSHB** en la misma transacción del cobro · repetir el cobro se rechaza y no paga cashback otra vez · recuperar devuelve los 2.25 a la reserva sin firma del receptor · porcentaje 120 se rechaza.

**Limitaciones (las mismas que señala la guía):**
- `PermanentDelegate` es más amplio que una devolución: el comercio puede mover tokens de cualquier cuenta de ese mint y el titular no puede revocarlo.
- No hay comprobante por cobro: la recuperación es manual (cantidad o saldo), no se liga a un cobro específico.
- Atomicidad limitada: el programa no exige cashback; solo ocurre cuando el frontend lo agrega a la transacción.
- La configuración vive en `localStorage`; el mint y los saldos siguen en la red aunque se cambie de navegador.
- En `solana-test-validator` 3.0 la metadata de Token-2022 falla con *Failed to reallocate account data* si está activa la feature SIMD-0219 (`CxeBn9…eMocM`); la prueba local se corrió con `--deactivate-feature CxeBn9PVeeXbmjbNwLv6U4C6svNxnC4JX6mfkvgeMocM`.

### Día 3: NFTs con Metaplex Core (reconocimientos por cobro)

Guía del taller: [Taller 3: NFTs con Metaplex Core](https://waylearn.gitbook.io/solana-engineering-track-advanced/talleres/taller-3-nfts-con-metaplex-core-reconocimientos-por-compras)

El comercio crea una **colección de Metaplex Core** y, en cada cobro, el receptor recibe un **comprobante NFT** (un Asset de Core) **en la misma transacción que `validate_cashout` y el cashback**. Los cobros **1, 3 y 5** de cada wallet se llaman **"Reconocimiento N cobros"**. El programa de Rust y su IDL **no cambian**.

| Guía (registro de ventas) | Cashout |
|---|---|
| El negocio crea la colección con la URI de su metadata | El **comercio** crea "Reconocimientos <comercio>" en `/merchant` → *Reconocimientos del comercio* |
| Venta + reconocimiento al llegar a 1, 3 o 5 compras, en una sola transacción | **Cobro + cashback + comprobante** en una sola transacción; los cobros 1, 3 y 5 son reconocimientos |
| El contador de compras se lee de la cuenta del cliente | Cashout no guarda contador (la reserva se cierra al cobrarse): el número de cobro se calcula **contando los comprobantes de esa wallet en la colección** |
| Attributes + `PermanentFreezeDelegate` congelado | Igual: atributos `cobro`, `hito` y `reserva`; el comprobante nace congelado |
| Configuración en `localStorage` (`reconocimientos:<wallet>`) | Igual |
| Pendientes: clientes que cumplen un hito sin haberlo recibido se emiten aparte | No aplica: el comprobante se emite en el mismo cobro, así que no quedan hitos pendientes |
| URI HTTPS de máximo 200 caracteres | Máximo 100, para que la transacción del cobro quepa en 1232 bytes |

**Metadata:** [`docs/nft/metadata.json`](docs/nft/metadata.json) con la imagen [`docs/nft/reconocimiento.png`](docs/nft/reconocimiento.png), servidas desde GitHub (raw). Es la URI por defecto al crear la colección.

**Dependencias:** `@metaplex-foundation/mpl-core`, `umi`, `umi-bundle-defaults` y `umi-web3js-adapters`. Umi solo **arma** las instrucciones; la wallet del navegador firma con el wallet adapter, como en el resto de Cashout. Umi 1.6 necesita `@solana/web3.js` ≥ 1.99, así que se actualizó de 1.98.4 a 1.99.0 (misma versión mayor).

**Archivos:**

| Archivo | Responsabilidad |
|---|---|
| `web/lib/certificados.ts` | Funciones puras: `HITOS`, `nombreComprobante`, `siguienteCobro` (conteo por wallet), `proximoHito`, `yaTieneComprobante`, `uriMetadata` |
| `web/lib/certificadoCore.ts` | Instrucciones Core con Umi convertidas a web3.js: `ixsColeccion`, `ixsComprobante`, `leerEmitidos` |
| `web/lib/reconocimientos.ts` | Config en `localStorage`, `crearColeccion`, `leerComprobantes`, `agregarComprobanteAlCobro` |
| `web/components/Reconocimientos.tsx` | Vista: crear o usar colección, consultar comprobantes de una wallet (sin firma) y próximo hito |
| `web/components/MerchantCashout.tsx` | Agrega el comprobante a la transacción del cobro y muestra el reconocimiento emitido |
| `web/scripts/prueba-dia3.ts` | Prueba sin red (ver abajo) |

**Quién firma:** crear colección → comercio + keypair de la colección · cobro con comprobante → comercio + keypair del Asset nuevo · consultar → nadie. El receptor nunca firma.

**Prueba sin red** (`cd web && npx tsx scripts/prueba-dia3.ts`): hitos y nombres, conteo por wallet, conversión de la URI de GitHub, y la **transacción completa del cobro** (validate_cashout + cashback + comprobante): 2 firmantes y ~1,150 bytes de los 1,232 permitidos, dentro de la colección, con el owner y los atributos correctos.

**Qué guarda Core, qué verifica el programa y quién conserva el congelamiento:**
- **Metaplex Core** guarda cada comprobante en una sola cuenta (el Asset): nombre, propietario, referencia a la colección, URI y los plugins `Attributes` (`cobro`, `hito`, `reserva`) y `PermanentFreezeDelegate`. El JSON público (nombre, descripción e imagen) vive fuera de la cuenta, en la URI.
- **El programa de Cashout** verifica el cobro: que el comercio esté registrado y activo, que la reserva esté aprobada y vigente, y que se reparta el monto (99.75 % al comercio, 0.25 % a la tesorería). **No** verifica el comprobante ni el número de cobro: esos datos los escribe el comercio desde el frontend.
- **La autoridad de congelamiento** la conserva el comercio: el plugin usa la autoridad `UpdateAuthority`, que es la wallet del comercio que creó la colección. El comprobante nace congelado y solo el comercio puede descongelarlo. «Permanent» describe el plugin, no un bloqueo irreversible.

**Cuándo no se emite:**
- Si el comercio no tiene colección configurada, el cobro se hace sin comprobante.
- Si la reserva ya tiene comprobante en la colección, el frontend no la envía.
- Si se intenta cobrar otra vez la misma reserva, el programa rechaza `validate_cashout` y, como todo va en una transacción, tampoco se emite comprobante ni cashback.

**Instalación en Windows:** `web/.npmrc` activa `ignore-scripts` y `legacy-peer-deps`, así que basta con `npm install`. Sin `ignore-scripts`, la instalación falla porque `@stellar/stellar-sdk` (dependencia del adaptador Trezor) corre `yarn setup || true`. Next se actualizó a **14.2.35**, la versión corregida de la rama 14.x según el [aviso de seguridad de Next.js del 11 de diciembre de 2025](https://nextjs.org/blog/security-update-2025-12-11).

**Limitaciones:**
- La comprobación de duplicados y el conteo se hacen en el frontend antes de enviar; dos cobros simultáneos de la misma wallet podrían recibir el mismo número de cobro.
- Borrar la configuración local no borra la colección ni los comprobantes.
- El conteo depende de la colección: si se usa otra colección, el conteo empieza de nuevo.
- La transacción del cobro va cerca del límite de tamaño: por eso los atributos son cortos y la URI de metadata acepta máximo 100 caracteres.
- Como en el día 2, el programa no exige el comprobante: solo ocurre cuando el frontend lo agrega. Si se agrega, todo es atómico: no puede haber comprobante sin cobro.
- Leer los comprobantes usa `getProgramAccounts` sobre Metaplex Core; con el RPC público de Devnet puede llegar al límite de consultas (si pasa, recarga y reintenta).
- El comprobante ahora liga cada cobro con su reserva (atributo `reserva`), que era una de las limitaciones del día 2.

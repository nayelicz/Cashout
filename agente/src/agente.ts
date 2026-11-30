/**
 * Crea la instancia de Solana Agent Kit con el plugin Cashout.
 */
import "dotenv/config";

import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";
import { KeypairWallet, SolanaAgentKit } from "solana-agent-kit";

import CashoutPlugin from "./plugins/cashout";

export function crearAgenteSolana() {
  const rpcUrl = process.env.SOLANA_RPC_URL ?? process.env.RPC_URL ?? "https://api.devnet.solana.com";
  const secret = process.env.SOLANA_PRIVATE_KEY?.trim();
  // Todas las tools son de lectura: si no hay llave, basta una wallet efímera.
  const keypair = secret ? Keypair.fromSecretKey(bs58.decode(secret)) : Keypair.generate();
  const wallet = new KeypairWallet(keypair, rpcUrl);
  return new SolanaAgentKit(wallet, rpcUrl, {}).use(CashoutPlugin);
}

import { createWalletClient, custom, http, isAddress, type Address, type WalletClient } from "viem";
import { mnemonicToAccount } from "viem/accounts";
import { dotone } from "../network/dotone";
import type { Eip1193Provider } from "./connectors";

export const erc20Abi = [
  { type: "function", name: "name", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
  { type: "function", name: "symbol", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
  { type: "function", name: "decimals", stateMutability: "view", inputs: [], outputs: [{ type: "uint8" }] },
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "owner", type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "transfer", stateMutability: "nonpayable", inputs: [{ name: "to", type: "address" }, { name: "amount", type: "uint256" }], outputs: [{ type: "bool" }] },
] as const;

export function createTokenWalletClient(address: Address, phrase: string, externalProvider: Eip1193Provider | null): WalletClient {
  if (externalProvider) return createWalletClient({ account: address, chain: dotone, transport: custom(externalProvider) });
  if (!phrase) throw new Error("برای امضای انتقال، کیف پول داخلی را باز کن یا یک کیف پول خارجی متصل کن.");
  return createWalletClient({ account: mnemonicToAccount(phrase), chain: dotone, transport: http(dotone.rpcUrls.default.http[0]) });
}

export const isTokenAddress = (value: string): value is Address => isAddress(value);

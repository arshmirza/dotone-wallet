import { createPublicClient, createWalletClient, custom, formatUnits, http, isAddress, parseUnits, type Address, type Hash } from "viem";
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

export const isTokenAddress = (value: string): value is Address => isAddress(value);

export async function readErc20Token(tokenAddress: Address, owner: Address) {
  const publicClient = createPublicClient({ chain: dotone, transport: http(dotone.rpcUrls.default.http[0]) });
  const [name, symbol, decimals, rawBalance] = await Promise.all([
    publicClient.readContract({ address: tokenAddress, abi: erc20Abi, functionName: "name" }),
    publicClient.readContract({ address: tokenAddress, abi: erc20Abi, functionName: "symbol" }),
    publicClient.readContract({ address: tokenAddress, abi: erc20Abi, functionName: "decimals" }),
    publicClient.readContract({ address: tokenAddress, abi: erc20Abi, functionName: "balanceOf", args: [owner] }),
  ]);
  return { address: tokenAddress, name, symbol, decimals: Number(decimals), balance: formatUnits(rawBalance, Number(decimals)) };
}

export async function sendErc20Token(
  owner: Address, phrase: string, externalProvider: Eip1193Provider | null,
  tokenAddress: Address, recipient: Address, amount: string, decimals: number
): Promise<Hash> {
  const value = parseUnits(amount, decimals);
  if (value <= 0n) throw new Error("مقدار باید بیشتر از صفر باشد.");
  if (externalProvider) {
    const wallet = createWalletClient({ account: owner, chain: dotone, transport: custom(externalProvider) });
    return wallet.writeContract({ account: owner, address: tokenAddress, abi: erc20Abi, functionName: "transfer", args: [recipient, value] });
  }
  if (!phrase) throw new Error("کیف پول داخلی باز نیست؛ ابتدا آن را باز کن یا کیف پول خارجی متصل کن.");
  const account = mnemonicToAccount(phrase);
  const wallet = createWalletClient({ account, chain: dotone, transport: http(dotone.rpcUrls.default.http[0]) });
  return wallet.writeContract({ account, address: tokenAddress, abi: erc20Abi, functionName: "transfer", args: [recipient, value] });
}

import EthereumProvider from "@walletconnect/ethereum-provider";

export type Eip1193Provider = {
  request(args: { method: string; params?: unknown[] | Record<string, unknown> }): Promise<unknown>;
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
  disconnect?: () => Promise<void>;
};

declare global {
  interface Window { ethereum?: Eip1193Provider; }
}

const DOTONE_CHAIN_ID = "0x1f9";
const DOTONE_ADD_PARAMS = {
  chainId: DOTONE_CHAIN_ID,
  chainName: "DotOne Smart Chain",
  nativeCurrency: { name: "DOTO", symbol: "DOTO", decimals: 18 },
  rpcUrls: ["https://rpc.dotone.online"],
  blockExplorerUrls: ["https://dotscan.one"],
};

async function ensureDotOne(provider: Eip1193Provider) {
  const current = String(await provider.request({ method: "eth_chainId" })).toLowerCase();
  if (current === DOTONE_CHAIN_ID) return;
  try {
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: DOTONE_CHAIN_ID }] });
  } catch (error) {
    if ((error as { code?: number }).code !== 4902) throw error;
    await provider.request({ method: "wallet_addEthereumChain", params: [DOTONE_ADD_PARAMS] });
  }
}

async function getAccount(provider: Eip1193Provider) {
  const accounts = await provider.request({ method: "eth_requestAccounts" }) as string[];
  if (!Array.isArray(accounts) || !accounts[0]) throw new Error("هیچ آدرسی از کیف پول دریافت نشد.");
  return accounts[0] as `0x${string}`;
}

export async function connectInjectedWallet() {
  const provider = window.ethereum;
  if (!provider) throw new Error("کیف پول Injected در این مرورگر پیدا نشد.");
  await ensureDotOne(provider);
  const address = await getAccount(provider);
  return { provider, address, mode: "injected" as const };
}

export async function connectWalletConnect(projectId: string) {
  if (!projectId.trim()) throw new Error("WalletConnect Project ID وارد نشده است.");
  const wc = await EthereumProvider.init({
    projectId: projectId.trim(), chains: [505], optionalChains: [505],
    rpcMap: { 505: "https://rpc.dotone.online" }, showQrModal: true,
  });
  await wc.connect();
  const provider = wc as unknown as Eip1193Provider;
  await ensureDotOne(provider);
  const address = await getAccount(provider);
  return { provider, address, mode: "walletconnect" as const };
}

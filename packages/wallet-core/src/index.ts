import {
  JsonRpcProvider, Wallet, formatEther, parseEther,
  isAddress, type TransactionRequest
} from "ethers";

export const DOTONE = {
  name: "DotOne Smart Chain",
  chainId: 505,
  chainHex: "0x1f9",
  rpcUrl: "https://rpc.dotone.online",
  explorerUrl: "https://dotscan.one",
  nativeCurrency: { name: "DOTO", symbol: "DOTO", decimals: 18 }
} as const;

export const provider = () =>
  new JsonRpcProvider(DOTONE.rpcUrl, {
    name: DOTONE.name,
    chainId: DOTONE.chainId
  });

export function createWallet() {
  return Wallet.createRandom();
}

export async function encryptWallet(wallet: Wallet, password: string) {
  if (password.length < 12) throw new Error("Password must be at least 12 characters.");
  return wallet.encrypt(password);
}

export async function decryptWallet(json: string, password: string) {
  return Wallet.fromEncryptedJson(json, password);
}

export function importFromPhrase(phrase: string) {
  return Wallet.fromPhrase(phrase.trim());
}

export async function getNativeBalance(address: string) {
  if (!isAddress(address)) throw new Error("Invalid wallet address.");
  const p = provider();
  const [balance, blockNumber] = await Promise.all([
    p.getBalance(address),
    p.getBlockNumber()
  ]);
  return { formatted: formatEther(balance), blockNumber };
}

export async function sendDoto(wallet: Wallet, to: string, amount: string) {
  if (!isAddress(to)) throw new Error("Recipient address is invalid.");
  if (!amount || Number(amount) <= 0) throw new Error("Enter a valid amount.");
  const p = provider();
  const connected = wallet.connect(p);
  const tx: TransactionRequest = { to, value: parseEther(amount), chainId: DOTONE.chainId };
  const gas = await p.estimateGas({ ...tx, from: wallet.address });
  const fee = await p.getFeeData();
  return connected.sendTransaction({
    ...tx,
    gasLimit: gas * 120n / 100n,
    ...(fee.gasPrice ? { gasPrice: fee.gasPrice } : {})
  });
}

export function explorerAddress(address: string) {
  return `${DOTONE.explorerUrl}/address/${address}`;
}
export function explorerTx(hash: string) {
  return `${DOTONE.explorerUrl}/tx/${hash}`;
}

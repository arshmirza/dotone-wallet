import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Contract, HDNodeWallet, JsonRpcProvider, Mnemonic, WebSocketProvider, Wallet, formatUnits, getBytes, isAddress, parseEther } from 'ethers';
import { NET } from './theme';

export const provider = new JsonRpcProvider(NET.rpc);
export async function assertNetwork() {
  const network = await provider.getNetwork();
  if (Number(network.chainId) !== NET.chainId) {
    throw new Error(`Wrong network: expected chain ${NET.chainId}, received ${network.chainId}`);
  }
}
const KEY = 'wallet_phrase';
const PIN_HASH_KEY = 'dotone_pin_hash';
const PIN_SALT_KEY = 'dotone_pin_salt';

export const hasPin = async () => !!(await SecureStore.getItemAsync(PIN_HASH_KEY));
export async function setPin(pin: string) {
  if (!/^\d{4}$/.test(pin)) throw new Error('PIN must contain exactly 4 digits');
  const salt = Array.from(Crypto.getRandomBytes(16)).map((x: number) => x.toString(16).padStart(2, '0')).join('');
  const hash = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${salt}:${pin}`);
  await SecureStore.setItemAsync(PIN_SALT_KEY, salt, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  await SecureStore.setItemAsync(PIN_HASH_KEY, hash, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
}
export async function verifyPin(pin: string) {
  if (!/^\d{4}$/.test(pin)) return false;
  const [salt, saved] = await Promise.all([SecureStore.getItemAsync(PIN_SALT_KEY), SecureStore.getItemAsync(PIN_HASH_KEY)]);
  if (!salt || !saved) return false;
  const hash = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${salt}:${pin}`);
  return hash === saved;
}
export const newPhrase = () => Wallet.createRandom().mnemonic!.phrase;
export const validPhrase = (p: string) => Mnemonic.isValidMnemonic(p);
export const savePhrase = (p: string) => SecureStore.setItemAsync(KEY, p, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
export const loadPhrase = () => SecureStore.getItemAsync(KEY);
export const wipe = async () => {
  await SecureStore.deleteItemAsync(KEY);
  await SecureStore.deleteItemAsync(PIN_HASH_KEY);
  await SecureStore.deleteItemAsync(PIN_SALT_KEY);
  await AsyncStorage.multiRemove(['hist', 'tokens']);
};
export const addressOf = (p: string) => HDNodeWallet.fromPhrase(p).address;
export const fmt = (v: bigint, d = 18) => {
  const raw = formatUnits(v, d);
  const [whole, fraction = ''] = raw.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const decimals = fraction.slice(0, 6).replace(/0+$/, '');
  return decimals ? `${grouped}.${decimals}` : grouped;
};
export const balance = async (a: string) => { await assertNetwork(); return provider.getBalance(a); };
export { isAddress };

const get = async (k: string) => JSON.parse((await AsyncStorage.getItem(k)) || '[]');
export async function send(phrase: string, to: string, amount: string) {
  await assertNetwork();
  if (!isAddress(to)) throw new Error('Invalid address');
  if (!amount.trim() || !/^\d+(\.\d+)?$/.test(amount.trim()) || parseEther(amount) <= 0n) throw new Error('Enter a valid amount greater than zero');
  const w = HDNodeWallet.fromPhrase(phrase).connect(provider);
  const tx = await w.sendTransaction({ to, value: parseEther(amount) });
  const h = [{ hash: tx.hash, to, value: parseEther(amount).toString(), t: Date.now(), out: true }, ...(await get('hist'))].slice(0, 30);
  await AsyncStorage.setItem('hist', JSON.stringify(h));
  return tx;
}
export async function history(me: string) {
  const local = await get('hist');
  if (!NET.explorerApi) return local;
  try {
    const r = await (await fetch(`${NET.explorerApi}?module=account&action=txlist&address=${me}&sort=desc`)).json();
    return (r.result || []).slice(0, 30).map((x: any) => ({ hash: x.hash, to: x.to, value: x.value, t: Number(x.timeStamp) * 1000, out: x.from.toLowerCase() === me.toLowerCase() }));
  } catch { return local; }
}

const ABI = ['function balanceOf(address) view returns (uint256)', 'function decimals() view returns (uint8)', 'function symbol() view returns (string)', 'function name() view returns (string)'];
export async function addToken(addr: string) {
  if (!isAddress(addr)) throw new Error('Invalid contract address');
  await new Contract(addr, ABI, provider).symbol();
  const l = await get('tokens'); if (!l.includes(addr)) await AsyncStorage.setItem('tokens', JSON.stringify([...l, addr]));
}
export async function tokens(me: string) {
  const out: any[] = [];
  for (const a of await get('tokens')) {
    try { const c = new Contract(a, ABI, provider); const [n, s, d, b] = await Promise.all([c.name(), c.symbol(), c.decimals(), c.balanceOf(me)]); out.push({ a, n, s, v: fmt(b, Number(d)) }); } catch {}
  }
  return out;
}
export async function lookup(q: string) {
  q = q.trim();
  if (/^0x[0-9a-fA-F]{64}$/.test(q)) {
    const [tx, rc] = await Promise.all([provider.getTransaction(q), provider.getTransactionReceipt(q)]);
    if (!tx) throw new Error('Transaction not found');
    return { kind: 'tx', rows: [['Hash', tx.hash], ['From', tx.from], ['To', tx.to || 'Contract creation'], ['Value', `${fmt(tx.value)} ${NET.symbol}`], ['Block', String(tx.blockNumber ?? 'pending')], ['Status', rc ? (rc.status === 1 ? 'Success' : 'Failed') : 'Pending']] };
  }
  if (!isAddress(q)) throw new Error('Enter an address (0x…) or a transaction hash.');
  const [b, n, code] = await Promise.all([provider.getBalance(q), provider.getTransactionCount(q), provider.getCode(q)]);
  return { kind: 'addr', rows: [['Address', q], ['Balance', `${fmt(b)} ${NET.symbol}`], ['Transactions sent', String(n)], ['Type', code === '0x' ? 'Wallet' : 'Contract']] };
}
export function watch(cb: () => void) {
  let p: WebSocketProvider | undefined;
  let lastRun = 0;
  let closed = false;
  const onBlock = () => {
    const now = Date.now();
    if (closed || now - lastRun < 10000) return;
    lastRun = now;
    cb();
  };
  try {
    p = new WebSocketProvider(NET.ws);
    p.on('block', onBlock);
  } catch {
    // Initial balance load and pull-to-refresh remain available if WS is unreachable.
  }
  return () => {
    closed = true;
    try { p?.off('block', onBlock); p?.destroy(); } catch {}
  };
}


export async function dappSignMessage(phrase: string, message: string) {
  const signer = HDNodeWallet.fromPhrase(phrase);
  return signer.signMessage(message.startsWith('0x') ? getBytes(message) : message);
}
export async function dappSignTypedData(phrase: string, payload: string) {
  const signer = HDNodeWallet.fromPhrase(phrase);
  const data = JSON.parse(payload);
  const { EIP712Domain: _domain, ...types } = data.types || {};
  return signer.signTypedData(data.domain || {}, types, data.message || {});
}
export async function dappSendTransaction(phrase: string, tx: any) {
  await assertNetwork();
  const signer = HDNodeWallet.fromPhrase(phrase).connect(provider);
  if (tx.from && tx.from.toLowerCase() !== signer.address.toLowerCase()) throw new Error('DApp requested a different sender address');
  if (tx.chainId && Number(BigInt(tx.chainId)) !== NET.chainId) throw new Error('Wrong chain requested by DApp');
  const request: any = { to: tx.to, data: tx.data, value: tx.value ? BigInt(tx.value) : 0n };
  for (const key of ['gasLimit', 'gas', 'nonce', 'gasPrice', 'maxFeePerGas', 'maxPriorityFeePerGas']) {
    if (tx[key] != null) request[key === 'gas' ? 'gasLimit' : key] = BigInt(tx[key]);
  }
  return signer.sendTransaction(request);
}

export async function dappRpc(method: string, params: any[] = []) {
  await assertNetwork();
  const allowed = new Set(['eth_blockNumber','eth_getBalance','eth_getCode','eth_call','eth_estimateGas','eth_gasPrice','eth_getTransactionCount','eth_getBlockByNumber','eth_getBlockByHash','eth_getTransactionByHash','eth_getTransactionReceipt','eth_feeHistory','eth_chainId','net_version']);
  if (!allowed.has(method)) throw new Error('RPC method is not allowed');
  return provider.send(method, params);
}

const V3_FACTORY = '0x97dbc1528eba37d8c35ae54bd21f2c9fe08d6e5e';
const WRAPPED_DOTO = '0x044b2ED77214aeA517e811f5c80980511F8ff326';
export const WUSDT_ADDRESS = '0x9c4229D652f0D0D7CaDc11554aBFFA8C840798d8';
const FACTORY_ABI = ['function getPool(address tokenA,address tokenB,uint24 fee) view returns (address)'];
const POOL_ABI = ['function token0() view returns (address)','function token1() view returns (address)','function slot0() view returns (uint160 sqrtPriceX96,int24 tick,uint16 observationIndex,uint16 observationCardinality,uint16 observationCardinalityNext,uint8 feeProtocol,bool unlocked)','function liquidity() view returns (uint128)'];
const priceCache = new Map<string,{at:number;value:number|null}>();
export async function priceInWUSDT(tokenAddress: string) {
  const token = tokenAddress.toLowerCase();
  const cached = priceCache.get(token);
  if (cached && Date.now()-cached.at < 10000) return cached.value;
  await assertNetwork();
  const base = token === 'native' ? WRAPPED_DOTO : tokenAddress;
  const quoteContract = new Contract(WUSDT_ADDRESS, ABI, provider);
  const [baseDecimals, quoteDecimals, quoteSymbol] = await Promise.all([
    new Contract(base, ABI, provider).decimals(),
    quoteContract.decimals(),
    quoteContract.symbol()
  ]);
  if (String(quoteSymbol).toUpperCase() !== 'WUSDT') {
    throw new Error(`Quote token symbol mismatch: expected WUSDT, received ${quoteSymbol}`);
  }
  if (Number(baseDecimals) > 36 || Number(quoteDecimals) > 36) throw new Error('Unsupported token decimals');
  const factory = new Contract(V3_FACTORY, FACTORY_ABI, provider);
  let best: {price:number; liquidity:bigint} | null = null;
  for (const fee of [500, 3000, 10000]) {
    try {
      const poolAddress = await factory.getPool(base, WUSDT_ADDRESS, fee);
      if (!poolAddress || poolAddress === '0x0000000000000000000000000000000000000000') continue;
      const pool = new Contract(poolAddress, POOL_ABI, provider);
      const [token0, token1, slot, liquidity] = await Promise.all([pool.token0(), pool.token1(), pool.slot0(), pool.liquidity()]);
      if (liquidity === 0n) continue;
      const sqrt = BigInt(slot.sqrtPriceX96);
      const q192 = 1n << 192n;
      const scale = 10n ** 18n;
      let scaled: bigint;
      if (token0.toLowerCase() === base.toLowerCase() && token1.toLowerCase() === WUSDT_ADDRESS.toLowerCase()) {
        scaled = (sqrt*sqrt * (10n ** BigInt(Number(baseDecimals))) * scale) / (q192 * (10n ** BigInt(Number(quoteDecimals))));
      } else if (token1.toLowerCase() === base.toLowerCase() && token0.toLowerCase() === WUSDT_ADDRESS.toLowerCase()) {
        scaled = (q192 * (10n ** BigInt(Number(quoteDecimals))) * scale) / (sqrt*sqrt * (10n ** BigInt(Number(baseDecimals))));
      } else continue;
      const price = Number(scaled) / 1e18;
      if (Number.isFinite(price) && price > 0 && (!best || liquidity > best.liquidity)) best = {price,liquidity};
    } catch {}
  }
  const value = best?.price ?? null;
  priceCache.set(token,{at:Date.now(),value});
  return value;
}

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert } from 'react-native';
import { Core } from '@walletconnect/core';
import { WalletKit } from '@reown/walletkit';
import { buildApprovedNamespaces, getSdkError } from '@walletconnect/utils';
import * as X from './chain';

const PROJECT_ID = '6cec24c8c5d669d5540e2695391ba3a3';
const CHAIN_ID = 505;
const CHAIN = 'eip155:505';
const RPC_METHODS = [
  'eth_blockNumber','eth_getBalance','eth_getCode','eth_call','eth_estimateGas',
  'eth_gasPrice','eth_getTransactionCount','eth_getBlockByNumber','eth_getBlockByHash',
  'eth_getTransactionByHash','eth_getTransactionReceipt','eth_feeHistory'
];
const METHODS = [
  'eth_accounts','eth_requestAccounts','eth_chainId','net_version',
  ...RPC_METHODS,'personal_sign','eth_signTypedData_v4','eth_sendTransaction',
  'wallet_switchEthereumChain','wallet_addEthereumChain'
];

const storage = {
  getKeys: async () => Array.from(await AsyncStorage.getAllKeys()),
  getEntries: async <T = any>(): Promise<[string,T][]> => {
    const keys = await AsyncStorage.getAllKeys();
    const values = await AsyncStorage.multiGet(keys);
    return values.map(([key,value]) => [key, value == null ? undefined as T : JSON.parse(value) as T]);
  },
  setItem: async <T = any>(key: string, value: T) => AsyncStorage.setItem(key, JSON.stringify(value)),
  getItem: async <T = any>(key: string): Promise<T | undefined> => {
    const value = await AsyncStorage.getItem(key);
    return value == null ? undefined : JSON.parse(value) as T;
  },
  removeItem: async (key: string) => AsyncStorage.removeItem(key)
};

let kit: any;
let initPromise: Promise<any> | null = null;
let activeWallet: { phrase: string; address: string } | null = null;

const confirm = (title: string, message: string) => new Promise<boolean>(resolve => {
  Alert.alert(title, message, [
    { text: 'رد کردن', style: 'cancel', onPress: () => resolve(false) },
    { text: 'تأیید', onPress: () => resolve(true) }
  ], { cancelable: false });
});

function respond(topic: string, id: number, result?: unknown, error?: { code: number; message: string }) {
  return kit.respondSessionRequest({
    topic,
    response: error
      ? { id, jsonrpc: '2.0', error }
      : { id, jsonrpc: '2.0', result }
  });
}

async function handleProposal(event: any) {
  const appName = event.params?.proposer?.metadata?.name || 'DApp ناشناس';
  const appUrl = event.params?.proposer?.metadata?.url || 'آدرس نامشخص';
  Alert.alert('درخواست اتصال DApp', appName + '\n' + appUrl + '\n\nفقط شبکه DotOne (505) مجاز است.', [
    { text: 'رد درخواست', style: 'cancel', onPress: async () => {
      try { await kit.rejectSession({ id: event.id, reason: getSdkError('USER_REJECTED') }); } catch {}
    }},
    { text: 'اتصال', onPress: async () => {
      try {
        if (!activeWallet) throw new Error('کیف پول باز نیست.');
        const namespaces = buildApprovedNamespaces({
          proposal: event.params,
          supportedNamespaces: {
            eip155: {
              chains: [CHAIN],
              methods: METHODS,
              events: ['accountsChanged','chainChanged'],
              accounts: [CHAIN + ':' + activeWallet.address]
            }
          }
        });
        await kit.approveSession({ id: event.id, namespaces });
        Alert.alert('متصل شد', appName + ' اکنون به حساب عمومی شما روی DotOne دسترسی دارد.');
      } catch (error: any) {
        try { await kit.rejectSession({ id: event.id, reason: getSdkError('USER_REJECTED') }); } catch {}
        Alert.alert('اتصال ناموفق', error?.message || 'این DApp شبکه پشتیبانی‌شده‌ای درخواست نکرده است.');
      }
    }}
  ], { cancelable: false });
}

async function handleRequest(event: any) {
  const { id, topic, params } = event;
  const request = params?.request || {};
  const method = request.method;
  try {
    if (!activeWallet) throw Object.assign(new Error('کیف پول قفل است.'), { code: 4100 });
    if (params.chainId !== CHAIN) throw Object.assign(new Error('فقط شبکه DotOne با شناسه 505 پشتیبانی می‌شود.'), { code: 4901 });
    let result: any;
    switch (method) {
      case 'eth_accounts':
      case 'eth_requestAccounts':
        result = [activeWallet.address]; break;
      case 'eth_chainId': result = '0x1f9'; break;
      case 'net_version': result = '505'; break;
      case 'wallet_switchEthereumChain':
      case 'wallet_addEthereumChain': {
        const requested = Number(BigInt(request.params?.[0]?.chainId || '0x0'));
        if (requested !== CHAIN_ID) throw Object.assign(new Error('DotOne Mainnet (505) تنها شبکه فعال است.'), { code: 4902 });
        result = null; break;
      }
      case 'personal_sign': {
        const [first,second] = request.params || [];
        const firstIsAddress = typeof first === 'string' && first.toLowerCase() === activeWallet.address.toLowerCase();
        const requestedAddress = firstIsAddress ? first : second;
        const message = firstIsAddress ? second : first;
        if (typeof requestedAddress !== 'string' || requestedAddress.toLowerCase() !== activeWallet.address.toLowerCase()) throw new Error('آدرس درخواست با حساب فعال مطابقت ندارد.');
        const ok = await confirm('تأیید امضای پیام', 'سایت: ' + (event.verifyContext?.verified?.origin || 'DApp متصل') + '\n\nاین امضا تراکنش مالی نیست؛ متن را بررسی کنید:\n' + String(message).slice(0,300));
        if (!ok) throw Object.assign(new Error('کاربر درخواست امضا را رد کرد.'), { code: 4001 });
        result = await X.dappSignMessage(activeWallet.phrase, String(message)); break;
      }
      case 'eth_signTypedData_v4': {
        const [address,raw] = request.params || [];
        if (String(address).toLowerCase() !== activeWallet.address.toLowerCase()) throw new Error('آدرس درخواست با حساب فعال مطابقت ندارد.');
        const typed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (typed?.domain?.chainId != null && Number(typed.domain.chainId) !== CHAIN_ID) throw new Error('Chain ID داخل داده امضا با DotOne (505) مطابقت ندارد.');
        const ok = await confirm('تأیید امضای داده', 'سایت: ' + (event.verifyContext?.verified?.origin || 'DApp متصل') + '\n\nداده ساختاریافته را فقط در صورت اعتماد به سایت امضا کنید.');
        if (!ok) throw Object.assign(new Error('کاربر درخواست امضا را رد کرد.'), { code: 4001 });
        result = await X.dappSignTypedData(activeWallet.phrase, typeof raw === 'string' ? raw : JSON.stringify(raw)); break;
      }
      case 'eth_sendTransaction': {
        const tx = request.params?.[0] || {};
        const ok = await confirm('تأیید تراکنش', 'به: ' + (tx.to || 'ایجاد قرارداد') + '\nمقدار (wei): ' + (tx.value || '0') + '\nشبکه: DotOne · 505\n\nقبل از تأیید مقصد و مقدار را بررسی کنید.');
        if (!ok) throw Object.assign(new Error('کاربر تراکنش را رد کرد.'), { code: 4001 });
        const sent = await X.dappSendTransaction(activeWallet.phrase, tx);
        result = sent.hash; break;
      }
      default:
        if (RPC_METHODS.includes(method)) result = await X.dappRpc(method, request.params || []);
        else throw Object.assign(new Error('متد پشتیبانی نمی‌شود: ' + method), { code: 4200 });
    }
    await respond(topic,id,result);
  } catch (error: any) {
    await respond(topic,id,undefined,{ code: error?.code || -32000, message: error?.message || 'درخواست ناموفق بود.' });
  }
}

export async function initializeWalletKit(phrase: string, address: string) {
  activeWallet = { phrase, address };
  if (kit) return kit;
  if (!initPromise) {
    initPromise = (async () => {
      const core = new Core({ projectId: PROJECT_ID, storage });
      const instance = await WalletKit.init({
        core,
        metadata: {
          name: 'DotOne Wallet',
          description: 'Non-custodial wallet for DotOne Smart Chain',
          url: 'https://arshmirza.github.io/dotone-wallet/',
          icons: ['https://arshmirza.github.io/dotone-wallet/dotone-logo.png']
        }
      });
      kit = instance;
      kit.on('session_proposal', handleProposal);
      kit.on('session_request', handleRequest);
      kit.on('session_delete', () => Alert.alert('اتصال پایان یافت', 'نشست WalletConnect حذف شد.'));
      return kit;
    })().catch(error => { initPromise = null; throw error; });
  }
  return initPromise;
}

export async function pairWalletConnect(uri: string, phrase: string, address: string) {
  if (!uri.startsWith('wc:')) throw new Error('WalletConnect URI نامعتبر است.');
  const instance = await initializeWalletKit(phrase,address);
  await instance.pair({ uri });
}

export function getWalletConnectSessions() {
  return kit ? Object.values(kit.getActiveSessions()) : [];
}

export function clearActiveWallet() {
  activeWallet = null;
}

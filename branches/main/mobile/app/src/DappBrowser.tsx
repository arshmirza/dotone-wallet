import React, { useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { C, NET } from './theme';
import * as X from './chain';
import { pairWalletConnect } from './WalletKitManager';

const BRIDGE = `
(function () {
  if (window.ethereum && window.ethereum.isDotOneWallet) return;
  let nextId = 1;
  const pending = new Map();
  function request(method, params) {
    return new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve: value => {
        if ((method === 'eth_requestAccounts' || method === 'eth_accounts') && Array.isArray(value)) provider.selectedAddress = value[0] || null;
        resolve(value);
      }, reject });
      window.ReactNativeWebView.postMessage(JSON.stringify({ id, method, params: params || [] }));
    });
  }
  window.__dotoneResolve = function (id, result, error) {
    const p = pending.get(id); if (!p) return;
    pending.delete(id);
    if (error) p.reject(Object.assign(new Error(error.message || 'Request rejected'), { code: error.code || -32603 }));
    else p.resolve(result);
  };
  const listeners = {};
  const provider = {
    isDotOneWallet: true, isMetaMask: false, chainId: '0x1f9', networkVersion: '505',
    selectedAddress: null,
    request: ({ method, params }) => request(method, params),
    send: (method, params) => request(typeof method === 'string' ? method : method.method, params || (typeof method === 'object' ? method.params : [])),
    sendAsync: (payload, callback) => request(payload.method, payload.params).then(result => callback(null, { id: payload.id, jsonrpc: '2.0', result })).catch(error => callback(error, null)),
    on: (event, callback) => { (listeners[event] ||= []).push(callback); },
    removeListener: (event, callback) => { listeners[event] = (listeners[event] || []).filter(x => x !== callback); },
    emit: (event, value) => (listeners[event] || []).forEach(fn => fn(value))
  };
  window.__dotoneEmit = (event, value) => provider.emit(event, value);
  window.ethereum = provider;
  window.dispatchEvent(new Event('ethereum#initialized'));
  window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: {
    info: { uuid: 'dotone-wallet-mobile', name: 'DotOne Wallet', icon: 'https://arshmirza.github.io/dotone-wallet/dotone-logo.png', rdns: 'online.dotone.wallet' },
    provider
  }}));
  window.addEventListener('eip6963:requestProvider', () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: {
    info: { uuid: 'dotone-wallet-mobile', name: 'DotOne Wallet', icon: 'https://arshmirza.github.io/dotone-wallet/dotone-logo.png', rdns: 'online.dotone.wallet' }, provider
  }})));
})();
true;
`;

const ask = (title: string, message: string) => new Promise<boolean>(resolve =>
  Alert.alert(title, message, [
    { text: 'Reject', style: 'cancel', onPress: () => resolve(false) },
    { text: 'Approve', onPress: () => resolve(true) }
  ], { cancelable: false })
);

export default function DappBrowser({ phrase, me }: { phrase: string; me: string }) {
  const web = useRef<any>(null);
  const [url, setUrl] = useState('https://chainlist.org');
  const [input, setInput] = useState('https://chainlist.org');
  const [connected, setConnected] = useState(false);
  const [connectedOrigin, setConnectedOrigin] = useState('');
  const [title, setTitle] = useState('DApp Browser');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');



  const go = () => {
    let target = input.trim();
    if (!/^https:\/\//i.test(target)) target = 'https://' + target;
    try { const parsed = new URL(target); if (!['https:'].includes(parsed.protocol)) throw new Error(); setUrl(parsed.toString()); setError(''); }
    catch { setError('Only secure HTTPS websites are allowed.'); }
  };
  const respond = (id: number, result?: any, error?: { code: number; message: string }) => {
    const js = `window.__dotoneResolve && window.__dotoneResolve(${JSON.stringify(id)}, ${JSON.stringify(result === undefined ? null : result)}, ${JSON.stringify(error || null)});`;
    web.current?.injectJavaScript(js + 'true;');
  };
  const currentOrigin = () => { try { return new URL(url).origin; } catch { return ''; } };
  const isCurrentOriginConnected = () => connected && !!currentOrigin() && connectedOrigin === currentOrigin();
  const onMessage = async (event: any) => {
    let msg: any;
    try { msg = JSON.parse(event.nativeEvent.data); } catch { return; }
    const { id, method, params = [] } = msg;
    try {
      let result: any;
      switch (method) {
        case 'eth_requestAccounts': {
          const origin = currentOrigin();
          const alreadyApproved = isCurrentOriginConnected();
          const ok = alreadyApproved || await ask('Connect to website?', `${origin} wants to view your public wallet address:\n${me}`);
          if (!ok) return respond(id, null, { code: 4001, message: 'User rejected connection' });
          setConnected(true); setConnectedOrigin(origin); result = [me]; break;
        }
        case 'eth_accounts': result = isCurrentOriginConnected() ? [me] : []; break;
        case 'eth_chainId': result = '0x1f9'; break;
        case 'net_version': result = '505'; break;
        case 'wallet_switchEthereumChain':
          if (Number(BigInt(params[0]?.chainId || '0x0')) !== NET.chainId) throw Object.assign(new Error('This wallet supports DotOne Mainnet (Chain ID 505) only.'), { code: 4902 });
          result = null; break;
        case 'wallet_addEthereumChain':
          if (Number(BigInt(params[0]?.chainId || '0x0')) !== NET.chainId) throw new Error('Only DotOne Mainnet can be added in this wallet.');
          result = null; break;
        case 'personal_sign': {
          if (!isCurrentOriginConnected()) throw Object.assign(new Error('Connect this website to the wallet first'), { code: 4100 });
          const address = params.find((x: any) => typeof x === 'string' && /^0x[0-9a-fA-F]{40}$/.test(x));
          if (!address || address.toLowerCase() !== me.toLowerCase()) throw Object.assign(new Error('Requested account does not match the connected wallet'), { code: 4100 });
          const data = params.find((x: any) => typeof x === 'string' && x.startsWith('0x') && x.length !== 42) || '';
          if (!await ask('Approve message signature?', `Website: ${new URL(url).hostname}\n\nThis signs a message; it does not send funds.\n\n${data.slice(0, 180)}`)) throw Object.assign(new Error('User rejected signature'), { code: 4001 });
          result = await X.dappSignMessage(phrase, data); break;
        }
        case 'eth_signTypedData_v4': {
          if (!isCurrentOriginConnected()) throw Object.assign(new Error('Connect this website to the wallet first'), { code: 4100 });
          if (String(params[0]).toLowerCase() !== me.toLowerCase()) throw Object.assign(new Error('Requested account does not match the connected wallet'), { code: 4100 });
          const typed = typeof params[1] === 'string' ? JSON.parse(params[1]) : params[1];
          if (typed?.domain?.chainId != null && Number(typed.domain.chainId) !== NET.chainId) throw new Error('Typed-data chain ID does not match DotOne (505).');
          if (!await ask('Approve typed-data signature?', `Website: ${currentOrigin()}\nReview the request carefully. Signing may authorize off-chain actions.`)) throw Object.assign(new Error('User rejected signature'), { code: 4001 });
          result = await X.dappSignTypedData(phrase, typeof params[1] === 'string' ? params[1] : JSON.stringify(params[1])); break;
        }
        case 'eth_sendTransaction': {
          if (!isCurrentOriginConnected()) throw Object.assign(new Error('Connect this website to the wallet first'), { code: 4100 });
          const tx = params[0] || {};
          if (!await ask('Confirm transaction', `Website: ${new URL(url).hostname}\nTo: ${tx.to || 'Contract creation'}\nValue: ${tx.value || '0'} wei\n\nOnly approve if you trust this request.`)) throw Object.assign(new Error('User rejected transaction'), { code: 4001 });
          const sent = await X.dappSendTransaction(phrase, tx); result = sent.hash; break;
        }
        default:
          if (method.startsWith('eth_') || method === 'net_version') result = await X.dappRpc(method, params);
          else throw Object.assign(new Error('Unsupported wallet method: ' + method), { code: 4200 });
      }
      respond(id, result);
    } catch (e: any) { respond(id, null, { code: e.code || -32603, message: e.shortMessage || e.message || 'Request failed' }); }
  };

  const handleNavigation = (request: { url: string }) => {
    const raw = request.url;
    if (raw.startsWith('wc:')) {
      void pairWalletConnect(raw, phrase, me).catch((e: any) => Alert.alert('WalletConnect', e?.message || 'Pairing failed.'));
      return false;
    }
    try {
      const parsed = new URL(raw);
      const wcUri = parsed.searchParams.get('uri');
      if (wcUri?.startsWith('wc:')) {
        void pairWalletConnect(wcUri, phrase, me).catch((e: any) => Alert.alert('WalletConnect', e?.message || 'Pairing failed.'));
        return false;
      }
      return parsed.protocol === 'https:' || parsed.protocol === 'about:';
    } catch { return false; }
  };

  const shortcuts = [
    { label: 'Chainlist', url: 'https://chainlist.org' },
    { label: 'DotOne Swap', url: 'https://swap.dotone.online/trade' },
    { label: 'DotScan', url: 'https://dotscan.one' }
  ];
  return <View style={b.root}>
    <View style={b.toolbar}>
      <Pressable onPress={() => web.current?.goBack()} style={b.tool}><Text style={b.toolText}>‹</Text></Pressable>
      <Pressable onPress={() => web.current?.goForward()} style={b.tool}><Text style={b.toolText}>›</Text></Pressable>
      <TextInput value={input} onChangeText={setInput} onSubmitEditing={go} autoCapitalize="none" keyboardType="url" returnKeyType="go" style={b.address} placeholder="https://…" placeholderTextColor={C.sub}/>
      <Pressable onPress={go} style={b.go}><Text style={b.goText}>Go</Text></Pressable>
    </View>
    <View style={b.shortcutRow}>{shortcuts.map(x => <Pressable key={x.label} onPress={() => { setInput(x.url); setUrl(x.url); setConnected(false); setConnectedOrigin(''); }} style={b.shortcut}><Text style={b.shortcutText}>{x.label}</Text></Pressable>)}</View>
    <View style={b.status}><Text style={b.statusText} numberOfLines={1}>{title}</Text><Text style={[b.connected, { color: connected ? C.accent : C.sub }]}>{connected ? 'Connected' : 'Not connected'}</Text></View>
    {loading && <View style={b.loading}><Text style={b.loadingText}>Loading secure page…</Text></View>}
    {!!error && <Text style={b.error}>{error}</Text>}
    <WebView ref={web} source={{ uri: url }} onLoadStart={() => setLoading(true)} onLoadEnd={() => setLoading(false)}
      onNavigationStateChange={(nav: any) => {
        setTitle(nav.title || nav.url); setInput(nav.url); setUrl(nav.url);
        try {
          const nextOrigin = new URL(nav.url).origin;
          if (connectedOrigin && nextOrigin !== connectedOrigin) { setConnected(false); setConnectedOrigin(''); }
        } catch { setConnected(false); setConnectedOrigin(''); }
      }}
      onMessage={onMessage} injectedJavaScriptBeforeContentLoaded={BRIDGE}
      javaScriptEnabled domStorageEnabled sharedCookiesEnabled={false} thirdPartyCookiesEnabled={false}
      mixedContentMode="never" allowsBackForwardNavigationGestures
      onShouldStartLoadWithRequest={handleNavigation}
      onOpenWindow={({ nativeEvent }: any) => { try { const next = new URL(nativeEvent.targetUrl); if (next.protocol === 'https:') { setUrl(next.toString()); setInput(next.toString()); setConnected(false); setConnectedOrigin(''); } } catch { Alert.alert('Blocked popup', 'Only secure HTTPS pages can be opened.'); } }}
      setSupportMultipleWindows={false}
      onError={() => { setLoading(false); setError('Could not load this page. Check your connection.'); }}
      style={b.web} />
    <View style={b.footer}><Text style={b.footerText}>DotOne · Chain ID 505</Text><Text style={b.footerAddress}>{me.slice(0, 8)}…{me.slice(-6)}</Text><Pressable onPress={() => { setConnected(false); setConnectedOrigin(''); web.current?.injectJavaScript("window.ethereum && (window.ethereum.selectedAddress = null); window.__dotoneEmit && window.__dotoneEmit('accountsChanged', []); true;"); setError('Wallet disconnected from the current DApp.'); }}><Text style={b.disconnect}>Disconnect</Text></Pressable></View>
  </View>;
}

const b = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: 10, backgroundColor: C.card },
  tool: { width: 30, alignItems: 'center' }, toolText: { color: C.text, fontSize: 26 },
  address: { flex: 1, color: C.text, backgroundColor: C.bg, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 9, fontSize: 13 },
  go: { paddingHorizontal: 12, paddingVertical: 10, backgroundColor: C.accent, borderRadius: 9 }, goText: { color: '#101411', fontWeight: '700' },
  shortcutRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 10, paddingVertical: 8 },
  shortcut: { backgroundColor: C.card, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 7 }, shortcutText: { color: C.text, fontSize: 12 },
  status: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 7, borderBottomWidth: 1, borderColor: C.line },
  statusText: { color: C.sub, fontSize: 11, flex: 1 }, connected: { fontSize: 11, fontWeight: '700' },
  web: { flex: 1, backgroundColor: C.bg }, loading: { padding: 6 }, loadingText: { color: C.sub, textAlign: 'center', fontSize: 11 },
  error: { color: C.err, padding: 6 }, footer: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 10, backgroundColor: C.card },
  footerText: { color: C.sub, fontSize: 11 }, footerAddress: { color: C.text, fontSize: 11 }, disconnect: { color: C.accent, fontSize: 11, fontWeight: '700' }
});

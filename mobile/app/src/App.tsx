import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Modal, Pressable, RefreshControl, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import * as LA from 'expo-local-authentication';
import * as Clipboard from 'expo-clipboard';
import QRCode from 'react-native-qrcode-svg';
import { C, NET } from './theme';
import * as X from './chain';
import DappBrowser from './DappBrowser';
import { clearActiveWallet, initializeWalletKit, pairWalletConnect } from './WalletKitManager';

const auth = async (why: string) => (!(await LA.isEnrolledAsync()) ? true : (await LA.authenticateAsync({ promptMessage: why })).success);
const Btn = ({ t, onPress, ghost, off }: any) => (
  <Pressable onPress={off ? undefined : onPress} style={[s.btn, ghost && s.ghost, off && { opacity: 0.4 }]}><Text style={s.bt}>{t}</Text></Pressable>);
const Box = ({ children }: any) => <SafeAreaView style={s.root}><ScrollView contentContainerStyle={s.pad}>{children}</ScrollView></SafeAreaView>;
const Words = ({ p }: any) => <View style={s.grid}>{p.split(' ').map((w: string, i: number) => <Text key={i} style={s.word}>{i + 1}. {w}</Text>)}</View>;
const In = (p: any) => <TextInput style={s.in} autoCapitalize="none" autoCorrect={false} placeholderTextColor={C.sub} {...p} />;

export default function App() {
  const [phase, setPhase] = useState('boot'); const [phrase, setPhrase] = useState('');
  useEffect(() => { X.loadPhrase().then(async (p) => {
    if (p) { setPhrase(p); setPhase(await X.hasPin() ? 'locked' : 'pinSetup'); }
    else setPhase('onboard');
  }).catch(() => setPhase('onboard')); }, []);
  if (phase === 'boot') return <Box><ActivityIndicator color={C.accent} /></Box>;
  if (phase === 'onboard') return <Onboard done={(p: string) => { setPhrase(p); setPhase('pinSetup'); }} />;
  if (phase === 'pinSetup') return <PinSetup done={() => setPhase('ready')} />;
  if (phase === 'locked') return <Lock ok={() => setPhase('ready')} />;
  return <Main phrase={phrase} wiped={() => { clearActiveWallet(); setPhrase(''); setPhase('onboard'); }} />;
}

function PinSetup({ done }: any) {
  const [pin, setPinValue] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [first, setFirst] = useState('');
  const submit = async () => {
    if (!/^\d{4}$/.test(pin)) return Alert.alert('Invalid PIN', 'Choose exactly four digits.');
    if (!confirm) { setFirst(pin); setPinValue(''); setConfirm(true); return; }
    if (pin !== first) { setFirst(''); setPinValue(''); setConfirm(false); return Alert.alert('PIN mismatch', 'The two PINs did not match. Try again.'); }
    try { await X.setPin(pin); done(); } catch (e: any) { Alert.alert('Could not save PIN', e.message); }
  };
  return <Box><Text style={s.h1}>Create your PIN</Text>
    <Text style={s.sub}>{confirm ? 'Enter the same four digits again.' : 'Choose a four-digit PIN to unlock your wallet.'}</Text>
    <In value={pin} onChangeText={v => setPinValue(v.replace(/\D/g, '').slice(0,4))} keyboardType="number-pad" secureTextEntry maxLength={4} placeholder="••••" />
    <Btn t={confirm ? 'Confirm PIN' : 'Continue'} onPress={submit} />
  </Box>;
}

function Lock({ ok }: any) {
  const [pin, setPinValue] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (pin.length !== 4 || busy) return;
    setBusy(true);
    const valid = await X.verifyPin(pin);
    setBusy(false);
    if (valid) ok();
    else { setPinValue(''); Alert.alert('Incorrect PIN', 'Please try again.'); }
  };
  return <Box><Text style={s.h1}>{NET.name} Wallet</Text>
    <Text style={s.sub}>Enter your four-digit PIN</Text>
    <In value={pin} onChangeText={v => setPinValue(v.replace(/\D/g, '').slice(0,4))} keyboardType="number-pad" secureTextEntry maxLength={4} placeholder="••••" />
    <Btn t={busy ? 'Checking…' : 'Unlock'} off={busy || pin.length !== 4} onPress={go} />
  </Box>;
}

function Onboard({ done }: any) {
  const [mode, setMode] = useState('menu'); const [p, setP] = useState(''); const [txt, setTxt] = useState('');
  const save = async (x: string) => { await X.savePhrase(x); done(x); };
  if (mode === 'new') return <Box><Text style={s.h1}>Your recovery phrase</Text>
    <Text style={s.sub}>Write these 12 words down in order and keep them offline. Anyone with them controls your funds. We can't recover them.</Text>
    <Words p={p} /><Btn t="I've written them down" onPress={() => save(p)} /></Box>;
  if (mode === 'import') return <Box><Text style={s.h1}>Import wallet</Text>
    <In multiline style={[s.in, { height: 120 }]} placeholder="12-word recovery phrase" value={txt} onChangeText={setTxt} />
    <Btn t="Import" onPress={() => { const x = txt.trim().toLowerCase().split(/\s+/).join(' '); X.validPhrase(x) ? save(x) : Alert.alert('Invalid recovery phrase', 'Enter all words in order, separated by spaces.'); }} />
    <Btn ghost t="Back" onPress={() => setMode('menu')} /></Box>;
  return <Box><Text style={s.h1}>{NET.name} Wallet</Text><Text style={s.sub}>You hold the keys. Nothing leaves your phone.</Text>
    <Btn t="Create new wallet" onPress={() => { setP(X.newPhrase()); setMode('new'); }} /><Btn ghost t="I already have a wallet" onPress={() => setMode('import')} /></Box>;
}

function Main({ phrase, wiped }: any) {
  const [tab, setTab] = useState('home'); const [modal, setModal] = useState('');
  const me = React.useMemo(() => X.addressOf(phrase), [phrase]);
  useEffect(() => {
    void initializeWalletKit(phrase, me).catch((e: any) => Alert.alert('WalletKit', e?.message || 'WalletConnect initialization failed.'));
    const handleUrl = (raw: string | null) => {
      if (!raw) return;
      try {
        const uri = new URL(raw).searchParams.get('uri');
        if (uri?.startsWith('wc:')) void pairWalletConnect(uri, phrase, me).catch((e: any) => Alert.alert('WalletConnect', e?.message || 'Pairing failed.'));
      } catch { /* Ignore unrelated app links. */ }
    };
    void Linking.getInitialURL().then(handleUrl);
    const subscription = Linking.addEventListener('url', ({ url }) => handleUrl(url));
    return () => subscription.remove();
  }, [phrase, me]);
  const [d, setD] = useState<any>({}); const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBusy(true);
    try { const [b, h, t] = await Promise.all([X.balance(me), X.history(me), X.tokens(me)]);
      const p = await X.priceInWUSDT('native').catch(() => null);
      const priced = await Promise.all(t.map(async (token: any) => ({ ...token, price: await X.priceInWUSDT(token.a).catch(() => null) })));
      setD({ b, h, t: priced, p }); }
    catch (e: any) { setD((p: any) => ({ ...p, err: 'Network unreachable. Pull down to retry.' })); }
    setBusy(false);
  }, [me]);
  useEffect(() => { load(); return X.watch(load); }, [load]);
  const body: any = {
    home: <>
      <Text style={s.sub}>Balance</Text>
      <Text style={s.big}>{d.b !== undefined ? X.fmt(d.b) : '…'} {NET.symbol}</Text>
      <Text style={s.sub}>{d.p !== undefined && d.p !== null && d.b !== undefined ? `≈ ${(Number(X.fmt(d.b).replace(/,/g,''))*d.p).toLocaleString(undefined,{maximumFractionDigits:4})} WUSDT · 1 ${NET.symbol} = ${d.p.toLocaleString(undefined,{maximumFractionDigits:8})} WUSDT` : 'WUSDT pool price unavailable'}</Text>
      {d.err ? <Text style={{ color: C.err }}>{d.err}</Text> : null}
      <View style={s.row}><Btn t="Send" onPress={() => setModal('send')} /><Btn ghost t="Receive" onPress={() => setModal('recv')} /></View>
      <Text style={s.h2}>Activity</Text>
      {(d.h || []).map((x: any) => (
        <Pressable key={x.hash} style={s.item} onPress={() => NET.explorerTx && Linking.openURL(NET.explorerTx + x.hash)}>
          <View style={{ flex: 1 }}><Text style={s.t}>{x.out ? 'Sent' : 'Received'}</Text><Text style={s.sub} numberOfLines={1}>{x.to}</Text></View>
          <Text style={[s.t, !x.out && { color: C.ok }]}>{x.out ? '-' : '+'}{X.fmt(BigInt(x.value))}</Text></Pressable>))}
      {!d.h?.length && <Text style={s.sub}>No transactions yet. Pull down to refresh.</Text>}
    </>,
    tokens: <Tokens list={d.t} me={me} reload={load} />,
    apps: <DappBrowser phrase={phrase} me={me} />,
    settings: <Settings me={me} phrase={phrase} wiped={wiped} />,
  };
  return (
    <SafeAreaView style={s.root}>
      {tab === 'apps'
        ? <View style={{ flex: 1 }}>{body[tab]}</View>
        : <ScrollView contentContainerStyle={s.pad} refreshControl={<RefreshControl refreshing={busy} onRefresh={load} tintColor={C.accent} />}>{body[tab]}</ScrollView>}
      <View style={s.tabs}>{['home', 'tokens', 'apps', 'settings'].map((t) => (
        <Pressable key={t} onPress={() => setTab(t)} style={{ flex: 1, padding: 14 }}><Text style={[s.tab, tab === t && { color: C.accent }]}>{t === 'apps' ? 'App' : t[0].toUpperCase() + t.slice(1)}</Text></Pressable>))}</View>
      <Modal visible={modal === 'send'} animationType="slide"><Send phrase={phrase} close={() => { setModal(''); load(); }} /></Modal>
      <Modal visible={modal === 'recv'} animationType="slide"><Receive me={me} close={() => setModal('')} /></Modal>
    </SafeAreaView>);
}

function Send({ phrase, close }: any) {
  const [to, setTo] = useState(''); const [amt, setAmt] = useState(''); const [wait, setWait] = useState(false);
  const go = () => {
    if (!X.isAddress(to.trim())) return Alert.alert('Invalid address', 'Check the address and try again.');
    if (!(Number(amt) > 0)) return Alert.alert('Invalid amount', 'Enter an amount greater than 0.');
    Alert.alert('Confirm transfer', `Send ${amt} ${NET.symbol} on ${NET.name} (chain ${NET.chainId}) to\n${to.trim()}`, [{ text: 'Cancel', style: 'cancel' }, { text: 'Send', onPress: async () => {
      if (!(await auth('Confirm transfer'))) return;
      setWait(true);
      try { const tx = await X.send(phrase, to.trim(), amt); Alert.alert('Submitted', 'Hash:\n' + tx.hash, [{ text: 'OK', onPress: close }]); }
      catch (e: any) { Alert.alert('Transfer failed', e.shortMessage || e.message); } finally { setWait(false); }
    } }]);
  };
  return <Box><Text style={s.h1}>Send {NET.symbol}</Text>
    <In placeholder="Recipient address (0x…)" value={to} onChangeText={setTo} />
    <In keyboardType="decimal-pad" placeholder="Amount" value={amt} onChangeText={setAmt} />
    <Btn t={wait ? 'Sending…' : 'Review and send'} off={wait} onPress={go} /><Btn ghost t="Cancel" onPress={close} /></Box>;
}

function Receive({ me, close }: any) {
  return <Box><Text style={s.h1}>Receive</Text>
    <View style={{ alignSelf: 'center', backgroundColor: '#fff', padding: 16, borderRadius: 16, marginVertical: 20 }}><QRCode value={me} size={200} /></View>
    <Text style={[s.t, { textAlign: 'center' }]} selectable>{me}</Text>
    <Btn t="Copy address" onPress={() => Clipboard.setStringAsync(me)} /><Btn ghost t="Close" onPress={close} /></Box>;
}

function Tokens({ list, reload }: any) {
  const [a, setA] = useState('');
  return <><Text style={s.h2}>Tokens</Text>
    {(list || []).map((t: any) => <View key={t.a} style={s.item}><View style={{ flex: 1 }}><Text style={s.t}>{t.n}</Text></View><View style={{ alignItems: 'flex-end' }}><Text style={s.t}>{t.v} {t.s}</Text><Text style={s.sub}>{t.price !== null && t.price !== undefined ? `≈ ${(Number(t.v.replace(/,/g,''))*t.price).toLocaleString(undefined,{maximumFractionDigits:4})} WUSDT · ${t.price.toLocaleString(undefined,{maximumFractionDigits:8})} WUSDT/token` : 'Price unavailable'}</Text></View></View>)}
    {!list?.length && <Text style={s.sub}>No tokens yet. Add a token by its contract address.</Text>}
    <In placeholder="Token contract address (0x…)" value={a} onChangeText={setA} />
    <Btn ghost t="Add token" onPress={async () => { try { await X.addToken(a.trim()); setA(''); reload(); } catch (e: any) { Alert.alert('Could not add token', e.shortMessage || e.message); } }} /></>;
}

function Settings({ me, phrase, wiped }: any) {
  const [seed, setSeed] = useState(false);
  const [pinModal, setPinModal] = useState(false);
  const [oldPin, setOldPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const changePin = async () => {
    if (!(await X.verifyPin(oldPin))) return Alert.alert('Incorrect PIN', 'Current PIN is incorrect.');
    if (!/^\d{4}$/.test(newPin) || newPin !== confirmPin) return Alert.alert('Check new PIN', 'New PINs must match and contain four digits.');
    await X.setPin(newPin); setOldPin(''); setNewPin(''); setConfirmPin(''); setPinModal(false);
    Alert.alert('PIN updated', 'Your wallet PIN has been changed.');
  };
  const del = () => Alert.alert('Delete wallet from this phone?', 'Without your recovery phrase, your funds are lost for good.', [
    { text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: async () => { if (await auth('Delete wallet')) { await X.wipe(); wiped(); } } }]);
  return <><Text style={s.h2}>Your address</Text><Text style={s.t} selectable>{me}</Text>
    <Btn ghost t="Copy address" onPress={() => Clipboard.setStringAsync(me)} />
    <Text style={s.h2}>Recovery phrase</Text>{seed ? <Words p={phrase} /> : null}
    <Btn ghost t={seed ? 'Hide' : 'Show recovery phrase'} onPress={async () => { if (seed) setSeed(false); else if (await auth('Show recovery phrase')) setSeed(true); }} />
    <Text style={s.h2}>Security</Text>
    <Btn ghost t="Change 4-digit PIN" onPress={() => setPinModal(true)} />
    {pinModal ? <View style={s.item}><In placeholder="Current PIN" keyboardType="number-pad" secureTextEntry maxLength={4} value={oldPin} onChangeText={setOldPin} />
      <In placeholder="New PIN" keyboardType="number-pad" secureTextEntry maxLength={4} value={newPin} onChangeText={setNewPin} />
      <In placeholder="Confirm new PIN" keyboardType="number-pad" secureTextEntry maxLength={4} value={confirmPin} onChangeText={setConfirmPin} />
      <Btn t="Save PIN" onPress={changePin} /><Btn ghost t="Cancel" onPress={() => setPinModal(false)} /></View> : null}
    <Text style={s.h2}>Network</Text><Text style={s.sub}>{NET.name} · chain {NET.chainId}{'\n'}{NET.rpc}</Text>
    <Btn ghost t="Delete wallet" onPress={del} /></>;
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg }, pad: { padding: 20, gap: 12, flexGrow: 1 },
  h1: { color: C.text, fontSize: 28, fontWeight: '700' }, h2: { color: C.text, fontSize: 18, fontWeight: '600', marginTop: 12 },
  big: { color: C.text, fontSize: 38, fontWeight: '700' }, sub: { color: C.sub, fontSize: 14 }, t: { color: C.text, fontSize: 15 },
  btn: { backgroundColor: C.accent, padding: 15, borderRadius: 14, alignItems: 'center', flex: 1 }, ghost: { backgroundColor: C.card },
  bt: { color: '#fff', fontWeight: '600', fontSize: 16 }, row: { flexDirection: 'row', gap: 10 },
  in: { backgroundColor: C.card, color: C.text, padding: 14, borderRadius: 12, fontSize: 16 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.card, padding: 14, borderRadius: 14, marginBottom: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  word: { color: C.text, backgroundColor: C.card, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 8, width: '31%' },
  tabs: { flexDirection: 'row', borderTopWidth: 1, borderColor: C.line, backgroundColor: C.card }, tab: { color: C.sub, textAlign: 'center', fontSize: 13 },
});

import '@walletconnect/react-native-compat';

import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Button, Linking, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { Core } from '@walletconnect/core';
import { WalletKit } from '@reown/walletkit';

const PROJECT_ID = '6cec24c8c5d669d5540e2695391ba3a3';
const CHAIN_ID = 505;
const CHAIN = `eip155:${CHAIN_ID}`;
const RPC_URL = 'https://rpc.dotone.online';
const METADATA = {
  name: 'DotOne Wallet',
  description: 'Self-custody wallet for DotOne Smart Chain',
  url: 'https://arshmirza.github.io/dotone-wallet/',
  icons: ['https://arshmirza.github.io/dotone-wallet/dotone-logo.jpg'],
};

type WalletKitClient = Awaited<ReturnType<typeof WalletKit.init>>;

function getWalletConnectUri(url: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    const candidate = parsed.protocol === 'wc:' ? url : parsed.searchParams.get('uri');
    return candidate?.startsWith('wc:') ? candidate : null;
  } catch {
    return url.startsWith('wc:') ? url : null;
  }
}

export default function App() {
  const kitRef = useRef<WalletKitClient | null>(null);
  const [status, setStatus] = useState('در حال راه‌اندازی کیف پول…');
  const [ready, setReady] = useState(false);
  const [incomingUri, setIncomingUri] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingProposal, setPendingProposal] = useState<any>(null);

  useEffect(() => {
    let mounted = true;
    const init = async () => {
      try {
        const core = new Core({ projectId: PROJECT_ID, customStoragePrefix: 'dotone-wallet-android' });
        const kit = await WalletKit.init({ core, metadata: METADATA });
        if (!mounted) return;
        kitRef.current = kit;
        kit.on('session_proposal', (proposal: any) => {
          if (!mounted) return;
          setPendingProposal(proposal);
          const dappName = proposal?.params?.proposer?.metadata?.name ?? 'DApp ناشناس';
          setStatus(`درخواست اتصال از ${dappName} دریافت شد. قبل از هرگونه دسترسی، جزئیات را بررسی کنید.`);
        });
        kit.on('session_delete', () => {
          if (mounted) setStatus('نشست DApp قطع شد.');
        });
        setReady(true);
        setStatus('WalletConnect آماده است. هنوز هیچ DApp یا حسابی مجوز دسترسی ندارد.');
      } catch (error) {
        if (mounted) setStatus(error instanceof Error ? error.message : 'راه‌اندازی WalletConnect ناموفق بود.');
      }
    };
    void init();
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    const acceptUrl = (url: string | null) => {
      const uri = getWalletConnectUri(url);
      if (uri) setIncomingUri(uri);
    };
    void Linking.getInitialURL().then(acceptUrl);
    const subscription = Linking.addEventListener('url', event => acceptUrl(event.url));
    return () => subscription.remove();
  }, []);

  const pairIncomingUri = async () => {
    if (!kitRef.current || !incomingUri || busy) return;
    setBusy(true);
    try {
      await kitRef.current.pair({ uri: incomingUri });
      setIncomingUri(null);
      setStatus('Pairing ثبت شد؛ منتظر پیشنهاد نشست DApp هستیم. هیچ دسترسی‌ای بدون تأیید کاربر صادر نمی‌شود.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'اتصال به DApp ناموفق بود.');
    } finally {
      setBusy(false);
    }
  };

  const rejectProposal = async () => {
    if (!kitRef.current || !pendingProposal || busy) return;
    setBusy(true);
    try {
      await kitRef.current.rejectSession({
        id: pendingProposal.id,
        reason: { code: 5000, message: 'User rejected' },
      });
      setPendingProposal(null);
      setStatus('درخواست اتصال رد شد. هیچ دسترسی‌ای به DApp داده نشد.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'رد درخواست اتصال ناموفق بود.');
    } finally {
      setBusy(false);
    }
  };

  const checkSecureStorage = async () => {
    try {
      const available = await SecureStore.isAvailableAsync();
      setStatus(available
        ? 'ذخیره‌سازی امن سیستم‌عامل در دسترس است. هنوز هیچ کلید خصوصی در این نسخه ذخیره نشده است.'
        : 'ذخیره‌سازی امن دستگاه در دسترس نیست؛ ساخت یا واردکردن کیف پول غیرفعال می‌ماند.');
    } catch {
      setStatus('بررسی ذخیره‌سازی امن دستگاه ناموفق بود.');
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.header}>
          <Text style={styles.brand}>DotOne Wallet</Text>
          <Text style={styles.subtitle}>نسخه موبایل · شبکه DotOne</Text>
        </View>
        <View style={styles.panel}>
          <Text style={styles.heading}>وضعیت اتصال</Text>
          <View style={styles.statusRow}>
            {ready ? <View style={styles.dot} /> : <ActivityIndicator color="#9cff32" />}
            <Text style={styles.status}>{status}</Text>
          </View>
          <Text style={styles.muted}>Chain ID: 505  ·  RPC: {RPC_URL}</Text>
        </View>
        <View style={styles.panel}>
          <Text style={styles.heading}>اتصال DApp</Text>
          <Text style={styles.body}>لینک WalletConnect می‌تواند اپ را باز کند. این مرحله فقط Pairing را آغاز می‌کند؛ تأیید نشست، حساب و امضا باید در صفحه بررسی مستقل انجام شود.</Text>
          {incomingUri ? (
            <>
              <Text style={styles.uri}>درخواست اتصال ورودی شناسایی شد.</Text>
              <Button title={busy ? 'در حال اتصال…' : 'شروع اتصال امن'} onPress={pairIncomingUri} disabled={!ready || busy} color="#78c900" />
            </>
          ) : <Text style={styles.muted}>در انتظار لینک dotonewallet://wc یا لینک حاوی پارامتر uri.</Text>}
        </View>
        {pendingProposal ? (
          <View style={styles.panel}>
            <Text style={styles.heading}>بررسی درخواست اتصال</Text>
            <Text style={styles.body}>سایت: {pendingProposal?.params?.proposer?.metadata?.name ?? 'نامشخص'}</Text>
            <Text style={styles.body}>آدرس: {pendingProposal?.params?.proposer?.metadata?.url ?? 'نامشخص'}</Text>
            <Text style={styles.body}>وضعیت تأیید سایت: {pendingProposal?.verifyContext?.verified?.validation ?? 'نامشخص'}</Text>
            <Text style={styles.body}>زنجیره‌های درخواستی: {JSON.stringify(pendingProposal?.params?.requiredNamespaces?.eip155?.chains ?? pendingProposal?.params?.optionalNamespaces?.eip155?.chains ?? [])}</Text>
            <Text style={styles.body}>روش‌های درخواستی: {JSON.stringify(pendingProposal?.params?.requiredNamespaces?.eip155?.methods ?? pendingProposal?.params?.optionalNamespaces?.eip155?.methods ?? [])}</Text>
            <Text style={styles.muted}>تأیید اتصال تا زمان ایجاد یا واردکردن حساب و آماده‌شدن کنترل‌های امنیتی غیرفعال است.</Text>
            <Button title="رد درخواست اتصال" onPress={rejectProposal} disabled={busy} color="#b94b4b" />
            <Button title="تأیید اتصال (فعلاً غیرفعال)" onPress={() => undefined} disabled color="#65705e" />
          </View>
        ) : null}
        <View style={styles.panel}>
          <Text style={styles.heading}>امنیت کلیدها</Text>
          <Text style={styles.body}>کلید خصوصی در این نسخه هنوز ساخته یا ذخیره نمی‌شود. ذخیره‌سازی نسخه نهایی باید با Android Keystore و احراز هویت دستگاه انجام شود؛ PIN چهاررقمی به‌تنهایی کلید رمزنگاری نخواهد بود.</Text>
          <Button title="بررسی Secure Storage" onPress={checkSecureStorage} color="#78c900" />
        </View>
        <Text style={styles.footer}>نسخه آزمایشی توسعه · برای نگهداری دارایی واقعی استفاده نشود.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#0b100c' },
  container: { padding: 22, gap: 16 },
  header: { paddingVertical: 24 },
  brand: { color: '#b5ff59', fontSize: 28, fontWeight: '800' },
  subtitle: { color: '#a2ad9e', marginTop: 6 },
  panel: { backgroundColor: '#151d16', borderColor: '#2d3b2b', borderWidth: 1, borderRadius: 18, padding: 18, gap: 12 },
  heading: { color: '#f0f5ed', fontSize: 18, fontWeight: '700' },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#9cff32' },
  status: { color: '#e5eee1', flex: 1, lineHeight: 22 },
  body: { color: '#c0cbbd', lineHeight: 22 },
  muted: { color: '#8e9b8b', fontSize: 12, lineHeight: 19 },
  uri: { color: '#b5ff59', fontWeight: '600' },
  footer: { color: '#778274', textAlign: 'center', fontSize: 11, paddingVertical: 18 },
});

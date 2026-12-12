import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Linking, SafeAreaView, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

const WALLET_URL = 'https://arshmirza.github.io/dotone-wallet/';

function extractWalletUri(raw: string): string | null {
  try { const value = new URL(raw).searchParams.get('uri'); return value?.startsWith('wc:') ? value : null; }
  catch { return null; }
}

export default function App() {
  const walletRef = useRef<WebView>(null);
  const dappRef = useRef<WebView>(null);
  const [dappUrl, setDappUrl] = useState('');
  const [dappVisible, setDappVisible] = useState(false);
  const [domain, setDomain] = useState('DotOne Wallet');

  const deliverWalletUri = useCallback((uri: string) => {
    const encoded = JSON.stringify(uri);
    walletRef.current?.injectJavaScript("window.dispatchEvent(new CustomEvent('dotone:native-walletconnect-uri',{detail:" + encoded + "}));true;");
  }, []);

  useEffect(() => {
    const subscription = Linking.addEventListener('url', ({ url }) => {
      const uri = extractWalletUri(url);
      if (uri) deliverWalletUri(uri);
      if (dappUrl) setDappVisible(true);
    });
    return () => subscription.remove();
  }, [deliverWalletUri, dappUrl]);

  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!dappVisible) return false;
      if (dappRef.current) { dappRef.current.goBack(); return true; }
      setDappVisible(false); return true;
    });
    return () => back.remove();
  }, [dappVisible]);

  const onWalletMessage = (event: WebViewMessageEvent) => {
    try {
      const message = JSON.parse(event.nativeEvent.data);
      if (message?.type === 'DOTONE_SHOW_WALLET_APPROVAL') { setDappVisible(false); return; }
      if (message?.type !== 'DOTONE_OPEN_DAPP' || typeof message.url !== 'string') return;
      const url = new URL(message.url);
      if (url.protocol !== 'https:') return;
      setDappUrl(url.toString()); setDomain(url.hostname); setDappVisible(true);
    } catch { /* Ignore malformed or unsafe messages. */ }
  };

  const onDappNavigation = (request: { url: string }) => {
    const uri = extractWalletUri(request.url);
    if (uri) {
      deliverWalletUri(uri);
      setDappVisible(false);
      return false;
    }
    try { const url = new URL(request.url); return url.protocol === 'https:' || url.protocol === 'about:'; }
    catch { return false; }
  };

  return <SafeAreaView style={styles.root}>
    <StatusBar barStyle="light-content" backgroundColor="#080d09" />
    <View style={styles.header}>
      {dappVisible ? <TouchableOpacity onPress={() => setDappVisible(false)}><Text style={styles.back}>‹ کیف پول</Text></TouchableOpacity> : dappUrl ? <TouchableOpacity onPress={() => setDappVisible(true)}><Text style={styles.back}>بازگشت به DApp ›</Text></TouchableOpacity> : <Text style={styles.brand}>DOTONE WALLET</Text>}
      {dappVisible && <Text numberOfLines={1} style={styles.domain}>{domain}</Text>}
    </View>
    <WebView ref={walletRef} source={{uri:WALLET_URL}} onMessage={onWalletMessage} javaScriptEnabled domStorageEnabled sharedCookiesEnabled thirdPartyCookiesEnabled setSupportMultipleWindows={false} originWhitelist={['https://*']} style={[styles.webview,dappVisible&&styles.hidden]} />
    {dappVisible && <WebView ref={dappRef} source={{uri:dappUrl}} onNavigationStateChange={state=>{try{setDomain(new URL(state.url).hostname)}catch{}}} onShouldStartLoadWithRequest={onDappNavigation} onOpenWindow={({nativeEvent})=>{try{const next=new URL(nativeEvent.targetUrl);if(next.protocol==='https:')setDappUrl(next.toString())}catch{}}} javaScriptEnabled domStorageEnabled sharedCookiesEnabled thirdPartyCookiesEnabled allowsBackForwardNavigationGestures setSupportMultipleWindows={false} originWhitelist={['https://*','about:blank']} style={styles.webview}/>}
  </SafeAreaView>;
}

const styles=StyleSheet.create({
  root:{flex:1,backgroundColor:'#080d09'},
  header:{height:48,backgroundColor:'#080d09',borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:'#263329',alignItems:'center',justifyContent:'center',paddingHorizontal:14},
  brand:{color:'#6cec24',fontWeight:'800',letterSpacing:2},
  back:{color:'#6cec24',position:'absolute',left:-165,top:-10,fontSize:16,fontWeight:'700'},
  domain:{color:'#f4f7f3',maxWidth:'70%',fontSize:13},
  webview:{flex:1,backgroundColor:'#080d09'},
  hidden:{position:'absolute',width:1,height:1,opacity:0}
});

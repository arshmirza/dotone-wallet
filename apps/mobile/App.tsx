import React, { useState } from "react";
import { SafeAreaView, View, Text, TextInput, Pressable, StyleSheet, ScrollView, Alert } from "react-native";
import * as SecureStore from "expo-secure-store";
import { StatusBar } from "expo-status-bar";
import { DOTONE, createWallet, encryptWallet, decryptWallet, importFromPhrase, getNativeBalance } from "@dotone/wallet-core";

const STORE_KEY = "dotone.encrypted-keystore.v1";

export default function App() {
  const [password, setPassword] = useState("");
  const [phrase, setPhrase] = useState("");
  const [encrypted, setEncrypted] = useState("");
  const [address, setAddress] = useState("");
  const [balance, setBalance] = useState("—");
  const [mode, setMode] = useState<"home"|"phrase"|"wallet"|"import">("home");

  async function create() {
    try {
      const w = createWallet();
      const json = await encryptWallet(w, password);
      setEncrypted(json); setPhrase(w.mnemonic?.phrase || ""); setAddress(w.address); setMode("phrase");
    } catch (e) { Alert.alert("Wallet error", e instanceof Error ? e.message : "Unable to create wallet"); }
  }
  async function saveAndOpen() {
    await SecureStore.setItemAsync(STORE_KEY, encrypted, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
    setPhrase(""); setMode("wallet"); await refresh(address);
  }
  async function unlock() {
    try {
      const json = await SecureStore.getItemAsync(STORE_KEY);
      if (!json) { setMode("import"); return; }
      const w = await decryptWallet(json, password);
      setAddress(w.address); setMode("wallet"); await refresh(w.address);
    } catch { Alert.alert("Unlock failed", "Check your password."); }
  }
  async function importPhrase() {
    try {
      if (password.length < 12) throw new Error("Password must be at least 12 characters.");
      const w = importFromPhrase(phrase.trim());
      const json = await encryptWallet(w, password);
      await SecureStore.setItemAsync(STORE_KEY, json, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
      setAddress(w.address); setPhrase(""); setMode("wallet"); await refresh(w.address);
    } catch (e) { Alert.alert("Import failed", e instanceof Error ? e.message : "Invalid recovery phrase"); }
  }
  async function refresh(addr: string) {
    try { const b = await getNativeBalance(addr); setBalance(Number(b.formatted).toLocaleString(undefined,{maximumFractionDigits:6})); }
    catch { setBalance("Unavailable"); }
  }

  return <SafeAreaView style={s.safe}><StatusBar style="light"/><ScrollView contentContainerStyle={s.wrap}>
    <View style={s.header}><View style={s.logo}><Text style={s.logoText}>D</Text></View><View><Text style={s.brand}>DotOne</Text><Text style={s.subbrand}>WEB3 WALLET</Text></View></View>
    <Text style={s.kicker}>YOUR KEYS. YOUR ASSETS.</Text><Text style={s.title}>One wallet.{"\n"}<Text style={s.accent}>Your Web3 world.</Text></Text>
    <View style={s.card}>
      {mode==="home" && <><Text style={s.heading}>Welcome to DotOne</Text><Text style={s.muted}>Non-custodial wallet for DotOne Smart Chain.</Text><TextInput style={s.input} placeholder="Wallet password" placeholderTextColor="#78928b" secureTextEntry value={password} onChangeText={setPassword}/><Pressable style={s.primary} onPress={unlock}><Text style={s.primaryText}>Unlock existing wallet</Text></Pressable><Pressable style={s.secondary} onPress={()=>setMode("import")}><Text style={s.secondaryText}>Import recovery phrase</Text></Pressable><Pressable style={s.secondary} onPress={create}><Text style={s.secondaryText}>Create new wallet</Text></Pressable></>}
      {mode==="phrase" && <><Text style={s.heading}>Recovery phrase</Text><Text style={s.warning}>Write it down offline. Anyone with this phrase can control your assets.</Text><Text style={s.phrase}>{phrase}</Text><Pressable style={s.primary} onPress={saveAndOpen}><Text style={s.primaryText}>I saved it — continue</Text></Pressable></>}
      {mode==="import" && <><Text style={s.heading}>Import wallet</Text><TextInput style={[s.input,s.multiline]} multiline value={phrase} onChangeText={setPhrase} placeholder="Enter recovery phrase" placeholderTextColor="#78928b"/><TextInput style={s.input} secureTextEntry value={password} onChangeText={setPassword} placeholder="Set local password" placeholderTextColor="#78928b"/><Pressable style={s.primary} onPress={importPhrase}><Text style={s.primaryText}>Import wallet</Text></Pressable></>}
      {mode==="wallet" && <><Text style={s.heading}>Your balance</Text><Text style={s.balance}>{balance} <Text style={s.accent}>DOTO</Text></Text><Text style={s.muted}>{address}</Text><Text style={s.network}>DotOne Mainnet · Chain ID {DOTONE.chainId}</Text><Pressable style={s.secondary} onPress={()=>refresh(address)}><Text style={s.secondaryText}>Refresh balance</Text></Pressable><Pressable style={s.secondary} onPress={()=>Alert.alert("Coming next","Send, receive, dApp connection and swap integration are in the next mobile implementation milestone.")}><Text style={s.secondaryText}>Send · Receive · Swap · dApps</Text></Pressable></>}
    </View>
    <Text style={s.footer}>Recovery phrase and private keys are never sent to a server.</Text>
  </ScrollView></SafeAreaView>;
}
const s=StyleSheet.create({
 safe:{flex:1,backgroundColor:"#06151a"},wrap:{padding:24,paddingTop:42,gap:18},
 header:{flexDirection:"row",alignItems:"center",gap:12,marginBottom:30},logo:{width:42,height:42,borderRadius:13,backgroundColor:"#5cdeba",alignItems:"center",justifyContent:"center"},logoText:{fontSize:22,fontWeight:"900",color:"#06221e"},brand:{fontSize:18,fontWeight:"800",color:"#f0faf6"},subbrand:{fontSize:9,letterSpacing:2,color:"#8ca9a5"},
 kicker:{fontSize:10,letterSpacing:3,color:"#5bdcba",fontWeight:"700"},title:{fontSize:42,fontWeight:"900",color:"#effaf6",lineHeight:48},accent:{color:"#64dfbf"},
 card:{backgroundColor:"#102b30",borderColor:"#b3e5d51c",borderWidth:1,borderRadius:22,padding:22,gap:14,marginTop:10},heading:{fontSize:22,fontWeight:"800",color:"#f0faf6"},muted:{fontSize:12,color:"#91aaa5",lineHeight:19},input:{backgroundColor:"#06181d",borderWidth:1,borderColor:"#ffffff20",borderRadius:11,padding:14,color:"#fff"},multiline:{minHeight:90,textAlignVertical:"top"},primary:{backgroundColor:"#5cdeba",padding:15,borderRadius:12,alignItems:"center"},primaryText:{color:"#06221e",fontWeight:"800"},secondary:{borderColor:"#ffffff25",borderWidth:1,padding:14,borderRadius:12,alignItems:"center"},secondaryText:{color:"#d7e8e2",fontWeight:"700"},warning:{color:"#f7d99a",fontSize:12,lineHeight:18},phrase:{color:"#fff",fontSize:15,lineHeight:25},balance:{fontSize:30,fontWeight:"900",color:"#fff"},network:{color:"#5cdeba",fontSize:12},footer:{fontSize:10,color:"#718d87",textAlign:"center",lineHeight:17,marginTop:12}
});

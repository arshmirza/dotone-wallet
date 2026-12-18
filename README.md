# DotOne Wallet — independent foundation

Independent wallet foundation for DotOne Smart Chain; not a fork of another wallet.

## Current
- React + TypeScript + Vite web app
- DotOne chain adapter (chain ID 505)
- Read-only RPC status and DOTO balance lookup
- BIP-39 English 12-word create/restore flow
- Experimental encrypted browser vault: AES-256-GCM, PBKDF2-SHA-256, 600,000 iterations, random salt and IV, IndexedDB storage
- No Reown, WalletConnect, AppKit, WalletKit, or GPL wallet source
- No transaction signing or broadcasting

## Critical security notice
Experimental and unaudited; do not use with real funds. Browser storage can be exposed by same-origin script compromise/XSS while the app is running. Use a unique password of at least 12 characters. A 4-digit PIN is not an encryption password. Back up the recovery phrase offline and never share it. Mobile secure storage (Android Keystore/iOS Keychain) is not implemented yet.

## DotOne
Chain ID 505 (0x1f9); RPC https://rpc.dotone.online; WS wss://ws.dotone.online; DOTO, 18 decimals; explorer https://dotscan.one.

## Run
npm install
npm run dev
npm run build

## Roadmap
- [x] Independent base and DotOne adapter
- [x] Read-only RPC and balance
- [x] BIP-39 wallet create / restore
- [x] Encrypted experimental browser vault
- [ ] Android Keystore / iOS Keychain
- [ ] Transaction preview, signing and broadcast
- [ ] EIP-1193 / EIP-6963 provider
- [ ] Native DApp browser and hardened WebView bridge
- [ ] Security review and dependency audit

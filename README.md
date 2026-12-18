# DotOne Wallet — independent foundation

Independent wallet foundation for DotOne Smart Chain; not a fork of another wallet.

## Current
- React + TypeScript + Vite web app
- DotOne chain adapter (chain ID 505)
- Read-only RPC status and DOTO balance lookup
- BIP-39 English 12-word create/restore flow
- Four-digit app PIN for UI lock and unlock
- PIN is NOT an encryption key; a random non-extractable AES-256-GCM CryptoKey encrypts the recovery phrase
- Browser IndexedDB storage
- No Reown, WalletConnect, AppKit, WalletKit, or GPL wallet source
- No transaction signing or broadcasting

## Security notice
Experimental and unaudited; do not use with real funds. The four-digit PIN is an app access gate, not strong authentication and not a cryptographic protection boundary. The random AES key and ciphertext are stored in the same browser origin; XSS or a compromised browser profile may expose wallet data. Native Android Keystore / iOS Keychain integration and security review are required before real-fund use. Back up the recovery phrase offline and never share it.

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
- [x] Four-digit UI PIN
- [x] Random-key encrypted experimental browser vault
- [ ] Android Keystore / iOS Keychain
- [ ] Transaction preview, signing and broadcast
- [ ] EIP-1193 / EIP-6963 provider
- [ ] Native DApp browser and hardened WebView bridge
- [ ] Security review and dependency audit

# DotOne Wallet — independent foundation

A clean-room wallet project for the DotOne EVM chain. This repository is **not a fork** of DOK, Ambire, or another wallet.

## Current status

This first commit is an architecture and read-only web foundation:
- React + TypeScript + Vite web shell
- DotOne network configuration (chain ID 505)
- Read-only RPC health and native DOTO balance lookup
- No Reown, WalletConnect, AppKit, WalletKit, GPL-3.0 wallet code, private-key handling, or transaction signing

It is **not yet a production wallet** and must not be used to store funds.

## Stack and license policy

Direct dependencies are selected from permissive licenses:
- React / React DOM — MIT
- Vite / Vite React plugin — MIT
- TypeScript — Apache-2.0
- viem — MIT

Before adding any dependency, review its exact version's license and the full transitive dependency tree. Do not add GPL/AGPL dependencies or Reown / WalletConnect SDKs. Keep a dependency/license inventory in future pull requests.

## Architecture

```
apps/
  web (current app in src/)
  mobile (planned: React Native / Expo)
packages/
  wallet-core       (planned: accounts, derivation, signing)
  key-vault         (planned: platform secure storage)
  transaction-core  (planned: transaction construction and review)
  dapp-provider     (planned: EIP-1193 + EIP-6963)
  dapp-browser      (planned: native WebView bridge)
  network-adapters  (current DotOne adapter in src/network/)
```

The web shell and future mobile app will consume shared, platform-neutral packages. Secret material must never be sent to the RPC endpoint or application server.

## DApp connectivity strategy without WalletConnect

1. Implement an EIP-1193 provider for DApps loaded in the wallet-controlled browser.
2. Implement EIP-6963 discovery where the host environment supports injected providers.
3. For external browsers/devices, design and threat-model a separate pairing transport. EIP-1193/EIP-6963 do not themselves provide remote pairing or relay. Do not claim universal external DApp compatibility until that transport is implemented and tested.
4. Require explicit in-wallet approval for account exposure, message signatures, typed-data signatures, and transactions.

Standards: https://eips.ethereum.org/EIPS/eip-1193 and https://eips.ethereum.org/EIPS/eip-6963

## DotOne network

- Chain ID: 505 (0x1f9)
- RPC: https://rpc.dotone.online
- WebSocket: wss://ws.dotone.online
- Native currency: DOTO (18 decimals)
- Explorer: https://dotscan.one
- DOTO token: 0x044b2ED77214aeA517e811f5c80980511F8ff326

## Run locally

```bash
npm install
npm run dev
npm run build
```

## Roadmap

- [x] Independent repository foundation and DotOne adapter
- [x] Read-only RPC status and balance lookup
- [ ] Wallet creation and recovery with audited cryptographic primitives
- [ ] Platform-specific secure key vault (Android Keystore / iOS Keychain; web threat model separately)
- [ ] Transaction preview, chain-bound signing, and broadcast
- [ ] EIP-1193 / EIP-6963 DApp provider
- [ ] Native DApp browser and hardened WebView bridge
- [ ] Mobile app and shared core
- [ ] Transaction history, token metadata, and price data
- [ ] Security review, dependency audit, and release process

Never enter a seed phrase or private key into this web preview.

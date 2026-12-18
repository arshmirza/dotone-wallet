# DotOne Wallet Mobile

Expo / React Native source for the DotOne EVM wallet.

## Requirements
- Node.js LTS and npm
- Android Studio / Android SDK for local Android builds
- Expo SDK 52, React Native 0.76, ethers v6

## Run
```bash
cd mobile/app
npm install
npx expo start
```

For a native Android development build:
```bash
npx expo prebuild
npm run android
```

Network settings are in `src/theme.ts`. The configured mainnet is DotOne chain ID 505 with DOTO as the native asset.

## Current limitations
- USD prices are not connected; no verified pricing API has been configured.
- ERC-20 balances can be read for manually added contracts; ERC-20 transfers are not implemented.
- Build, device, and live transaction tests remain outstanding.
- The four-digit PIN is a local app lock, not a replacement for a strong device passcode or secure key management review.

Do not use with significant funds before a full build, functional test, and independent security audit.


## WalletConnect / Reown WalletKit

The native app initializes Reown WalletKit after the wallet is unlocked. It advertises only `eip155:505` (DotOne Mainnet). WalletConnect pairing URIs received from DApp browser navigations or the `dotonewallet://` app link are paired in the native WalletKit instance. Session proposals and signing / transaction requests are shown as native confirmation dialogs. Direct injected `window.ethereum` access remains available in the DApp WebView as a separate connection path.

WalletKit project ID is public client configuration; do not put private API keys or wallet secrets in the app bundle. The WalletConnect storage adapter uses AsyncStorage. This integration still needs a clean Android build and on-device session / signing tests before real funds are used.

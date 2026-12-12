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

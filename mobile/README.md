# DotOne Wallet — Mobile workspace

The Expo / React Native wallet source is stored in this directory as `dotone-wallet-expo-source-v0.3.1.zip`. The existing Vite web wallet at the repository root remains untouched.

A GitHub Actions workflow expands the archive into `mobile/app/` on the next push to `main`.

## Included app configuration
- Expo SDK 52 / React Native 0.76
- DotOne EVM mainnet, chain ID 505
- Native asset: DOTO
- RPC: https://rpc.dotone.online
- Four-digit local PIN flow
- Dark theme with neon-green accent

## Verification status
The archive integrity was checked locally. The app has not yet passed a dependency-installed TypeScript check, Android build, or live transaction test. Do not use with significant funds until built, tested, and independently audited.

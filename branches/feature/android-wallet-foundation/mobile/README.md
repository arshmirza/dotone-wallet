# DotOne Wallet — Android workspace

This branch's active Android scaffold is maintained in these files:

- `App.tsx` — Expo / React Native entry screen and WalletKit pairing scaffold.
- `app.json` — app identity, `dotonewallet://wc` deep link, and DotOne network metadata.
- `package.json` — JavaScript dependencies and scripts.
- `tsconfig.json` — TypeScript configuration.

The Vite web wallet at the repository root is separate and is not replaced by this mobile workspace.

## Runtime and dependency baseline

- Expo SDK: `55.x`
- React Native: `0.83.10`
- React: `19.2.0`
- Node.js: `20.19.x` or newer supported by Expo SDK 55
- Reown WalletKit: `1.6.0`
- WalletConnect Core and React Native compatibility package: `2.25.0`

Expo SDK 55 targets React Native 0.83 and React 19.2. The React Native compatibility package is aligned to 2.25.0 alongside WalletKit's WalletConnect dependency set. After installing dependencies, run `npx expo install --fix`, `npx expo-doctor`, and `npm run typecheck`; an Android build and device test are still required. No successful build is claimed by this commit.

## DotOne network

- Chain ID: `505`
- Native asset: `DOTO`
- RPC: `https://rpc.dotone.online`
- Explorer: `https://dotscan.one`

## Wallet connection architecture

The mobile app is a wallet client. DApps initiate WalletConnect sessions; the wallet receives proposals and must show the requesting DApp, requested chain, methods, and accounts before the user approves. Pairing alone does not grant a DApp account access or signing permission.

## Current implementation status

- WalletKit initialization and WalletConnect URI pairing scaffold: present.
- Session proposal approval / rejection UI: not implemented.
- Session list and revocation UI: not implemented.
- Wallet creation / import and encrypted key storage: not implemented.
- Message / transaction review and signing: not implemented.
- Android build, dependency compatibility, and live DApp tests: not verified.

The ZIP archive `dotone-wallet-expo-source-v0.3.1.zip` and the workflow that expands it on pushes to `main` are legacy assets. They are not the source of truth for the files in this branch. Do not copy their generated output over this workspace without first reconciling versions and reviewing the contents.

## Security warning

This is a development scaffold, not a production wallet. It does not currently create or store private keys and must not be used to hold real funds. Never enable signing until secure key management, explicit request review, rejection handling, and Android testing are complete.

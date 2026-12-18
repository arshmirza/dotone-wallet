# DotOne Wallet — Mobile DApp Connectivity Architecture

## Product decisions
- Target: mobile-first wallet, with the existing web app retained.
- Initial chain: DotOne Smart Chain only.
- EVM chain identifier: `eip155:505` (hex chain ID `0x1f9`).
- RPC: `https://rpc.dotone.online`
- Explorer: `https://dotscan.one`
- Reown / WalletConnect project ID: read from the existing application configuration; never duplicate it in docs or native source.

## Architecture
1. **Native mobile shell**: Android app with an app-owned deep-link scheme and verified HTTPS app links where supported. The existing Vite app remains the web dashboard, not the native signing boundary.
2. **WalletConnect wallet client**: use the maintained Reown WalletKit SDK for the chosen native runtime. Handle session proposals, session requests, session deletion, expiry, and pairing lifecycle.
3. **Chain adapter**: expose only DotOne initially. Validate every requested chain against `eip155:505`; reject unsupported required chains and methods with protocol errors.
4. **Signing boundary**: keep key derivation, decryption, signing, and transaction submission inside the wallet process. DApps receive public addresses and RPC responses only; never expose private keys, seed phrases, decrypted wallet records, or signing secrets.
5. **Permission manager**: show the requesting app's name, verified origin/metadata, requested account, chain, methods, and requested events before approval. Support per-session disconnect and permission revocation.
6. **Request review**: use a native confirmation screen, not browser `window.confirm`. Display transaction recipient, token/value, network, gas/fee, calldata/contract interaction warning, and decoded method when possible. Require explicit approval for every signature and write transaction.
7. **RPC policy**: allowlist read-only JSON-RPC methods; validate parameter shapes and rate-limit requests. Never treat `eth_requestAccounts` as a silent permission grant. Return accounts only after an approved session and while that permission remains active.
8. **Deep-link lifecycle**: accept WalletConnect URIs only through the app's registered link handler; validate the URI scheme, prevent duplicate pairing, preserve the originating DApp redirect only for deep-link initiated flows, and return to the correct DApp after approval/rejection.
9. **Compatibility**: implement the EVM methods and events required by common DApps, starting with `eth_chainId`, `eth_accounts`, `eth_requestAccounts`, `eth_sendTransaction`, `personal_sign`, `eth_signTypedData_v4`, `wallet_switchEthereumChain`, and the common read RPC methods. Add methods only with tests and explicit security review.
10. **Key storage**: use Android Keystore-backed encryption for the native app; use authenticated encryption and a hardware-backed key where available. Do not use a four-digit PIN as the sole encryption key. The PIN/biometric unlocks access to a Keystore-protected secret; recovery remains separate and must be clearly explained.

## Implementation phases
### Phase 0 — audit and threat model
- Audit the current `src/App.tsx` WalletKit listeners, supported methods, session approval, and request handling.
- Remove any silent account disclosure or implicit signing path.
- Define request/response behavior and negative tests for unsupported chain/method, malformed payload, expired session, locked wallet, and user rejection.

### Phase 1 — mobile foundation
- Select and add a native runtime (React Native is the preferred direction for a shared TypeScript codebase).
- Add Android package identity, app links/deep links, secure storage adapter, lifecycle handling, and native approval screens.
- Keep the existing web build working independently.

### Phase 2 — WalletConnect integration
- Integrate the native Reown WalletKit SDK.
- Implement session proposal approval/rejection, namespaces for `eip155:505`, session request dispatch, response delivery, session listing, and disconnect.
- Add a connection test matrix with Reown's sample DApp and at least one independent WalletConnect DApp.

### Phase 3 — DApp compatibility and security
- Implement and test the EVM method allowlist, chain validation, transaction preview, typed-data signing, replay/expiry handling, and permission revocation.
- Add origin/metadata warnings and phishing-resistant confirmation UX.
- Run dependency, static, and mobile security checks; arrange independent review before mainnet use with material funds.

## Current repository observations (2026-12-12)
- The repository is currently a React + Vite web app.
- `src/App.tsx` already initializes `@reown/walletkit` and `@walletconnect/core`, and has WalletConnect proposal/request handlers.
- This is not yet a native Android application. A browser-hosted WalletKit integration does not by itself register DotOne Wallet as an installed mobile wallet or provide Android Keystore protection.
- Existing WalletConnect write-request confirmation uses browser confirmation UI and should be replaced with a dedicated review screen before production.
- The current web implementation must not be described as security-audited or production-ready.

## Acceptance criteria
- A mobile DApp can open DotOne Wallet through a WalletConnect deep link and return to the originating DApp.
- The user sees and approves the exact chain, account, methods, and events requested.
- Only `eip155:505` sessions are accepted in the initial release.
- Every signature and write transaction requires an explicit in-app approval.
- Locked wallets cannot sign; rejected requests return the correct user-rejected error.
- No DApp-facing interface or logs expose private key material or recovery phrases.
- Session permissions can be inspected and revoked.
- Automated tests cover success, rejection, malformed requests, unsupported methods/chains, and session expiry.

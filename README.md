# DotOne Wallet — independent web wallet foundation

Independent implementation for DotOne Smart Chain. This repository does not copy or fork another wallet application.

## Implemented in the current web preview
- React + TypeScript + Vite
- DotOne network configuration (chain ID 505)
- Live RPC connectivity and latest block
- BIP-39 12-word wallet creation and recovery
- Four-digit app PIN gate (not an encryption key)
- Browser IndexedDB vault using a random AES-256-GCM key
- Native DOTO balance lookup and refresh
- DOTO transaction signing and broadcast through the configured RPC
- Recent native transaction history through the DotScan-compatible account API
- Explorer links for account and transaction details

## Not yet production-ready
- The browser vault stores its non-extractable CryptoKey in the same browser origin as the encrypted phrase. This is not a strong security boundary against XSS, malicious extensions, or a compromised browser profile.
- A four-digit PIN has only 10,000 possible values and must not be treated as strong authentication.
- A web page cannot provide a secure native mobile keystore or a trusted in-app DApp browser by itself.
- Transaction history depends on explorer API availability and CORS policy.
- Token discovery, ERC-20 transfers, transaction simulation, fee review, nonce management, multi-account management, EIP-1193/EIP-6963 DApp connectivity, and native Android/iOS secure storage still require implementation and testing.
- No independent security audit or complete dependency/license audit has been performed.

**Do not use this experimental web preview to store meaningful funds.** Always keep the recovery phrase offline and never share it.

## DotOne mainnet
- Chain ID: 505 (0x1f9)
- RPC: https://rpc.dotone.online
- WebSocket: wss://ws.dotone.online
- Native currency: DOTO (18 decimals)
- Explorer: https://dotscan.one

## Development

```bash
npm install
npm run dev
npm run build
```

## License policy
No GPL/AGPL wallet source or wallet SDK is copied into this project. Review all direct and transitive dependency licenses before release.


## Interface refresh
The web preview now has a redesigned mobile-first landing experience with a live DotOne network indicator, wallet onboarding actions, public-address balance lookup, and a consistent dark/neon-green visual system. The visual balance card is illustrative and does not represent a real wallet balance. The existing wallet flows remain experimental; see the production-readiness limitations above.


## Integration foundation (current branch)
- Read-only diagnostics for `eth_chainId`, `eth_blockNumber`, `eth_gasPrice`, and `eth_getBalance`.
- WebSocket endpoint comparison for `wss://rpc.dotone.online/ws` and `wss://ws.dotone.online`; neither endpoint is assumed to be working until tested from a real device.
- A DotMarket adapter boundary that rejects invalid data and reports `Unavailable` when the endpoint contract is not verified. The exact pricing/token/logo API is still under investigation; no guessed endpoint or price is used.
- Architecture and verification notes: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/NETWORK-TESTING.md](docs/NETWORK-TESTING.md).

The new diagnostics are read-only and do not request wallet access or broadcast transactions. The existing user-initiated send flow remains separate. This branch is a foundation, not a production security certification.

# DotOne Wallet architecture

## Scope

Independent DotOne-only wallet foundation. This project consumes the public DotOne EVM JSON-RPC interface; it does not copy the DotOne Core client or another wallet application.

## Layers

- **Application UI** — React screens and user confirmation.
- **Wallet engine** — account derivation, native DOTO and token reads, transaction construction, fee estimation, signing, and broadcast.
- **Vault** — local encrypted recovery material. The four-digit PIN is an app-entry gate, not a cryptographic key.
- **EVM transport** — viem clients configured for chain ID 505.
- **Explorer service** — DotScan-compatible account activity and transaction links.
- **Market adapter** — isolated provider boundary. DotMarket API routes and response fields must be verified before enabling network requests.

## Network constants

- Chain ID: `505` (`0x1f9`)
- RPC: `https://rpc.dotone.online`
- Native currency: DOTO, 18 decimals
- Explorer: `https://dotscan.one`
- WebSocket candidates to test: `wss://rpc.dotone.online/ws` and `wss://ws.dotone.online`

## Transaction lifecycle

1. Validate recipient and amount locally.
2. Read chain ID, balance, nonce, and fee data from the configured network.
3. Estimate gas and present recipient, amount, and fee for explicit user review.
4. Sign locally through the selected wallet account/provider.
5. Broadcast only the signed transaction through the DotOne RPC.
6. Track the hash and receipt through RPC/Explorer.

No test suite or diagnostics should broadcast a transaction or require a funded account. Mainnet sending remains a user-initiated wallet action, not part of connectivity tests.

## Security boundaries

- Never send a mnemonic or private key to an API, RPC, Market provider, or DApp.
- A connected DApp receives only the explicitly approved EIP-1193 account/provider interface.
- Do not treat a four-digit PIN as sufficient key encryption.
- The current browser vault is experimental: its non-extractable CryptoKey is stored in the same browser origin. This does not protect against XSS, malicious extensions, or a compromised browser profile.
- Native Android/iOS secure storage and a trusted in-app DApp browser require platform-specific implementation and review.

## Market data policy

The DotMarket frontend references `pricing.dotone.online` and `pricecatcher.dotone.online`. Exact API routes, payload shape, token-list data, and logo mapping are not yet verified. Until those are confirmed, the UI must display **Unavailable** rather than a guessed or fabricated price. Market is informational only; Swap remains a separate service.

## Verification still required

- Live JSON-RPC responses from a real client device: `eth_chainId`, `eth_blockNumber`, `eth_gasPrice`, and read-only `eth_getBalance`.
- Compare both WebSocket candidates using `eth_chainId` / `newHeads`.
- Verify DotScan API CORS and response format.
- Inspect DotMarket's actual network requests and verify endpoint, response schema, token logo source, and freshness.
- Run dependency/license audit and security review before production use.

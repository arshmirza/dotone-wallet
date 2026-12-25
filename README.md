# My DOTO Wallet

A mobile-first web wallet interface for DotOne Smart Chain (Chain ID 505).

## Web wallet features in this branch

- Create or restore an EVM wallet from a BIP-39 recovery phrase.
- Store the encrypted recovery phrase in IndexedDB using AES-GCM and a non-extractable Web Crypto key; use a four-digit PIN as the local app unlock gate.
- Read native DOTO balance and network status from the DotOne RPC.
- Read ERC-20 token balances and add token contracts.
- Send DOTO transactions signed locally after explicit confirmation.
- Read standard transaction history from DotScan.
- Request V3 swap quotes and submit swaps through the configured DotOne contracts.
- Open DApps in the in-app web frame and use the WalletConnect approval panel.

## Important limitations

This is experimental software and has not undergone an independent security audit. Do not store significant funds in it. The four-digit PIN is an app-access gate, not a substitute for keeping the recovery phrase safe. Anyone who obtains the recovery phrase can control the wallet.

Market values are quoted in WUSDT when a valid pool is found. The peg of WUSDT to USD is not independently verified, so the app must not label WUSDT values as USD.

The DApp iframe cannot bypass a site's frame restrictions and is not equivalent to a native mobile WebView. Some DApps may require an external browser or a compatible WalletConnect flow.

## Development

- Install dependencies: `npm install`
- Start local development: `npm run dev`
- Production build: `npm run build`

Before using real funds, independently verify all contract addresses, transaction parameters, and the wallet's security design.

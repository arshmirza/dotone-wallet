# DotOne Web3 Wallet

A mobile-first Web3 wallet interface prototype built with React, TypeScript, and Vite.

## Current status

This first commit contains a responsive dashboard UI with clearly marked demo balances and placeholder actions. It does **not** create keys, connect to networks, sign transactions, or hold real funds.

## Development

- Install dependencies: `npm install`
- Start local development: `npm run dev`
- Production build: `npm run build`

## Security roadmap

1. Threat model and chain-specific architecture.
2. Audited wallet/key-management libraries and secure local key storage.
3. Recovery flow with careful secret handling.
4. Read-only balance and transaction integrations.
5. Transaction construction, simulation, and explicit signing.
6. Independent security review before any real-funds release.

Never enter a real seed phrase or private key into this prototype.

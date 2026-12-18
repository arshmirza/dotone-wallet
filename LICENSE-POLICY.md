# Third-party license policy

No wallet application source code is copied or forked into this repository.

- No GPL, AGPL, SSPL, or source-available wallet SDKs without explicit approval and legal review.
- No Reown, WalletConnect, AppKit, or WalletKit packages.
- Review exact versions and all transitive dependency licenses before release.
- Permissive licensing is not a security endorsement; cryptographic code needs independent review.

| Direct dependency | Purpose | License |
|---|---|---|
| react / react-dom | UI | MIT |
| viem | EVM RPC and account derivation | MIT |
| @scure/bip39 2.4.0 | BIP-39 mnemonic | MIT |
| idb 8.0.3 | IndexedDB wrapper | ISC |
| vite / @vitejs/plugin-react | Build | MIT |
| typescript | Type checking | Apache-2.0 |
| @types/react* | Types | MIT |

This is not a completed transitive license or vulnerability audit.

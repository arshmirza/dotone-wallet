# Third-party license policy

This project is developed independently. No wallet application source code is copied or forked into this repository.

## Rules

- Do not introduce GPL, AGPL, SSPL, or source-available wallet SDKs without explicit owner approval and a legal review.
- Do not add Reown, WalletConnect, AppKit, or WalletKit packages; the product direction is an independent connection stack.
- For every direct and transitive dependency, record package name, pinned version, license identifier, source URL, and any license exceptions.
- A permissive license is not a security endorsement. Cryptographic libraries require independent security review.
- Keep required MIT/Apache/ISC notices in distributed builds.

## Current direct dependencies

| Package | Purpose | License |
|---|---|---|
| react | UI | MIT |
| react-dom | UI runtime | MIT |
| viem | EVM RPC client | MIT |
| vite | Build tooling | MIT |
| @vitejs/plugin-react | Build tooling | MIT |
| typescript | Type checking | Apache-2.0 |
| @types/react | Type definitions | MIT |
| @types/react-dom | Type definitions | MIT |

This is an initial direct-dependency inventory, not a completed transitive dependency audit. Run an automated license scan before release.

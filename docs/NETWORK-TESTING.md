# DotOne network verification

Run the read-only diagnostics from the wallet app with `runDotOneRpcDiagnostics()`. The function checks:

- `eth_chainId` — must equal 505.
- `eth_blockNumber` — must return a block height.
- `eth_gasPrice` — must return a wei value.
- `eth_getBalance` — queried against the zero address only.

Run `compareDotOneWebSockets()` to compare the two candidate endpoints. It sends only `eth_chainId`; it does not subscribe, request accounts, sign, or broadcast.

A successful static build does not prove that the public RPC or WebSocket endpoint is reachable from a user's device. Record the timestamp, endpoint, result, and error from a real device before declaring the network verified.

Never use a real wallet secret for connectivity tests.

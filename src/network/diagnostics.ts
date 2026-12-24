import { createPublicClient, http } from "viem";
import { dotone } from "./dotone";

export type RpcCheck = {
  name: string;
  ok: boolean;
  value?: string;
  error?: string;
};

/** Read-only diagnostics. Never signs or broadcasts a transaction. */
export async function runDotOneRpcDiagnostics(): Promise<RpcCheck[]> {
  const client = createPublicClient({
    chain: dotone,
    transport: http(dotone.rpcUrls.default.http[0], { timeout: 12_000, retryCount: 0 }),
  });

  const checks = await Promise.all([
    (async (): Promise<RpcCheck> => {
      try {
        const chainId = await client.getChainId();
        return { name: "eth_chainId", ok: chainId === 505, value: String(chainId), error: chainId === 505 ? undefined : "Unexpected chain ID; expected 505." };
      } catch (error) {
        return { name: "eth_chainId", ok: false, error: error instanceof Error ? error.message : "RPC request failed" };
      }
    })(),
    (async (): Promise<RpcCheck> => {
      try {
        return { name: "eth_blockNumber", ok: true, value: String(await client.getBlockNumber()) };
      } catch (error) {
        return { name: "eth_blockNumber", ok: false, error: error instanceof Error ? error.message : "RPC request failed" };
      }
    })(),
    (async (): Promise<RpcCheck> => {
      try {
        return { name: "eth_gasPrice", ok: true, value: (await client.getGasPrice()).toString() };
      } catch (error) {
        return { name: "eth_gasPrice", ok: false, error: error instanceof Error ? error.message : "RPC request failed" };
      }
    })(),
    (async (): Promise<RpcCheck> => {
      try {
        const value = await client.getBalance({ address: "0x0000000000000000000000000000000000000000" });
        return { name: "eth_getBalance (zero address)", ok: true, value: value.toString() };
      } catch (error) {
        return { name: "eth_getBalance (zero address)", ok: false, error: error instanceof Error ? error.message : "RPC request failed" };
      }
    })(),
  ]);
  return checks;
}

/** Tests the JSON-RPC WebSocket handshake without requesting accounts or sending transactions. */
export function testDotOneWebSocket(url: string, timeoutMs = 7_000): Promise<RpcCheck> {
  if (url !== "wss://rpc.dotone.online/ws" && url !== "wss://ws.dotone.online") {
    return Promise.resolve({ name: "WebSocket", ok: false, error: "Endpoint is not in the approved DotOne candidate list." });
  }
  return new Promise((resolve) => {
    let settled = false;
    let socket: WebSocket | undefined;
    const finish = (result: RpcCheck) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { socket?.close(); } catch { /* ignore close errors */ }
      resolve(result);
    };
    const timer = setTimeout(() => finish({ name: url, ok: false, error: "WebSocket connection timed out." }), timeoutMs);
    try {
      const ws = new WebSocket(url);
      socket = ws;
      ws.onopen = () => ws.send(JSON.stringify({ jsonrpc: "2.0", method: "eth_chainId", params: [], id: 1 }));
      ws.onmessage = (event) => {
        try {
          const response = JSON.parse(String(event.data)) as { result?: string; error?: { message?: string } };
          finish(response.result
            ? { name: url, ok: response.result.toLowerCase() === "0x1f9", value: response.result, error: response.result.toLowerCase() === "0x1f9" ? undefined : "Unexpected chain ID." }
            : { name: url, ok: false, error: response.error?.message ?? "Invalid JSON-RPC response." });
        } catch {
          finish({ name: url, ok: false, error: "Invalid JSON-RPC response." });
        }
      };
      ws.onerror = () => finish({ name: url, ok: false, error: "WebSocket connection failed." });
    } catch (error) {
      finish({ name: url, ok: false, error: error instanceof Error ? error.message : "WebSocket connection failed." });
    }
  });
}

export async function compareDotOneWebSockets(): Promise<RpcCheck[]> {
  return Promise.all([
    testDotOneWebSocket("wss://rpc.dotone.online/ws"),
    testDotOneWebSocket("wss://ws.dotone.online"),
  ]);
}

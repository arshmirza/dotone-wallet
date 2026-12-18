import { useState } from "react";
import { connectInjectedWallet, connectWalletConnect, type Eip1193Provider } from "../wallet/connectors";

const DEFAULT_PROJECT_ID = "6cec24c8c5d669d5540e2695391ba3a3";
type Props = {
  provider: Eip1193Provider | null;
  mode: "injected" | "walletconnect" | null;
  onConnect: (provider: Eip1193Provider, address: `0x${string}`, mode: "injected" | "walletconnect") => void;
  onDisconnect: () => void;
};

export function ExternalWalletConnections({ provider, mode, onConnect, onDisconnect }: Props) {
  const [projectId, setProjectId] = useState(DEFAULT_PROJECT_ID);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function run(kind: "injected" | "walletconnect") {
    setBusy(true); setMessage("");
    try {
      const result = kind === "injected" ? await connectInjectedWallet() : await connectWalletConnect(projectId);
      onConnect(result.provider, result.address, result.mode);
      setMessage("اتصال کیف پول خارجی برقرار شد.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "اتصال کیف پول ناموفق بود.");
    } finally { setBusy(false); }
  }

  if (provider) return <section className="external-connect-panel">
    <div><strong>اتصال خارجی فعال</strong><small>{mode === "walletconnect" ? "WalletConnect v2" : "Injected / EIP-1193"}</small></div>
    <button type="button" className="secondary-btn" onClick={onDisconnect}>قطع اتصال خارجی</button>
  </section>;

  return <section className="external-connect-panel">
    <div><strong>اتصال به کیف پول‌های دیگر</strong><small>کلید کیف پول خارجی وارد این برنامه نمی‌شود.</small></div>
    <button type="button" className="secondary-btn" disabled={busy} onClick={() => void run("injected")}>اتصال Injected</button>
    <label>WalletConnect Project ID<input className="wc-project-input" value={projectId} onChange={e => setProjectId(e.target.value)} spellCheck={false} autoComplete="off" /></label>
    <button type="button" className="secondary-btn" disabled={busy} onClick={() => void run("walletconnect")}>{busy ? "در حال اتصال…" : "اتصال با WalletConnect"}</button>
    {message && <p className="external-connect-message">{message}</p>}
  </section>;
}

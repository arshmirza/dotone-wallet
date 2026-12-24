import { useState } from "react";
import { compareDotOneWebSockets, runDotOneRpcDiagnostics, type RpcCheck } from "../network/diagnostics";

export function NetworkDiagnostics() {
  const [checks, setChecks] = useState<RpcCheck[]>([]);
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    setChecks([]);
    try {
      const http = await runDotOneRpcDiagnostics();
      const ws = await compareDotOneWebSockets();
      setChecks([...http, ...ws]);
    } finally {
      setBusy(false);
    }
  }
  return <section className="history-panel">
    <div className="history-heading"><div><span className="section-kicker">READ-ONLY TESTS</span><h2>آزمایش اتصال شبکه</h2></div>
      <button className="secondary-btn" disabled={busy} onClick={() => void run()}>{busy ? "در حال آزمایش…" : "اجرای تست‌ها"}</button>
    </div>
    <p>فقط درخواست‌های خواندنی؛ هیچ کیف پولی باز نمی‌شود و هیچ تراکنشی ارسال نمی‌شود.</p>
    {checks.map((check) => <div className="history-item" key={check.name}>
      <span className="history-direction">{check.ok ? "موفق" : "ناموفق"}</span>
      <span className="history-address">{check.name}</span>
      <strong>{check.value ?? check.error ?? "—"}</strong>
    </div>)}
  </section>;
}

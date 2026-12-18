import { useEffect, useState } from "react";
import { createPublicClient, formatEther, http, isAddress, type Address } from "viem";
import { dotone } from "./network/dotone";

const client = createPublicClient({
  chain: dotone,
  transport: http(dotone.rpcUrls.default.http[0], { timeout: 12_000 }),
});

type NetworkState = {
  status: "checking" | "online" | "offline";
  chainId?: number;
  block?: bigint;
  error?: string;
};

export default function App() {
  const [network, setNetwork] = useState<NetworkState>({ status: "checking" });
  const [address, setAddress] = useState("");
  const [balance, setBalance] = useState<string | null>(null);
  const [balanceError, setBalanceError] = useState("");
  const [loadingBalance, setLoadingBalance] = useState(false);

  useEffect(() => {
    let active = true;
    const check = async () => {
      try {
        const [chainId, block] = await Promise.all([
          client.getChainId(),
          client.getBlockNumber(),
        ]);
        if (active) setNetwork({ status: chainId === 505 ? "online" : "offline", chainId, block });
      } catch (error) {
        if (active) setNetwork({ status: "offline", error: error instanceof Error ? error.message : "RPC unavailable" });
      }
    };
    void check();
    const timer = window.setInterval(() => void check(), 30_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  async function checkBalance(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBalance(null);
    setBalanceError("");
    if (!isAddress(address)) {
      setBalanceError("آدرس معتبر EVM وارد کن.");
      return;
    }
    setLoadingBalance(true);
    try {
      const value = await client.getBalance({ address: address as Address });
      setBalance(formatEther(value));
    } catch {
      setBalanceError("دریافت موجودی ناموفق بود؛ اتصال RPC را بررسی کن.");
    } finally {
      setLoadingBalance(false);
    }
  }

  return (
    <main className="shell">
      <header className="topbar">
        <a className="brand" href="#" aria-label="DotOne Wallet home">
          <span className="brand-mark"><span /></span>
          <span>DOTONE <b>WALLET</b></span>
        </a>
        <span className="preview-tag">معماری مستقل · پیش‌نمایش</span>
      </header>

      <section className="hero">
        <div className="eyebrow"><i /> DOTONE SMART CHAIN</div>
        <h1>کیف پولی برای<br /><em>شبکه‌ی خودمان.</em></h1>
        <p className="intro">پایه‌ی مستقل DotOne Wallet؛ بدون فورک کیف پول‌های دیگر و بدون اتصال به Reown یا WalletConnect.</p>
        <div className="hero-actions">
          <a className="primary-btn" href="#network">مشاهده وضعیت شبکه <span>↙</span></a>
          <span className="chain-pill">CHAIN ID <strong>505</strong></span>
        </div>
      </section>

      <section className="dashboard" id="network">
        <div className="section-heading">
          <div><span className="section-kicker">01 / NETWORK</span><h2>وضعیت شبکه</h2></div>
          <span className={`status ${network.status}`}><i />{network.status === "online" ? "متصل" : network.status === "checking" ? "در حال بررسی" : "قطع"}</span>
        </div>
        <div className="stats-grid">
          <div className="stat-card"><span>شبکه</span><strong>DotOne</strong><small>Smart Chain</small></div>
          <div className="stat-card"><span>Chain ID</span><strong>505</strong><small>0x1f9</small></div>
          <div className="stat-card"><span>آخرین بلاک</span><strong className="numeric">{network.block?.toString() ?? "—"}</strong><small>Live RPC</small></div>
          <div className="stat-card"><span>ارز اصلی</span><strong>DOTO</strong><small>18 decimals</small></div>
        </div>
        {network.error && <p className="inline-error">RPC: {network.error}</p>}
      </section>

      <section className="balance-panel">
        <div className="section-heading">
          <div><span className="section-kicker">02 / READ ONLY</span><h2>بررسی موجودی</h2></div>
          <span className="read-only">فقط خواندنی</span>
        </div>
        <p>آدرس عمومی کیف پول را وارد کن؛ این بخش فقط موجودی DOTO را از شبکه می‌خواند و هیچ کلید خصوصی یا عبارت بازیابی نمی‌خواهد.</p>
        <form onSubmit={checkBalance}>
          <label htmlFor="wallet-address">آدرس عمومی</label>
          <div className="address-row">
            <input id="wallet-address" value={address} onChange={(e) => setAddress(e.target.value.trim())} placeholder="0x..." spellCheck={false} autoComplete="off" />
            <button type="submit" disabled={loadingBalance}>{loadingBalance ? "..." : "بررسی"}</button>
          </div>
        </form>
        {balance !== null && <div className="balance-result"><span>موجودی DOTO</span><strong>{Number(balance).toLocaleString("en-US", { maximumFractionDigits: 6 })} <small>DOTO</small></strong></div>}
        {balanceError && <p className="inline-error">{balanceError}</p>}
      </section>

      <section className="architecture">
        <div className="section-heading"><div><span className="section-kicker">03 / CORE DESIGN</span><h2>معماری مستقل</h2></div></div>
        <div className="layers">
          <div className="layer"><span>01</span><div><strong>Wallet Core</strong><small>حساب‌ها، بازیابی و امضای امن</small></div><b>در حال طراحی</b></div>
          <div className="layer"><span>02</span><div><strong>DApp Provider</strong><small>EIP-1193 و EIP-6963</small></div><b>مرحله بعد</b></div>
          <div className="layer"><span>03</span><div><strong>Native DApp Browser</strong><small>WebView ایمن و پل ارتباطی</small></div><b>مرحله بعد</b></div>
          <div className="layer active"><span>04</span><div><strong>DotOne Network Adapter</strong><small>RPC، Chain ID، ارز DOTO و اکسپلورر</small></div><b>فعال</b></div>
        </div>
      </section>

      <footer><span>DOTONE WALLET <b>·</b> INDEPENDENT BUILD</span><span>این نسخه هنوز کیف پول عملیاتی نیست.</span></footer>
    </main>
  );
}
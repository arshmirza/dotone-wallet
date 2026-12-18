import { useState } from "react";
import { isAddress, type Address } from "viem";
import { readErc20Token, sendErc20Token, isTokenAddress } from "../wallet/erc20";
import type { Eip1193Provider } from "../wallet/connectors";

const DOTO_TOKEN = "0x044b2ED77214aeA517e811f5c80980511F8ff326" as Address;
type Props = { address: Address; phrase: string; externalProvider: Eip1193Provider | null };

export function TokenManager({ address, phrase, externalProvider }: Props) {
  const [contractAddress, setContractAddress] = useState<string>(DOTO_TOKEN);
  const [token, setToken] = useState<Awaited<ReturnType<typeof readErc20Token>> | null>(null);
  const [recipient, setRecipient] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [txHash, setTxHash] = useState("");

  async function loadToken() {
    setBusy(true); setMessage(""); setToken(null); setTxHash("");
    try {
      if (!isTokenAddress(contractAddress)) throw new Error("آدرس قرارداد توکن معتبر نیست.");
      const result = await readErc20Token(contractAddress, address);
      setToken(result);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "خواندن قرارداد توکن ناموفق بود.");
    } finally { setBusy(false); }
  }

  async function transfer() {
    setMessage(""); setTxHash("");
    if (!token) return;
    if (!isAddress(recipient)) { setMessage("آدرس مقصد معتبر نیست."); return; }
    if (!amount || Number(amount) <= 0) { setMessage("مقدار انتقال معتبر نیست."); return; }
    if (!window.confirm(`انتقال ${amount} ${token.symbol} به ${recipient}؟ قبل از تأیید، جزئیات را بررسی کن.`)) return;
    setBusy(true);
    try {
      const hash = await sendErc20Token(address, phrase, externalProvider, token.address, recipient as Address, amount, token.decimals);
      setTxHash(hash); setAmount(""); setRecipient("");
      setMessage("تراکنش توکن به شبکه ارسال شد.");
      await loadToken();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "ارسال توکن ناموفق بود.");
    } finally { setBusy(false); }
  }

  return <section className="token-manager">
    <div className="token-manager-heading"><div><span className="section-kicker">ERC-20 ASSETS</span><h2>توکن‌های شبکه</h2></div><span className="token-chain">DOTONE · 505</span></div>
    <p>آدرس قرارداد را وارد کن تا نام، نماد، اعشار و موجودی مستقیماً از قرارداد خوانده شود. قیمت دلاریِ تأییدنشده نمایش داده نمی‌شود.</p>
    <label>آدرس قرارداد توکن<input value={contractAddress} onChange={e => setContractAddress(e.target.value.trim())} spellCheck={false} /></label>
    <button className="secondary-btn" type="button" disabled={busy} onClick={() => void loadToken()}>{busy ? "در حال خواندن قرارداد…" : "خواندن موجودی توکن"}</button>
    {token && <div className="token-info"><div><strong>{token.symbol}</strong><small>{token.name}</small></div><b>{Number(token.balance).toLocaleString("en-US",{maximumFractionDigits:8})}</b><small>{token.symbol} · {token.decimals} decimals</small></div>}
    {token && <div className="token-transfer"><h3>ارسال {token.symbol}</h3><label>آدرس مقصد<input value={recipient} onChange={e=>setRecipient(e.target.value.trim())} placeholder="0x..." /></label><label>مقدار<input value={amount} onChange={e=>setAmount(e.target.value)} inputMode="decimal" placeholder="0.0" /></label><button className="secondary-btn" type="button" disabled={busy} onClick={() => void transfer()}>{busy ? "در حال ارسال…" : "ارسال توکن"}</button></div>}
    {message && <p className="token-message">{message}</p>}
    {txHash && <a className="token-tx-link" href={`https://dotscan.one/tx/${txHash}`} target="_blank" rel="noreferrer">مشاهده تراکنش در DotScan ↗</a>}
  </section>;
}

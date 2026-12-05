import { useEffect, useState } from 'react'
import { formatEther, getAddress, JsonRpcProvider, Wallet as EthersWallet, type HDNodeWallet } from 'ethers'
import { ArrowDownLeft, ArrowUpRight, Bell, Copy, Globe2, LayoutDashboard, LockKeyhole, Plus, QrCode, Settings2, ShieldCheck, Wallet, ArrowLeftRight, ChevronDown } from 'lucide-react'

const assets = [
  { symbol: 'BTC', name: 'Bitcoin', amount: '0.0842', value: '$5,712.40', change: '+2.4%', color: 'orange', mark: '₿' },
  { symbol: 'ETH', name: 'Ethereum', amount: '1.284', value: '$4,186.20', change: '+1.8%', color: 'purple', mark: 'Ξ' },
  { symbol: 'TON', name: 'Toncoin', amount: '245.00', value: '$1,470.00', change: '+5.2%', color: 'blue', mark: '◈' },
]

const activity = [
  { title: 'Received Bitcoin', detail: 'Today · 10:42 AM', amount: '+0.012 BTC', value: '+$814.20', incoming: true, symbol: '₿', color: 'orange' },
  { title: 'Sent Ethereum', detail: 'Yesterday · 6:18 PM', amount: '−0.15 ETH', value: '−$489.30', incoming: false, symbol: 'Ξ', color: 'purple' },
  { title: 'Received Toncoin', detail: 'Dec 02 · 2:05 PM', amount: '+50 TON', value: '+$300.00', incoming: true, symbol: '◈', color: 'blue' },
]

export default function App() {
  const [active, setActive] = useState('Overview')
  const [notice, setNotice] = useState('')
  const [networkStatus, setNetworkStatus] = useState<'checking' | 'connected' | 'error'>('checking')
  const [latestBlock, setLatestBlock] = useState<number | null>(null)
  const [networkMessage, setNetworkMessage] = useState('Connecting to DotOne RPC…')
  const [walletAddress, setWalletAddress] = useState('')
  const [dotoBalance, setDotoBalance] = useState<string | null>(null)
  const [balanceMessage, setBalanceMessage] = useState('Enter a public DotOne/EVM address to check its DOTO balance.')
  const [balanceLoading, setBalanceLoading] = useState(false)
  const [createdWallet, setCreatedWallet] = useState<HDNodeWallet | null>(null)
  const [showRecovery, setShowRecovery] = useState(false)
  const [backupConfirmed, setBackupConfirmed] = useState(false)

  useEffect(() => {
    let active = true
    const provider = new JsonRpcProvider('https://rpc.dotone.online', 505, { staticNetwork: true })
    const checkNetwork = async () => {
      try {
        const network = await provider.getNetwork()
        if (Number(network.chainId) !== 505) throw new Error('Unexpected network Chain ID')
        const block = await provider.getBlockNumber()
        if (!active) return
        setLatestBlock(block)
        setNetworkStatus('connected')
        setNetworkMessage('Connected · DotOne Mainnet · Chain ID 505')
      } catch {
        if (!active) return
        setNetworkStatus('error')
        setNetworkMessage('RPC connection unavailable. Please try again later.')
      }
    }
    void checkNetwork()
    return () => { active = false; void provider.destroy() }
  }, [])

  const checkDotoBalance = async () => {
    let provider: JsonRpcProvider | undefined
    try {
      const address = getAddress(walletAddress.trim())
      setBalanceLoading(true)
      setBalanceMessage('Reading balance from DotOne Mainnet…')
      provider = new JsonRpcProvider('https://rpc.dotone.online', 505, { staticNetwork: true })
      const balance = await provider.getBalance(address)
      setDotoBalance(formatEther(balance))
      setBalanceMessage(`Balance loaded for ${address.slice(0, 8)}…${address.slice(-6)}`)
    } catch {
      setDotoBalance(null)
      setBalanceMessage('Invalid address or RPC request failed. Check the public address and try again.')
    } finally {
      setBalanceLoading(false)
      if (provider) await provider.destroy()
    }
  }

  const createNewWallet = () => {
    try {
      const wallet = EthersWallet.createRandom()
      if (!wallet.mnemonic?.phrase) throw new Error('Recovery phrase unavailable')
      setCreatedWallet(wallet)
      setWalletAddress(wallet.address)
      setDotoBalance(null)
      setBalanceMessage('Wallet created locally. Check its on-chain balance below.')
      setBackupConfirmed(false)
      setShowRecovery(true)
    } catch {
      setNotice('Wallet generation failed. Please try again on a secure device.')
    }
  }

  const copyAddress = async () => {
    try {
      await navigator.clipboard.writeText('EQDemoDotOneWalletAddressOnly')
      setNotice('Demo address copied')
    } catch {
      setNotice('Clipboard is unavailable in this browser')
    }
    window.setTimeout(() => setNotice(''), 2400)
  }

  const recoveryPhrase = createdWallet?.mnemonic?.phrase ?? ''

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#" aria-label="DotOne home"><span className="brand-mark">D<span>·</span></span><span>dotone<span className="brand-light"> wallet</span></span></a>
        <div className="network"><span className="network-dot" /> Test interface <ChevronDown size={14} /></div>
        <nav className="nav-list" aria-label="Main navigation">
          {[['Overview', LayoutDashboard], ['My assets', Wallet], ['Activity', ArrowLeftRight]].map(([label, Icon]) => (
            <button key={label as string} className={active === label ? 'nav-item selected' : 'nav-item'} onClick={() => setActive(label as string)}>
              <Icon size={18} /> {label as string}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="security-card"><ShieldCheck size={19} /><strong>Self-custody first</strong><p>Your keys should stay yours. Security features are being built.</p></div>
          <button className="nav-item"><Settings2 size={18} /> Settings</button>
          <div className="profile"><div className="avatar">D</div><div><strong>My wallet</strong><small>Demo profile</small></div><ChevronDown size={15} /></div>
        </div>
      </aside>

      <section className="main-panel">
        <header className="topbar"><div className="mobile-brand"><span className="brand-mark">D<span>·</span></span> dotone</div><div className="breadcrumb">Wallet <span>/</span> {active}</div><div className="top-actions"><button className="icon-btn" aria-label="Language"><Globe2 size={18} /></button><button className="icon-btn" aria-label="Notifications"><Bell size={18} /></button><div className="avatar small">D</div></div></header>
        <div className="content">
          <div className="page-heading"><div><div className="eyebrow">YOUR WEB3 HOME</div><h1>{active}</h1><p className="subheading">One place for your digital assets.</p></div><button className="network-pill"><span className="network-dot" /> Multi-chain <ChevronDown size={14} /></button></div>

          <section className="balance-card">
            <div className="balance-top"><span>Wallet status</span><LockKeyhole size={17} /></div>
            <div className="balance-value" style={{ fontSize: 'clamp(22px, 4vw, 30px)' }}>{createdWallet ? 'Wallet created' : 'No wallet created'}</div>
            <div className="balance-change"><span>{createdWallet ? 'Local session only' : 'Not connected'}</span> <small>{createdWallet ? `${createdWallet.address.slice(0, 10)}…${createdWallet.address.slice(-8)}` : 'Create a new wallet. Public address lookup below is separate.'}</small></div>
            <div className="balance-actions"><button className="primary-btn" onClick={createNewWallet}><Plus size={17} /> Create wallet</button><button className="secondary-btn" onClick={() => setNotice('Connect flow is not enabled in this prototype.')}><ArrowDownLeft size={17} /> Receive</button><button className="secondary-btn" onClick={() => setNotice('Send flow is not enabled in this prototype.')}><ArrowUpRight size={17} /> Send</button></div>
            <div className="balance-glow" />
          </section>

          <section className="network-status-card" aria-live="polite">
            <div className="network-status-heading">
              <div><span className="eyebrow">NETWORK CONNECTION</span><h2>DotOne Smart Chain</h2></div>
              <span className={`connection-state ${networkStatus}`}><i />{networkStatus === 'connected' ? 'Connected' : networkStatus === 'error' ? 'Unavailable' : 'Checking'}</span>
            </div>
            <p>{networkMessage}</p>
            <div className="network-stats">
              <div><small>Chain ID</small><strong>505</strong></div>
              <div><small>Native token</small><strong>DOTO</strong></div>
              <div><small>Latest block</small><strong>{latestBlock === null ? '—' : latestBlock.toLocaleString()}</strong></div>
            </div>
            <small className="read-only-note">Read-only connection · No wallet keys or transactions are used.</small>
          </section>

          <section className="doto-balance-card">
            <div className="eyebrow">ON-CHAIN BALANCE LOOKUP</div>
            <h2>Check DOTO balance</h2>
            <p>Read-only lookup using the public DotOne JSON-RPC endpoint. Only enter a public wallet address.</p>
            <div className="address-input-row">
              <input aria-label="Public wallet address" value={walletAddress} onChange={(event) => setWalletAddress(event.target.value)} placeholder="0x… public wallet address" spellCheck={false} />
              <button className="primary-btn" onClick={checkDotoBalance} disabled={balanceLoading || !walletAddress.trim()}>{balanceLoading ? 'Checking…' : 'Check balance'}</button>
            </div>
            <div className="balance-result" aria-live="polite">
              <span>{balanceMessage}</span>
              {dotoBalance !== null && <strong>{Number(dotoBalance).toLocaleString(undefined,{maximumFractionDigits:8})} DOTO</strong>}
            </div>
            <a className="explorer-link" href="https://dotscan.one/" target="_blank" rel="noreferrer">Open DotOne Explorer ↗</a>
          </section>

          <div className="section-title"><div><h2>Your assets</h2><p>Track your multi-chain portfolio</p></div><button className="text-btn">View all <span>→</span></button></div>
          <section className="asset-grid">
            {assets.map(asset => <article className="asset-card" key={asset.symbol}><div className="asset-head"><div className={`coin-icon ${asset.color}`}>{asset.mark}</div><div className="asset-name"><strong>{asset.name}</strong><small>{asset.symbol}</small></div><span className="asset-change">{asset.change}</span></div><div className="asset-value">{asset.value}</div><div className="asset-amount">{asset.amount} {asset.symbol}</div></article>)}
          </section>

          <div className="section-title activity-title"><div><h2>Recent activity</h2><p>Your latest wallet movements</p></div><button className="text-btn" onClick={() => setActive('Activity')}>See history <span>→</span></button></div>
          <section className="activity-card">
            {activity.map((item) => <div className="activity-row" key={item.title}><div className={`activity-icon ${item.color}`}>{item.symbol}</div><div className="activity-description"><strong>{item.title}</strong><small>{item.detail}</small></div><div className="activity-amount"><strong className={item.incoming ? 'positive' : ''}>{item.amount}</strong><small>{item.value}</small></div><div className="activity-status">Demo</div></div>)}
          </section>

          <div className="address-strip"><div className="address-icon"><LockKeyhole size={18} /></div><div><strong>Wallet address</strong><small>Demo only · No real funds connected</small></div><button className="copy-btn" onClick={copyAddress}><Copy size={15} /> Copy</button><button className="qr-btn" aria-label="Show QR code" onClick={() => setNotice('QR receive feature is coming soon.')}><QrCode size={18} /></button></div>
          <footer>© 2026 DotOne Wallet <span>Built for your freedom.</span></footer>
        </div>
      </section>
      {showRecovery && createdWallet && recoveryPhrase && <div className="wallet-modal-backdrop"><section className="wallet-modal" role="dialog" aria-modal="true" aria-labelledby="recovery-title"><div className="eyebrow">SECRET RECOVERY PHRASE</div><h2 id="recovery-title">Back up your new wallet</h2><p>Write these 12 words down in the correct order and keep them offline. Anyone with this phrase can control the wallet.</p><div className="recovery-words">{recoveryPhrase.split(' ').map((word, index) => <div key={index}><small>{index + 1}</small><strong>{word}</strong></div>)}</div><div className="recovery-warning">Never share this phrase. DotOne Wallet will not send it to any server. This prototype keeps the wallet only in memory; refreshing or closing the page will lose access unless you have saved the phrase.</div><label className="backup-confirm"><input type="checkbox" checked={backupConfirmed} onChange={event => setBackupConfirmed(event.target.checked)} /> I have safely written down my recovery phrase.</label><div className="wallet-modal-actions"><button className="secondary-btn" onClick={() => setShowRecovery(false)}>Close</button><button className="primary-btn" disabled={!backupConfirmed} onClick={() => { setShowRecovery(false); setNotice('Wallet created in this browser session. Keep your recovery phrase safe.') }}>Continue</button></div></section></div>}
      {notice && <div className="toast" role="status">{notice}</div>}
      <div className="prototype-note"><ShieldCheck size={15} /> Prototype preview · Never send real funds to this interface</div>
    </main>
  )
}
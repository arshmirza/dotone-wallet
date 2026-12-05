import { useEffect, useRef, useState } from 'react'
import { formatEther, getAddress, JsonRpcProvider, Wallet as EthersWallet } from 'ethers'
import { ArrowDownLeft, ArrowUpRight, Copy, Eye, EyeOff, KeyRound, LockKeyhole, LogOut, Plus, ShieldCheck, RefreshCw, Wallet, Activity, Settings, ChevronRight } from 'lucide-react'

const STORAGE_KEY = 'dotone.wallet.v1'
const RPC_URL = 'https://rpc.dotone.online'
const CHAIN_ID = 505
const AUTO_LOCK_MS = 5 * 60 * 1000

type StoredWallet = { version: 1; salt: string; iv: string; ciphertext: string }
type WalletData = { address: string; privateKey: string }
type ActiveWallet = { address: string; privateKey: string }

const toBase64 = (bytes: Uint8Array) => btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''))
const fromBase64 = (value: string) => Uint8Array.from(atob(value), char => char.charCodeAt(0))
const randomBytes = (length: number) => crypto.getRandomValues(new Uint8Array(length))
const asArrayBuffer = (value: Uint8Array) => Uint8Array.from(value).buffer as ArrayBuffer

async function deriveEncryptionKey(password: string, salt: Uint8Array) {
  const material = await crypto.subtle.importKey('raw', asArrayBuffer(new TextEncoder().encode(password)), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: asArrayBuffer(salt), iterations: 310000, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}

async function encryptWallet(data: WalletData, password: string): Promise<StoredWallet> {
  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const key = await deriveEncryptionKey(password, salt)
  const plaintext = new TextEncoder().encode(JSON.stringify(data))
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: asArrayBuffer(iv) }, key, asArrayBuffer(plaintext))
  return { version: 1, salt: toBase64(salt), iv: toBase64(iv), ciphertext: toBase64(new Uint8Array(encrypted)) }
}

async function decryptWallet(record: StoredWallet, password: string): Promise<WalletData> {
  if (record.version !== 1) throw new Error('Unsupported wallet format')
  const key = await deriveEncryptionKey(password, fromBase64(record.salt))
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: asArrayBuffer(fromBase64(record.iv)) }, key, asArrayBuffer(fromBase64(record.ciphertext)))
  const parsed = JSON.parse(new TextDecoder().decode(plaintext)) as WalletData
  if (!parsed.privateKey || getAddress(parsed.address) !== new EthersWallet(parsed.privateKey).address) throw new Error('Wallet data validation failed')
  return parsed
}

function readStoredWallet(): StoredWallet | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? JSON.parse(raw) as StoredWallet : null
  } catch {
    return null
  }
}

export default function App() {
  const [storedExists, setStoredExists] = useState(() => Boolean(readStoredWallet()))
  const [wallet, setWallet] = useState<ActiveWallet | null>(null)
  const [screen, setScreen] = useState<'home' | 'create' | 'restore' | 'unlock'>(() => readStoredWallet() ? 'unlock' : 'home')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [phraseInput, setPhraseInput] = useState('')
  const [recoveryPhrase, setRecoveryPhrase] = useState('')
  const [showPhrase, setShowPhrase] = useState(false)
  const [phraseConfirmed, setPhraseConfirmed] = useState(false)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [balance, setBalance] = useState<string | null>(null)
  const [balanceStatus, setBalanceStatus] = useState('Balance has not been checked.')
  const [networkStatus, setNetworkStatus] = useState<'checking' | 'connected' | 'error'>('checking')
  const [latestBlock, setLatestBlock] = useState<number | null>(null)
  const [showAddress, setShowAddress] = useState(false)
  const [activeTab, setActiveTab] = useState<'wallet' | 'activity' | 'settings'>('wallet')
  const [lastActivity, setLastActivity] = useState(Date.now())
  const phraseRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    let alive = true
    const provider = new JsonRpcProvider(RPC_URL, CHAIN_ID, { staticNetwork: true })
    provider.getNetwork().then(async network => {
      if (Number(network.chainId) !== CHAIN_ID) throw new Error('Wrong chain')
      const block = await provider.getBlockNumber()
      if (alive) { setLatestBlock(block); setNetworkStatus('connected') }
    }).catch(() => { if (alive) setNetworkStatus('error') })
    return () => { alive = false; void provider.destroy() }
  }, [])

  useEffect(() => {
    if (!wallet) return
    const touch = () => setLastActivity(Date.now())
    const events = ['pointerdown', 'keydown', 'touchstart']
    events.forEach(event => window.addEventListener(event, touch, { passive: true }))
    const timer = window.setInterval(() => {
      if (Date.now() - lastActivity >= AUTO_LOCK_MS) lockWallet()
    }, 5000)
    return () => {
      events.forEach(event => window.removeEventListener(event, touch))
      window.clearInterval(timer)
    }
  }, [wallet, lastActivity])

  const lockWallet = () => {
    setWallet(null)
    setPassword('')
    setBalance(null)
    setBalanceStatus('Unlock your wallet to view its balance.')
    setScreen('unlock')
    setNotice('Wallet locked.')
  }

  const finishWalletSetup = async (data: WalletData, phrase?: string) => {
    if (!crypto?.subtle) throw new Error('Secure browser storage is unavailable. Open the wallet over HTTPS.')
    const encrypted = await encryptWallet(data, password)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(encrypted))
    setStoredExists(true)
    setWallet(data)
    setLastActivity(Date.now())
    setPassword('')
    setConfirmPassword('')
    setPhraseInput('')
    setBalance(null)
    setBalanceStatus('Checking your DotOne balance…')
    if (phrase) {
      setRecoveryPhrase(phrase)
      setShowPhrase(true)
      setPhraseConfirmed(false)
    } else {
      setScreen('home')
      setNotice('Wallet restored and encrypted on this device.')
    }
  }

  const createWallet = async () => {
    if (password.length < 12) { setNotice('Use a password with at least 12 characters.'); return }
    if (password !== confirmPassword) { setNotice('The passwords do not match.'); return }
    setBusy(true)
    try {
      const generated = EthersWallet.createRandom()
      if (!generated.mnemonic?.phrase) throw new Error('Recovery phrase could not be generated')
      await finishWalletSetup({ address: generated.address, privateKey: generated.privateKey }, generated.mnemonic.phrase)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Wallet creation failed.')
    } finally { setBusy(false) }
  }

  const restoreWallet = async () => {
    if (password.length < 12) { setNotice('Use a password with at least 12 characters.'); return }
    if (password !== confirmPassword) { setNotice('The passwords do not match.'); return }
    setBusy(true)
    try {
      const words = phraseInput.trim().toLowerCase().split(/\s+/).join(' ')
      if (words.split(' ').length !== 12 && words.split(' ').length !== 15 && words.split(' ').length !== 18 && words.split(' ').length !== 21 && words.split(' ').length !== 24) {
        throw new Error('Enter a valid 12, 15, 18, 21 or 24-word recovery phrase.')
      }
      const restored = EthersWallet.fromPhrase(words)
      await finishWalletSetup({ address: restored.address, privateKey: restored.privateKey })
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Recovery phrase is invalid.')
    } finally { setBusy(false) }
  }

  const unlockWallet = async () => {
    const record = readStoredWallet()
    if (!record) { setStoredExists(false); setScreen('home'); setNotice('No saved wallet was found on this device.'); return }
    setBusy(true)
    try {
      const data = await decryptWallet(record, password)
      setWallet(data)
      setPassword('')
      setLastActivity(Date.now())
      setScreen('home')
      setNotice('Wallet unlocked.')
    } catch {
      setNotice('Incorrect password or damaged wallet data.')
    } finally { setBusy(false) }
  }

  const checkBalance = async () => {
    if (!wallet) return
    setBalanceStatus('Reading the DotOne Mainnet balance…')
    let provider: JsonRpcProvider | undefined
    try {
      provider = new JsonRpcProvider(RPC_URL, CHAIN_ID, { staticNetwork: true })
      const amount = await provider.getBalance(wallet.address)
      setBalance(formatEther(amount))
      setBalanceStatus('Live balance · DotOne Mainnet')
    } catch {
      setBalance(null)
      setBalanceStatus('Balance could not be loaded. Try again later.')
    } finally {
      if (provider) await provider.destroy()
    }
  }

  useEffect(() => { if (wallet) void checkBalance() }, [wallet?.address])

  const copyAddress = async () => {
    if (!wallet) return
    try {
      await navigator.clipboard.writeText(wallet.address)
      setNotice('Public address copied.')
    } catch { setNotice('Clipboard is unavailable in this browser.') }
  }

  const completeBackup = () => {
    setShowPhrase(false)
    setRecoveryPhrase('')
    setPhraseConfirmed(false)
    setScreen('home')
    setNotice('Wallet created. Your recovery phrase will not be shown again.')
  }

  const resetLocalWallet = () => {
    const accepted = window.confirm('This removes the encrypted wallet from this browser. Continue only if you have your recovery phrase safely backed up.')
    if (!accepted) return
    localStorage.removeItem(STORAGE_KEY)
    setStoredExists(false)
    setWallet(null)
    setPassword('')
    setScreen('home')
    setNotice('Encrypted wallet removed from this device.')
  }

  if (recoveryPhrase) {
    return (
    <main className="wallet-shell">
      <header className="wallet-header">
        <div className="brand-lockup"><span className="brand-mark">D<span>·</span></span><span>dotone <i>wallet</i></span></div>
        <div className="header-actions">
          <span className={'network-chip ' + networkStatus}><i/>DotOne {networkStatus === 'connected' ? 'Connected' : networkStatus === 'error' ? 'Offline' : 'Checking'}</span>
          <button className="icon-button" onClick={lockWallet} aria-label="Lock wallet"><LockKeyhole size={18}/></button>
        </div>
      </header>
      <section className="wallet-content">
        {activeTab === 'wallet' && <>
          <div className="welcome-row">
            <div><p className="eyebrow">YOUR SELF-CUSTODY WALLET</p><h1>My wallet</h1><p className="muted">Your assets, under your control.</p></div>
            <button className="icon-button" onClick={checkBalance} aria-label="Refresh balance"><RefreshCw size={18}/></button>
          </div>
          <section className="main-balance">
            <div className="balance-label"><span>TOTAL PORTFOLIO</span><button className="balance-eye" onClick={() => setShowAddress(value => !value)} aria-label="Toggle balance visibility">{showAddress ? <EyeOff size={16}/> : <Eye size={16}/>}</button></div>
            <div className="balance-number">{showAddress ? '••••••••' : balance === null ? '—' : Number(balance).toLocaleString(undefined, { maximumFractionDigits: 8 })}<span> DOTO</span></div>
            <p className="balance-caption">{balanceStatus}</p>
            <div className="action-row">
              <button className="action-button" onClick={copyAddress}><ArrowDownLeft size={18}/> Receive</button>
              <button className="action-button disabled-action" disabled title="Sending is not enabled until transaction signing and review are completed"><ArrowUpRight size={18}/> Send</button>
            </div>
          </section>
          <section className="asset-section">
            <div className="section-title"><div><h2>Assets</h2><p>Your on-chain holdings</p></div><span className="asset-count">01 ASSET</span></div>
            <button className="asset-row" onClick={checkBalance}>
              <span className="coin-icon doto-icon">D</span>
              <span className="asset-name"><strong>DotOne</strong><small>DOTO · Mainnet</small></span>
              <span className="asset-amount"><strong>{balance === null ? '—' : Number(balance).toLocaleString(undefined, { maximumFractionDigits: 6 })}</strong><small>{balance === null ? 'Balance unavailable' : 'DOTO'}</small></span>
              <ChevronRight size={16}/>
            </button>
            <div className="asset-note"><ShieldCheck size={15}/> Only verified, connected assets are shown. More networks will be added after integration.</div>
          </section>
          <section className="panel address-panel">
            <div className="panel-heading"><div><h2>Wallet address</h2><p>Your public DotOne address</p></div><button className="icon-button" onClick={() => setShowAddress(value => !value)} aria-label="Toggle address visibility">{showAddress ? <EyeOff size={17}/> : <Eye size={17}/>}</button></div>
            <div className="address-value">{showAddress ? wallet.address : wallet.address.slice(0, 8) + '••••••••••••••••' + wallet.address.slice(-6)}</div>
            <button className="copy-address" onClick={copyAddress}><Copy size={15}/> Copy public address</button>
          </section>
        </>}
        {activeTab === 'activity' && <section className="tab-page">
          <p className="eyebrow">TRANSACTION RECORD</p><h1>Activity</h1><p className="muted">Your wallet transactions in one place.</p>
          <div className="empty-state"><span className="empty-icon"><Activity size={25}/></span><h2>No activity yet</h2><p>Transactions will appear here when transaction history indexing is connected. No sample transactions are displayed.</p></div>
        </section>}
        {activeTab === 'settings' && <section className="tab-page">
          <p className="eyebrow">PREFERENCES & PROTECTION</p><h1>Settings</h1><p className="muted">Manage access to your DotOne wallet.</p>
          <section className="panel security-panel">
            <div className="panel-heading"><div><h2><ShieldCheck size={18}/> Security</h2><p>Your wallet is encrypted on this device.</p></div><span className="secure-tag">Protected</span></div>
            <div className="security-row"><span>Encrypted local storage</span><strong>Enabled</strong></div>
            <div className="security-row"><span>Automatic lock</span><strong>5 minutes</strong></div>
            <div className="security-row"><span>Network</span><strong>Chain ID {CHAIN_ID} · Block {latestBlock ?? '—'}</strong></div>
            <button className="danger-button" onClick={lockWallet}><LockKeyhole size={16}/> Lock wallet now</button>
          </section>
          <button className="text-button remove-button" onClick={resetLocalWallet}><LogOut size={15}/> Remove encrypted wallet from this device</button>
          <p className="disclaimer">Only the native DOTO balance is connected at this stage. Sending and other networks are not enabled. Do not deposit funds until the wallet has been independently security-reviewed.</p>
        </section>}
      </section>
      <nav className="bottom-nav" aria-label="Main navigation">
        <button className={activeTab === 'wallet' ? 'nav-item active' : 'nav-item'} onClick={() => setActiveTab('wallet')}><Wallet size={19}/><span>Wallet</span></button>
        <button className={activeTab === 'activity' ? 'nav-item active' : 'nav-item'} onClick={() => setActiveTab('activity')}><Activity size={19}/><span>Activity</span></button>
        <button className={activeTab === 'settings' ? 'nav-item active' : 'nav-item'} onClick={() => setActiveTab('settings')}><Settings size={19}/><span>Settings</span></button>
      </nav>
      {notice && <div className="toast" role="status">{notice}</div>}
    </main>
  )
}

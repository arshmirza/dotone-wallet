import { useEffect, useRef, useState } from 'react'
import { formatEther, getAddress, JsonRpcProvider, Wallet as EthersWallet } from 'ethers'
import { ArrowDownLeft, ArrowUpRight, Copy, Eye, EyeOff, KeyRound, LockKeyhole, LogOut, Plus, ShieldCheck, RefreshCw, Gem, Wallet, Activity, Settings, ChevronRight, Clock3 } from 'lucide-react'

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
  const [showBalance, setShowBalance] = useState(true)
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
      <main className="auth-shell">
        <section className="auth-card recovery-card">
          <div className="brand-lockup"><span className="brand-mark">D<span>·</span></span><span>dotone <i>wallet</i></span></div>
          <div className="security-icon"><ShieldCheck size={25} /></div>
          <p className="eyebrow">BACKUP REQUIRED · SHOWN ONCE</p>
          <h1>Your recovery phrase</h1>
          <p className="muted">Write these words down in order and store them offline. Anyone who has them can control your funds. DotOne cannot recover them for you.</p>
          <div className="phrase-box">
            <button className="reveal-toggle" onClick={() => setShowPhrase(value => !value)}>{showPhrase ? <EyeOff size={16}/> : <Eye size={16}/>} {showPhrase ? 'Hide phrase' : 'Show phrase'}</button>
            {showPhrase && <div className="phrase-grid">{recoveryPhrase.split(' ').map((word, index) => <div className="phrase-word" key={index}><small>{index + 1}</small><strong>{word}</strong></div>)}</div>}
          </div>
          <div className="warning-box">Never take a screenshot, send this phrase in a message, or enter it on a website. DotOne will never ask you to share it.</div>
          <label className="check-line"><input type="checkbox" checked={phraseConfirmed} onChange={event => setPhraseConfirmed(event.target.checked)} /> I have written down and safely stored my recovery phrase.</label>
          <button className="primary-btn full" disabled={!phraseConfirmed} onClick={completeBackup}>I have backed it up <ArrowDownLeft size={17}/></button>
        </section>
      </main>
    )
  }

  if (!wallet) {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <div className="brand-lockup"><span className="brand-mark">D<span>·</span></span><span>dotone <i>wallet</i></span></div>
          <div className="security-icon"><LockKeyhole size={24}/></div>
          {screen === 'unlock' && storedExists ? <>
            <p className="eyebrow">SECURE ACCESS</p><h1>Unlock your wallet</h1><p className="muted">Your encrypted wallet is saved on this device.</p>
            <form onSubmit={event => { event.preventDefault(); void unlockWallet() }}>
              <label className="field-label">Wallet password</label>
              <input className="field" type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} placeholder="Enter your password" autoFocus/>
              <button className="primary-btn full" disabled={busy || !password}>{busy ? 'Unlocking…' : 'Unlock wallet'} <LockKeyhole size={17}/></button>
            </form>
            <button className="text-button" onClick={() => { setScreen('restore'); setPassword(''); setConfirmPassword('') }}>Restore using recovery phrase</button>
          </> : screen === 'create' ? <>
            <p className="eyebrow">NEW SELF-CUSTODY WALLET</p><h1>Create your wallet</h1><p className="muted">Your keys are generated on this device and encrypted before being saved.</p>
            <form onSubmit={event => { event.preventDefault(); void createWallet() }}>
              <label className="field-label">Create password <span>12+ characters</span></label>
              <input className="field" type="password" autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} placeholder="At least 12 characters"/>
              <label className="field-label">Confirm password</label>
              <input className="field" type="password" autoComplete="new-password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} placeholder="Enter password again"/>
              <button className="primary-btn full" disabled={busy}>{busy ? 'Creating securely…' : 'Create wallet'} <Plus size={17}/></button>
            </form>
            <button className="text-button" onClick={() => { setScreen('restore'); setPassword(''); setConfirmPassword('') }}>I already have a recovery phrase</button>
          </> : screen === 'restore' ? <>
            <p className="eyebrow">IMPORT EXISTING WALLET</p><h1>Restore wallet</h1><p className="muted">Enter your recovery phrase only on this trusted device. It is used locally to restore your wallet.</p>
            <form onSubmit={event => { event.preventDefault(); void restoreWallet() }}>
              <label className="field-label">Recovery phrase</label>
              <textarea ref={phraseRef} className="field phrase-input" value={phraseInput} onChange={event => setPhraseInput(event.target.value)} placeholder="Enter your recovery words separated by spaces" autoComplete="off" spellCheck={false}/>
              <label className="field-label">Create a new password <span>12+ characters</span></label>
              <input className="field" type="password" autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} placeholder="At least 12 characters"/>
              <label className="field-label">Confirm password</label>
              <input className="field" type="password" autoComplete="new-password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} placeholder="Enter password again"/>
              <button className="primary-btn full" disabled={busy}>{busy ? 'Restoring securely…' : 'Restore and encrypt wallet'} <KeyRound size={17}/></button>
            </form>
            <button className="text-button" onClick={() => { setScreen(storedExists ? 'unlock' : 'home'); setPhraseInput(''); setPassword(''); setConfirmPassword('') }}>Back</button>
          </> : <>
            <section className="welcome-screen" dir="rtl">
              <div className="welcome-emblem"><div className="welcome-emblem-glow"/><Gem size={106} strokeWidth={1.15}/><span className="welcome-emblem-mark">.1.1</span></div>
              <p className="welcome-kicker">DOTONE · WEB3 WALLET</p>
              <h1 className="welcome-title">DotOne Wallet</h1>
              <p className="welcome-description">دارایی‌های دیجیتال خود را با کنترل کامل و امنیت بیشتر مدیریت کنید.</p>
              <div className="welcome-divider"><span>کیف پول غیرامانی شما</span></div>
              <button className="welcome-create" onClick={() => setScreen('create')}>ساخت کیف پول جدید</button>
              <button className="welcome-restore" onClick={() => setScreen('restore')}>افزودن کیف پول موجود</button>
              <p className="welcome-legal">با ادامه، <span>شرایط استفاده</span> و <span>سیاست حفظ حریم خصوصی</span> را می‌پذیرید.</p>
            </section>
          </>}
          {notice && <div className="notice" role="status">{notice}</div>}
          <div className="auth-foot"><ShieldCheck size={15}/> Non-custodial · Keys encrypted locally</div>
        </section>
      </main>
    )
  }

  return (
    <main className="wallet-shell dashboard-shell">
      <header className="wallet-header dashboard-header">
        <div className="brand-lockup"><span className="brand-mark">D<span>·</span></span><span>dotone <i>wallet</i></span></div>
        <div className="header-actions"><span className={'network-chip ' + networkStatus}><i/>{networkStatus === 'connected' ? 'Mainnet' : networkStatus === 'error' ? 'Offline' : 'Connecting'}</span><button className="icon-button" onClick={lockWallet} aria-label="Lock wallet"><LockKeyhole size={18}/></button></div>
      </header>
      <section className="wallet-content dashboard-content">
        {activeTab === 'wallet' && <>
          <div className="dashboard-greeting"><div><p className="eyebrow">YOUR WEB3 WALLET</p><h1>دارایی‌های من</h1><p className="muted">همه دارایی‌هایت، یک‌جا و تحت کنترل خودت.</p></div><button className="icon-button refresh-button" onClick={checkBalance} aria-label="Refresh balance"><RefreshCw size={18}/></button></div>
          <section className="portfolio-card" dir="rtl">
            <div className="portfolio-top"><span>موجودی شبکه DotOne</span><button className="privacy-toggle" onClick={() => setShowBalance(value => !value)} aria-label="Toggle balance visibility">{showBalance ? <Eye size={17}/> : <EyeOff size={17}/>}</button></div>
            <div className="portfolio-amount">{showBalance ? (balance === null ? '—' : Number(balance).toLocaleString(undefined, { maximumFractionDigits: 8 })) : '••••••••'} <small>DOTO</small></div>
            <div className="portfolio-status"><span className={networkStatus === 'connected' ? 'status-dot online' : 'status-dot'}/>{balanceStatus}</div>
            <div className="portfolio-actions"><button onClick={copyAddress}><ArrowDownLeft size={19}/> دریافت</button><button disabled title="ارسال تا تکمیل و بررسی امضای تراکنش فعال نیست"><ArrowUpRight size={19}/> ارسال</button></div>
            <div className="portfolio-watermark">.1.1</div>
          </section>
          <section className="quick-info">
            <div className="quick-info-item"><span className="quick-info-icon"><ShieldCheck size={17}/></span><div><strong>کیف پول غیرامانی</strong><small>کلیدها روی دستگاه شما</small></div></div>
            <div className="quick-info-item"><span className="quick-info-icon"><Activity size={17}/></span><div><strong>{latestBlock === null ? 'در انتظار اتصال' : 'شبکه متصل است'}</strong><small>{latestBlock === null ? 'وضعیت شبکه در حال بررسی' : 'بلاک ' + latestBlock}</small></div></div>
          </section>
          <section className="dashboard-section">
            <div className="dashboard-section-heading"><div><h2>دارایی‌ها</h2><p>دارایی‌های شناسایی‌شده در شبکه</p></div><span className="count-pill">01</span></div>
            <button className="dashboard-asset" onClick={checkBalance}><span className="asset-logo">D</span><span className="dashboard-asset-name"><strong>DotOne</strong><small>توکن بومی · DOTO</small></span><span className="dashboard-asset-value"><strong>{showBalance ? (balance === null ? '—' : Number(balance).toLocaleString(undefined, { maximumFractionDigits: 6 })) : '••••'}</strong><small>DOTO</small></span><ChevronRight size={17}/></button>
            <p className="asset-footnote"><ShieldCheck size={14}/> فقط موجودی واقعی دریافت‌شده از RPC نمایش داده می‌شود.</p>
          </section>
          <section className="dashboard-section recent-section">
            <div className="dashboard-section-heading"><div><h2>تراکنش‌های اخیر</h2><p>فعالیت‌های کیف پول شما</p></div><button className="see-all" onClick={() => setActiveTab('activity')}>مشاهده همه</button></div>
            <div className="dashboard-empty"><span><Clock3 size={21}/></span><div><strong>هنوز تراکنشی ندارید</strong><small>پس از اتصال تاریخچه تراکنش‌ها، فعالیت‌ها اینجا نمایش داده می‌شوند.</small></div></div>
          </section>
        </>}
        {activeTab === 'activity' && <section className="dashboard-tab-page" dir="rtl"><p className="eyebrow">TRANSACTION HISTORY</p><h1>تاریخچه تراکنش‌ها</h1><p className="muted">فعالیت‌های ثبت‌شده روی شبکه DotOne.</p><div className="dashboard-empty large-empty"><span><Clock3 size={24}/></span><div><strong>تراکنشی برای نمایش وجود ندارد</strong><small>نمایش تاریخچه پس از اتصال سرویس ایندکس تراکنش‌ها فعال می‌شود. هیچ تراکنش نمونه‌ای نمایش داده نمی‌شود.</small></div></div></section>}
        {activeTab === 'settings' && <section className="dashboard-tab-page" dir="rtl">
          <p className="eyebrow">WALLET PREFERENCES</p><h1>تنظیمات</h1><p className="muted">مدیریت امنیت و دسترسی کیف پول.</p>
          <section className="settings-card"><div className="settings-heading"><ShieldCheck size={19}/><div><strong>امنیت کیف پول</strong><small>اطلاعات کلید به‌صورت رمزنگاری‌شده ذخیره شده است.</small></div><span>فعال</span></div>
            <div className="settings-line"><span>رمزنگاری حافظه محلی</span><strong>فعال</strong></div><div className="settings-line"><span>قفل خودکار</span><strong>۵ دقیقه</strong></div><div className="settings-line"><span>شبکه</span><strong>DotOne · {CHAIN_ID}</strong></div>
            <div className="settings-address"><strong>آدرس عمومی کیف پول</strong><p>{showAddress ? wallet.address : wallet.address.slice(0, 10) + '••••••••••••' + wallet.address.slice(-6)}</p><button onClick={() => setShowAddress(value => !value)}>{showAddress ? <EyeOff size={15}/> : <Eye size={15}/>} {showAddress ? 'مخفی کردن' : 'نمایش آدرس'}</button><button onClick={copyAddress}><Copy size={15}/> کپی آدرس</button></div>
          </section>
          <button className="dashboard-lock" onClick={lockWallet}><LockKeyhole size={17}/> قفل کردن کیف پول</button><button className="dashboard-remove" onClick={resetLocalWallet}><LogOut size={16}/> حذف کیف پول از این دستگاه</button>
          <p className="dashboard-disclaimer">ارسال دارایی و توکن‌های دیگر هنوز فعال نیستند. تا پیش از بررسی امنیتی مستقل، دارایی قابل‌توجهی به این کیف پول منتقل نکنید.</p>
        </section>}
      </section>
      <nav className="dashboard-nav" aria-label="Main navigation">
        <button className={activeTab === 'wallet' ? 'selected' : ''} onClick={() => setActiveTab('wallet')}><Wallet size={20}/><span>کیف پول</span></button>
        <button className={activeTab === 'activity' ? 'selected' : ''} onClick={() => setActiveTab('activity')}><Activity size={20}/><span>تراکنش‌ها</span></button>
        <button className={activeTab === 'settings' ? 'selected' : ''} onClick={() => setActiveTab('settings')}><Settings size={20}/><span>تنظیمات</span></button>
      </nav>
      {notice && <div className="toast" role="status">{notice}</div>}
    </main>
  )
}

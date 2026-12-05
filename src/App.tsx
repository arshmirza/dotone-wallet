import { useEffect, useRef, useState } from 'react'
import { formatEther, getAddress, JsonRpcProvider, Wallet as EthersWallet } from 'ethers'
import { ArrowDownLeft, ArrowUpRight, Copy, Eye, EyeOff, KeyRound, LockKeyhole, LogOut, Plus, ShieldCheck, RefreshCw } from 'lucide-react'

const STORAGE_KEY = 'dotone.wallet.v1'
const RPC_URL = 'https://rpc.dotone.online'
const CHAIN_ID = 505
const AUTO_LOCK_MS = 5 * 60 * 1000

type StoredWallet = { version: 1; salt: string; iv: string; ciphertext: string }
type WalletData = { address: string; privateKey: string }
type ActiveWallet = { address: string; privateKey: string }

type BiometricRecord = { credentialId: string; salt: string; iv: string; ciphertext: string }
const BIOMETRIC_KEY = 'dotone.wallet.biometric.v1'
const toBase64Url = (bytes: Uint8Array) => toBase64(bytes).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/g, '')
const fromBase64Url = (value: string) => fromBase64(value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4))
const readBiometricRecord = (): BiometricRecord | null => {
  try { const value = localStorage.getItem(BIOMETRIC_KEY); return value ? JSON.parse(value) as BiometricRecord : null } catch { return null }
}
async function biometricKey(secret: Uint8Array, salt: Uint8Array) {
  const material = await crypto.subtle.importKey('raw', asArrayBuffer(secret), 'HKDF', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: asArrayBuffer(salt), info: asArrayBuffer(new TextEncoder().encode('DotOne Wallet biometric unlock v1')) }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}
async function registerBiometric(salt: Uint8Array): Promise<{ credentialId: string; secret: Uint8Array }> {
  if (!window.isSecureContext || !navigator.credentials || !window.PublicKeyCredential) throw new Error('Biometric unlock requires a supported browser over HTTPS.')
  const challenge = randomBytes(32)
  const credential = await navigator.credentials.create({
    publicKey: {
      challenge: asArrayBuffer(challenge), rp: { name: 'DotOne Wallet' },
      user: { id: asArrayBuffer(randomBytes(16)), name: 'dotone-wallet-user', displayName: 'DotOne Wallet user' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
      timeout: 60000,
      extensions: { prf: { eval: { first: asArrayBuffer(salt) } } }
    } as PublicKeyCredentialCreationOptions
  }) as PublicKeyCredential | null
  if (!credential) throw new Error('Biometric setup was cancelled.')
  const enabled = credential.getClientExtensionResults() as unknown as { prf?: { enabled?: boolean } }
  if (!enabled.prf?.enabled) throw new Error('This device/browser does not support secure biometric key derivation (WebAuthn PRF).')
  const credentialId = toBase64Url(new Uint8Array(credential.rawId))
  const secret = await biometricSecret(credentialId, salt)
  return { credentialId, secret }
}
async function biometricSecret(credentialId: string, salt: Uint8Array): Promise<Uint8Array> {
  if (!window.isSecureContext || !navigator.credentials || !window.PublicKeyCredential) throw new Error('Biometric unlock requires a supported browser over HTTPS.')
  const challenge = randomBytes(32)
  const credential = await navigator.credentials.get({
    publicKey: {
      challenge: asArrayBuffer(challenge),
      allowCredentials: [{ type: 'public-key', id: asArrayBuffer(fromBase64Url(credentialId)) }],
      userVerification: 'required',
      timeout: 60000,
      extensions: { prf: { eval: { first: asArrayBuffer(salt) } } }
    } as PublicKeyCredentialRequestOptions
  }) as PublicKeyCredential | null
  if (!credential) throw new Error('Biometric authentication was cancelled.')
  const result = credential.getClientExtensionResults() as unknown as { prf?: { results?: { first?: ArrayBuffer } } }
  const first = result.prf?.results?.first
  if (!first) throw new Error('Secure biometric key derivation is unavailable in this browser.')
  return new Uint8Array(first)
}
async function encryptWithBiometric(data: WalletData, secret: Uint8Array, salt: Uint8Array) {
  const iv = randomBytes(12)
  const key = await biometricKey(secret, salt)
  const plain = asArrayBuffer(new TextEncoder().encode(JSON.stringify(data)))
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: asArrayBuffer(iv) }, key, plain)
  return { iv: toBase64(iv), ciphertext: toBase64(new Uint8Array(encrypted)) }
}
async function decryptWithBiometric(record: BiometricRecord, secret: Uint8Array) {
  const salt = fromBase64(record.salt)
  const key = await biometricKey(secret, salt)
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: asArrayBuffer(fromBase64(record.iv)) }, key, asArrayBuffer(fromBase64(record.ciphertext)))
  const parsed = JSON.parse(new TextDecoder().decode(plain)) as WalletData
  if (!parsed.privateKey || getAddress(parsed.address) !== new EthersWallet(parsed.privateKey).address) throw new Error('Wallet data validation failed')
  return parsed
}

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
  const [biometricExists, setBiometricExists] = useState(() => Boolean(readBiometricRecord()))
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

  const enableBiometric = async () => {
    if (!wallet) return
    setBusy(true)
    try {
      const salt = randomBytes(32)
      const registered = await registerBiometric(salt)
      const encrypted = await encryptWithBiometric(wallet, registered.secret, salt)
      const record: BiometricRecord = { credentialId: registered.credentialId, salt: toBase64(salt), ...encrypted }
      localStorage.setItem(BIOMETRIC_KEY, JSON.stringify(record))
      setBiometricExists(true)
      setNotice('Biometric unlock enabled on this device.')
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Biometric setup failed.')
    } finally { setBusy(false) }
  }

  const unlockBiometric = async () => {
    const record = readBiometricRecord()
    if (!record) { setBiometricExists(false); setNotice('Biometric unlock is not configured.'); return }
    setBusy(true)
    try {
      const secret = await biometricSecret(record.credentialId, fromBase64(record.salt))
      const data = await decryptWithBiometric(record, secret)
      setWallet(data)
      setLastActivity(Date.now())
      setScreen('home')
      setNotice('Wallet unlocked with device authentication.')
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Biometric authentication failed.')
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
    localStorage.removeItem(BIOMETRIC_KEY)
    setBiometricExists(false)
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
            {biometricExists && <button className="secondary-btn full" disabled={busy} onClick={() => void unlockBiometric()}><ShieldCheck size={17}/> Unlock with fingerprint / device security</button>}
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
            <p className="eyebrow">YOUR SELF-CUSTODY WALLET</p><h1>Welcome to DotOne</h1><p className="muted">Create a new wallet or restore an existing one. Your encrypted wallet stays in this browser.</p>
            <button className="primary-btn full" onClick={() => setScreen('create')}><Plus size={17}/> Create new wallet</button>
            <button className="secondary-btn full" onClick={() => setScreen('restore')}><RefreshCw size={17}/> Restore existing wallet</button>
            {storedExists && <button className="text-button" onClick={() => setScreen('unlock')}>Unlock saved wallet</button>}
          </>}
          {notice && <div className="notice" role="status">{notice}</div>}
          <div className="auth-foot"><ShieldCheck size={15}/> Non-custodial · Keys encrypted locally</div>
        </section>
      </main>
    )
  }

  return (
    <main className="wallet-shell">
      <header className="wallet-header">
        <div className="brand-lockup"><span className="brand-mark">D<span>·</span></span><span>dotone <i>wallet</i></span></div>
        <div className="header-actions"><span className={'network-chip ' + networkStatus}><i/>DotOne {networkStatus === 'connected' ? 'Connected' : networkStatus === 'error' ? 'Offline' : 'Checking'}</span><button className="icon-button" onClick={lockWallet} aria-label="Lock wallet"><LockKeyhole size={18}/></button></div>
      </header>
      <section className="wallet-content">
        <div className="welcome-row"><div><p className="eyebrow">YOUR SELF-CUSTODY WALLET</p><h1>My wallet</h1><p className="muted">Your assets, under your control.</p></div><button className="icon-button" onClick={checkBalance} aria-label="Refresh balance"><RefreshCw size={18}/></button></div>
        <section className="main-balance">
          <div className="balance-label"><span>DOTONE MAINNET BALANCE</span><LockKeyhole size={16}/></div>
          <div className="balance-number">{balance === null ? '—' : Number(balance).toLocaleString(undefined, { maximumFractionDigits: 8 })}<span> DOTO</span></div>
          <p className="balance-caption">{balanceStatus}</p>
          <div className="action-row">
            <button className="action-button" onClick={copyAddress}><ArrowDownLeft size={18}/> Receive</button>
            <button className="action-button disabled-action" disabled title="Sending is not enabled until transaction signing and review are completed"><ArrowUpRight size={18}/> Send <small>Coming soon</small></button>
          </div>
        </section>
        <section className="panel">
          <div className="panel-heading"><div><h2>Wallet address</h2><p>Your public DotOne address</p></div><button className="icon-button" onClick={() => setShowAddress(value => !value)} aria-label="Toggle address visibility">{showAddress ? <EyeOff size={17}/> : <Eye size={17}/>}</button></div>
          <div className="address-value">{showAddress ? wallet.address : wallet.address.slice(0, 8) + '••••••••••••••••' + wallet.address.slice(-6)}</div>
          <button className="copy-address" onClick={copyAddress}><Copy size={15}/> Copy public address</button>
        </section>
        <section className="panel security-panel">
          <div className="panel-heading"><div><h2><ShieldCheck size={18}/> Security</h2><p>Your wallet is encrypted on this device.</p></div><span className="secure-tag">Protected</span></div>
          <div className="security-row"><span>Encrypted local storage</span><strong>Enabled</strong></div>
          <div className="security-row"><span>Automatic lock</span><strong>5 minutes</strong></div>
          <div className="security-row"><span>Network</span><strong>Chain ID {CHAIN_ID} · Block {latestBlock ?? '—'}</strong></div>
          {!biometricExists && <button className="secondary-btn full" disabled={busy} onClick={() => void enableBiometric()}><ShieldCheck size={17}/> Enable fingerprint / device authentication</button>}
          {biometricExists && <div className="security-row"><span>Biometric unlock</span><strong>Enabled on this device</strong></div>}
          <button className="danger-button" onClick={lockWallet}><LockKeyhole size={16}/> Lock wallet now</button>
        </section>
        <button className="text-button remove-button" onClick={resetLocalWallet}><LogOut size={15}/> Remove encrypted wallet from this device</button>
        <p className="disclaimer">Only the native DOTO balance is connected at this stage. Other tokens and sending are not yet enabled. Never deposit funds until the wallet has been independently security-reviewed.</p>
      </section>
      {notice && <div className="toast" role="status">{notice}</div>}
    </main>
  )
}

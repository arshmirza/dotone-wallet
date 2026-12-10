import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Contract, Interface, formatEther, formatUnits, getAddress, isAddress, JsonRpcProvider, WebSocketProvider, parseEther, parseUnits, Wallet as EthersWallet } from 'ethers'
import { QRCodeSVG } from 'qrcode.react'
import { ArrowDownLeft, ArrowUpRight, ArrowLeft, ArrowRight, Copy, Eye, EyeOff, KeyRound, LockKeyhole, Fingerprint, Delete, LogOut, Plus, ShieldCheck, RefreshCw, Gem, Wallet, Activity, Settings, Clock3, Globe, ExternalLink, Search, Bookmark, Trash2 } from 'lucide-react'

const STORAGE_KEY = 'dotone.wallet.v1'
const PIN_STORAGE_KEY = 'dotone.wallet.pin.v1'
const RPC_URL = 'https://rpc.dotone.online'
const EXPLORER_API = 'https://dotscan.one/api'
const WS_URL = 'wss://ws.dotone.online'
const CHAIN_ID = 505
const REOWN_PROJECT_ID = '696be291031bfe94267650d8610a9232'
const WC_CHAIN = `eip155:${CHAIN_ID}`
const V3_FACTORY_ADDRESS = '0x97dbc1528eba37d8c35ae54bd21f2c9fe08d6e5e'
const V3_WRAPPED_DOTO = '0x044b2ED77214aeA517e811f5c80980511F8ff326'
const WUSDT_ADDRESS = '0x9c4229D652f0D0D7CaDc11554aBFFA8C840798d8'
const V3_FACTORY_ABI = ['function getPool(address,address,uint24) view returns (address)']
const V3_ROUTER_ADDRESS = '0x4f61f2bc2c265fd7d62066c5361499f8a036abc7'
const V3_QUOTER_ADDRESS = '0xa76ad6f128ee05149f7d3f06439e13f79aaaaa55'
const V3_ROUTER_ABI = ['function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 deadline,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountOut)','function multicall(bytes[] data) payable returns (bytes[] results)','function unwrapWETH9(uint256 amountMinimum,address recipient) payable']
const V3_QUOTER_ABI = ['function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut,uint160 sqrtPriceX96After,uint32 initializedTicksCrossed,uint256 gasEstimate)']
const V3_POOL_ABI = ['function token0() view returns (address)','function token1() view returns (address)','function slot0() view returns (uint160,int24,uint16,uint16,uint16,uint8,bool)','function liquidity() view returns (uint128)']
const PRICE_CACHE_MS = 10000
const priceCache = new Map<string,{ at:number; price:number|null }>()
const DEX_CONTRACTS = [
  { id: 'v2Factory', name: 'Swap V2 Factory', address: '0xd728243a996c615a44eedcd40ae311083b9b9279' },
  { id: 'v2Router', name: 'Swap V2 Router', address: '0x63b76b550ff13b8b681e65c1c5ec7d4cf30143f7' },
  { id: 'wrappedDoto', name: 'Wrapped DOTO (V2)', address: '0x1b6FFd37758092cD7867223e6Fd4f4C1aB50cD53' },
  { id: 'v3Factory', name: 'Swap V3 Factory', address: '0x97dbc1528eba37d8c35ae54bd21f2c9fe08d6e5e' },
  { id: 'v3Router', name: 'Swap V3 Router', address: '0x4f61f2bc2c265fd7d62066c5361499f8a036abc7' },
  { id: 'v3Quoter', name: 'Swap V3 Quoter', address: '0xa76ad6f128ee05149f7d3f06439e13f79aaaaa55' },
  { id: 'v3PositionManager', name: 'V3 Position Manager', address: '0x3668cf0db95bc8ffa866bda1cac49b30a1d63071' },
] as const
const AUTO_LOCK_MS = 5 * 60 * 1000
const TOKEN_STORAGE_KEY = 'dotone.wallet.tokens.v1'
const ACTIVITY_STORAGE_KEY = 'dotone.wallet.activity.v1'
const TOKEN_ABI = ['function balanceOf(address) view returns (uint256)','function decimals() view returns (uint8)','function symbol() view returns (string)','function name() view returns (string)']
type TokenAsset = { address: string; name: string; symbol: string; decimals: number; balance: string; priceWusdt?: number | null }
type WalletActivity = { hash: string; from: string; to: string; value: string; timestamp: number; out: boolean; status: 'pending' | 'confirmed' | 'failed'; blockNumber?: string }

type StoredWallet = { version: 1; salt: string; iv: string; ciphertext: string }
type StoredPinWallet = { version: 1; salt: string; iv: string; ciphertext: string }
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

async function derivePinKey(pin: string, salt: Uint8Array) {
  const material = await crypto.subtle.importKey('raw', asArrayBuffer(new TextEncoder().encode(pin)), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: asArrayBuffer(salt), iterations: 1000000, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}
async function encryptPinWallet(data: WalletData, pin: string): Promise<StoredPinWallet> {
  const salt = randomBytes(16); const iv = randomBytes(12); const key = await derivePinKey(pin, salt)
  const plaintext = new TextEncoder().encode(JSON.stringify(data))
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: asArrayBuffer(iv) }, key, asArrayBuffer(plaintext))
  return { version: 1, salt: toBase64(salt), iv: toBase64(iv), ciphertext: toBase64(new Uint8Array(encrypted)) }
}
async function decryptPinWallet(record: StoredPinWallet, pin: string): Promise<WalletData> {
  if (record.version !== 1) throw new Error('Unsupported PIN wallet format')
  const key = await derivePinKey(pin, fromBase64(record.salt))
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: asArrayBuffer(fromBase64(record.iv)) }, key, asArrayBuffer(fromBase64(record.ciphertext)))
  const parsed = JSON.parse(new TextDecoder().decode(plaintext)) as WalletData
  if (!parsed.privateKey || getAddress(parsed.address) !== new EthersWallet(parsed.privateKey).address) throw new Error('Wallet data validation failed')
  return parsed
}
async function getPriceInWusdt(tokenAddress: string) {
  const cacheKey = tokenAddress.toLowerCase()
  const cached = priceCache.get(cacheKey)
  if (cached && Date.now() - cached.at < PRICE_CACHE_MS) return cached.price
  const provider = new JsonRpcProvider(RPC_URL, CHAIN_ID, { staticNetwork: true })
  try {
    const network = await provider.getNetwork()
    if (Number(network.chainId) !== CHAIN_ID) throw new Error('Wrong network')
    const quote = new Contract(WUSDT_ADDRESS, TOKEN_ABI, provider)
    const [quoteCode, quoteSymbol, quoteDecimals] = await Promise.all([provider.getCode(WUSDT_ADDRESS), quote.symbol(), quote.decimals()])
    if (quoteCode === '0x' || String(quoteSymbol).toUpperCase() !== 'WUSDT') throw new Error('WUSDT contract verification failed')
    const baseAddress = tokenAddress.toLowerCase() === 'native' ? V3_WRAPPED_DOTO : tokenAddress
    const base = new Contract(baseAddress, TOKEN_ABI, provider)
    const [baseCode, baseDecimals] = await Promise.all([provider.getCode(baseAddress), base.decimals()])
    if (baseCode === '0x') throw new Error('Token contract not found')
    const factory = new Contract(V3_FACTORY_ADDRESS, V3_FACTORY_ABI, provider)
    let best: { price: number; liquidity: bigint } | null = null
    for (const fee of [500, 3000, 10000]) {
      try {
        const poolAddress = await factory.getPool(baseAddress, WUSDT_ADDRESS, fee)
        if (!poolAddress || poolAddress === '0x0000000000000000000000000000000000000000') continue
        const pool = new Contract(poolAddress, V3_POOL_ABI, provider)
        const [token0, token1, slot, liquidity] = await Promise.all([pool.token0(), pool.token1(), pool.slot0(), pool.liquidity()])
        if (BigInt(liquidity) <= 0n) continue
        const sqrtRatio = Number(slot[0]) / (2 ** 96)
        const rawRatio = sqrtRatio * sqrtRatio
        let price = 0
        if (String(token0).toLowerCase() === baseAddress.toLowerCase() && String(token1).toLowerCase() === WUSDT_ADDRESS.toLowerCase()) {
          price = rawRatio * (10 ** Number(baseDecimals)) / (10 ** Number(quoteDecimals))
        } else if (String(token1).toLowerCase() === baseAddress.toLowerCase() && String(token0).toLowerCase() === WUSDT_ADDRESS.toLowerCase()) {
          price = (1 / rawRatio) * (10 ** Number(baseDecimals)) / (10 ** Number(quoteDecimals))
        }
        if (Number.isFinite(price) && price > 0 && (!best || BigInt(liquidity) > best.liquidity)) best = { price, liquidity: BigInt(liquidity) }
      } catch { /* No pool at this fee tier */ }
    }
    const price = best?.price ?? null
    priceCache.set(cacheKey, { at: Date.now(), price })
    return price
  } finally { await provider.destroy() }
}

function readStoredPinWallet(): StoredPinWallet | null { try { const raw = localStorage.getItem(PIN_STORAGE_KEY); return raw ? JSON.parse(raw) as StoredPinWallet : null } catch { return null } }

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
  const [lockDigits, setLockDigits] = useState('')
  const [pinConfigured, setPinConfigured] = useState(() => Boolean(readStoredPinWallet()))
  const [currentPin, setCurrentPin] = useState('')
  const [newPin, setNewPin] = useState('')
  const [confirmNewPin, setConfirmNewPin] = useState('')
  const [showUnlockPassword, setShowUnlockPassword] = useState(false)
  const [confirmPassword, setConfirmPassword] = useState('')
  const [currentWalletPassword, setCurrentWalletPassword] = useState('')
  const [newWalletPassword, setNewWalletPassword] = useState('')
  const [confirmNewWalletPassword, setConfirmNewWalletPassword] = useState('')
  const [phraseInput, setPhraseInput] = useState('')
  const [recoveryPhrase, setRecoveryPhrase] = useState('')
  const [showPhrase, setShowPhrase] = useState(false)
  const [phraseConfirmed, setPhraseConfirmed] = useState(false)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [balance, setBalance] = useState<string | null>(null)
  const [nativePrice, setNativePrice] = useState<number | null>(null)
  const [balanceStatus, setBalanceStatus] = useState('Balance has not been checked.')
  const [networkStatus, setNetworkStatus] = useState<'checking' | 'connected' | 'error'>('checking')
  const [latestBlockNumber, setLatestBlockNumber] = useState<number | null>(null)
  const [blockCheckStatus, setBlockCheckStatus] = useState<'checking' | 'ok' | 'error'>('checking')
  const [dexChecks, setDexChecks] = useState<Record<string, 'checking' | 'verified' | 'missing' | 'error'>>(() => Object.fromEntries(DEX_CONTRACTS.map(contract => [contract.id, 'checking'])))
  const [showAddress, setShowAddress] = useState(false)
  const [showBalance, setShowBalance] = useState(true)
  const [gyroEnabled, setGyroEnabled] = useState(false)
  const [settingsPage, setSettingsPage] = useState('main')
  const [walletTheme, setWalletTheme] = useState(() => localStorage.getItem('dotone-theme') || 'dark')
  const [hideSmallBalances, setHideSmallBalances] = useState(() => localStorage.getItem('dotone-hide-small') === 'true')
  const [notificationsEnabled, setNotificationsEnabled] = useState(() => localStorage.getItem('dotone-notifications') !== 'false')
  const [soundEnabled, setSoundEnabled] = useState(() => localStorage.getItem('dotone-sounds') !== 'false')
  const [walletLanguage, setWalletLanguage] = useState(() => localStorage.getItem('dotone-language') || 'fa')
  const [gyroTilt, setGyroTilt] = useState({ x: 0, y: 0 })
  const [activeTab, setActiveTab] = useState<'wallet' | 'market' | 'agent' | 'receive' | 'activity' | 'settings' | 'send' | 'tokens' | 'explorer' | 'swap' | 'dapps'>('wallet')
  const [sendTo, setSendTo] = useState('')
  const [sendAmount, setSendAmount] = useState('')
  const [swapFrom, setSwapFrom] = useState('native')
  const [swapTo, setSwapTo] = useState(WUSDT_ADDRESS)
  const [swapAmount, setSwapAmount] = useState('')
  const [swapSlippage, setSwapSlippage] = useState('0.5')
  const [swapQuote, setSwapQuote] = useState<{ amountOut: string; decimalsOut: number; symbolOut: string; fee: number; gasEstimate: string; amountIn: string; decimalsIn: number; symbolIn: string } | null>(null)
  const [swapError, setSwapError] = useState('')
  const [swapHash, setSwapHash] = useState('')
  const [dappUrl, setDappUrl] = useState('https://swap.dotone.online/trade')
  const [dappRecent, setDappRecent] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('dotone-dapp-recent') || '[]') as string[] } catch { return [] } })
  const [dappFavorites, setDappFavorites] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('dotone-dapp-favorites') || '[]') as string[] } catch { return ['https://swap.dotone.online/trade','https://dotscan.one/'] } })
  const [dappError, setDappError] = useState('')
  const walletKitRef = useRef<any>(null)
  const wcAutoPairStartedRef = useRef(false)
  const [wcReady, setWcReady] = useState(false)
  const [wcStatus, setWcStatus] = useState('در حال راه‌اندازی WalletConnect…')
  const [wcUri, setWcUri] = useState('')
  const [wcPairingBusy, setWcPairingBusy] = useState(false)
  const [wcProposal, setWcProposal] = useState<any>(null)
  const [wcRequest, setWcRequest] = useState<any>(null)
  const [wcSessions, setWcSessions] = useState<any[]>([])
  const [receiveAsset, setReceiveAsset] = useState<{ name: string; symbol: string; address?: string } | null>(null)

  const [tokenAddress, setTokenAddress] = useState('')
  const [tokenAssets, setTokenAssets] = useState<TokenAsset[]>([])
  const [activity, setActivity] = useState<WalletActivity[]>(() => { try { return JSON.parse(localStorage.getItem(ACTIVITY_STORAGE_KEY) || '[]') as WalletActivity[] } catch { return [] } })
  const [activityLoading, setActivityLoading] = useState(false)
  const [activityError, setActivityError] = useState('')
  const [actionBusy, setActionBusy] = useState(false)
  const [explorerQuery, setExplorerQuery] = useState('')
  const [explorerRows, setExplorerRows] = useState<Array<[string,string]> | null>(null)
  const [explorerError, setExplorerError] = useState('')
  const [lastActivity, setLastActivity] = useState(Date.now())
  const phraseRef = useRef<HTMLTextAreaElement>(null)
  const activeWalletRef = useRef<ActiveWallet | null>(null)
  activeWalletRef.current = wallet

  useEffect(() => {
    let alive = true
    const initializeWalletConnect = async () => {
      try {
        const [{ Core }, { WalletKit }] = await Promise.all([
          import('@walletconnect/core'),
          import('@reown/walletkit')
        ])
        const core = new Core({ projectId: REOWN_PROJECT_ID, customStoragePrefix: 'dotone-wallet-web' })
        const kit = await WalletKit.init({
          core,
          metadata: {
            name: 'My DoTo Wallet',
            description: 'Secure Web3 wallet for DotOne Smart Chain',
            url: 'https://arshmirza.github.io/dotone-wallet/',
            icons: ['https://arshmirza.github.io/dotone-wallet/dotone-logo.png']
          }
        })
        if (!alive) return
        walletKitRef.current = kit
        kit.on('session_proposal', (proposal: any) => setWcProposal(proposal))
        kit.on('session_request', async (requestEvent: any) => {
          const method = requestEvent?.params?.request?.method
          const readMethods = new Set([
            'eth_chainId','net_version','eth_accounts','eth_requestAccounts','eth_blockNumber',
            'eth_getBalance','eth_call','eth_estimateGas','eth_gasPrice','eth_getTransactionCount',
            'eth_getCode','eth_getBlockByNumber','eth_getBlockByHash','eth_getTransactionByHash',
            'eth_getTransactionReceipt','eth_getLogs','eth_feeHistory','eth_maxPriorityFeePerGas'
          ])
          if (readMethods.has(method)) {
            const { id, topic, params } = requestEvent
            let rpc: JsonRpcProvider | undefined
            try {
              let result: unknown
              if (method === 'eth_chainId') result = '0x1f9'
              else if (method === 'net_version') result = String(CHAIN_ID)
              else if (method === 'eth_accounts' || method === 'eth_requestAccounts') result = activeWalletRef.current ? [activeWalletRef.current.address] : []
              else {
                rpc = new JsonRpcProvider(RPC_URL, CHAIN_ID, { staticNetwork: true })
                result = await rpc.send(method, params.request.params ?? [])
              }
              await kit.respondSessionRequest({ topic, response: { id, jsonrpc: '2.0', result } })
            } catch (error) {
              await kit.respondSessionRequest({ topic, response: { id, jsonrpc: '2.0', error: { code: -32000, message: error instanceof Error ? error.message : 'RPC request failed' } } })
            } finally {
              if (rpc) await rpc.destroy()
            }
            return
          }
          if (alive) setWcRequest(requestEvent)
        })
        kit.on('session_delete', () => {
          if (alive) setWcSessions(Object.values(kit.getActiveSessions() || {}))
        })
        kit.on('proposal_expire', () => {
          if (alive) setWcProposal(null)
        })
        setWcSessions(Object.values(kit.getActiveSessions() || {}))
        setWcReady(true)
        setWcStatus('WalletConnect آماده است.')
      } catch (error) {
        if (alive) setWcStatus(error instanceof Error ? error.message : 'راه‌اندازی WalletConnect ناموفق بود.')
      }
    }
    void initializeWalletConnect()
    return () => { alive = false }
  }, [])

  // Accept WalletConnect deep links such as https://wallet.example/wc?uri=wc:...
  // The DApp must provide this redirect URL; this does not add the wallet to a DApp's picker.
  useEffect(() => {
    if (!wcReady || wcAutoPairStartedRef.current) return
    const searchParams = new URLSearchParams(window.location.search)
    const hashParams = new URLSearchParams(window.location.hash.startsWith('#') ? window.location.hash.slice(1) : window.location.hash)
    const incomingUri = searchParams.get('uri') || searchParams.get('wc_uri') || hashParams.get('uri')
    if (!incomingUri) return

    wcAutoPairStartedRef.current = true
    if (!incomingUri.startsWith('wc:')) {
      setWcStatus('لینک برگشتی WalletConnect معتبر نیست؛ URI باید با wc: شروع شود.')
      return
    }

    // Remove the one-time pairing URI from browser history after capturing it.
    searchParams.delete('uri')
    searchParams.delete('wc_uri')
    hashParams.delete('uri')
    const cleanSearch = searchParams.toString()
    const cleanHash = hashParams.toString()
    window.history.replaceState({}, '', `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ''}${cleanHash ? `#${cleanHash}` : ''}`)

    setActiveTab('dapps')
    setWcPairingBusy(true)
    setWcStatus('لینک اتصال دریافت شد؛ در حال ایجاد Pairing امن…')
    void (async () => {
      try {
        const kit = walletKitRef.current
        if (!kit) throw new Error('WalletConnect هنوز آماده نیست.')
        await kit.pair({ uri: incomingUri })
        setWcStatus('درخواست اتصال دریافت شد. برای اتصال، جزئیات DApp را بررسی و تأیید کن.')
      } catch (error) {
        setWcStatus(error instanceof Error ? error.message : 'دریافت درخواست WalletConnect ناموفق بود.')
      } finally {
        setWcPairingBusy(false)
      }
    })()
  }, [wcReady])

  const nativeHoldingValue = balance !== null && nativePrice !== null
    ? Number(balance) * nativePrice
    : null
  const tokenHoldingValues = tokenAssets.map(token => ({
    balance: Number(token.balance),
    value: token.priceWusdt == null ? null : Number(token.balance) * token.priceWusdt,
  }))
  const hasUnpricedHoldings =
    (Number(balance || 0) > 0 && nativeHoldingValue === null) ||
    tokenHoldingValues.some(token => token.balance > 0 && token.value === null)
  const totalPortfolioValue = hasUnpricedHoldings
    ? null
    : (nativeHoldingValue || 0) + tokenHoldingValues.reduce((sum, token) => sum + (token.value || 0), 0)

  const enableGyroscope = async () => {
    if (!('DeviceOrientationEvent' in window)) {
      setNotice('این دستگاه از سنسور جهت‌یابی پشتیبانی نمی‌کند.')
      return
    }
    try {
      const orientationApi = DeviceOrientationEvent as typeof DeviceOrientationEvent & { requestPermission?: () => Promise<'granted' | 'denied'> }
      if (typeof orientationApi.requestPermission === 'function') {
        const permission = await orientationApi.requestPermission()
        if (permission !== 'granted') {
          setNotice('مجوز سنسور حرکت داده نشد. می‌توانی بعداً دوباره امتحان کنی.')
          return
        }
      }
      setGyroEnabled(true)
      setNotice('افکت حرکتی کارت فعال شد.')
    } catch {
      setNotice('فعال‌سازی سنسور ممکن نشد؛ دسترسی حسگر و اتصال امن مرورگر را بررسی کن.')
    }
  }

  useEffect(() => {
    if (!gyroEnabled) {
      setGyroTilt({ x: 0, y: 0 })
      return
    }
    const handleOrientation = (event: DeviceOrientationEvent) => {
      const gamma = Math.max(-25, Math.min(25, event.gamma ?? 0))
      const beta = Math.max(-25, Math.min(25, (event.beta ?? 0) - 35))
      setGyroTilt({ x: gamma / 25, y: beta / 25 })
    }
    window.addEventListener('deviceorientation', handleOrientation, true)
    return () => window.removeEventListener('deviceorientation', handleOrientation, true)
  }, [gyroEnabled])

  useEffect(() => {
    let alive = true
    const provider = new JsonRpcProvider(RPC_URL, CHAIN_ID, { staticNetwork: true })
    const refreshLatestBlock = async () => {
      try {
        const blockNumber = await provider.getBlockNumber()
        if (alive) {
          setLatestBlockNumber(blockNumber)
          setBlockCheckStatus('ok')
          setNetworkStatus('connected')
        }
      } catch {
        if (alive) setBlockCheckStatus('error')
      }
    }
    void (async () => {
      try {
        const network = await provider.getNetwork()
        if (Number(network.chainId) !== CHAIN_ID) throw new Error('Wrong chain')
        if (alive) setNetworkStatus('connected')
        await refreshLatestBlock()
        const results = await Promise.all(DEX_CONTRACTS.map(async contract => {
          try {
            const bytecode = await provider.getCode(contract.address)
            return [contract.id, bytecode && bytecode !== '0x' ? 'verified' : 'missing'] as const
          } catch {
            return [contract.id, 'error'] as const
          }
        }))
        if (alive) setDexChecks(Object.fromEntries(results))
      } catch {
        if (alive) {
          setNetworkStatus('error')
          setBlockCheckStatus('error')
          setDexChecks(Object.fromEntries(DEX_CONTRACTS.map(contract => [contract.id, 'error'])))
        }
      }
    })()
    const blockTimer = window.setInterval(() => { void refreshLatestBlock() }, 15000)
    return () => {
      alive = false
      window.clearInterval(blockTimer)
      void provider.destroy()
    }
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
    setLockDigits('')
    setShowUnlockPassword(false)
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
      setLockDigits('')
      setShowUnlockPassword(false)
      setNotice('Wallet unlocked.')
    } catch {
      setNotice('Incorrect password or damaged wallet data.')
    } finally { setBusy(false) }
  }

  const unlockWithPin = async (pin: string) => {
    if (busy || pin.length !== 4) return
    const record = readStoredPinWallet()
    if (!record) { setShowUnlockPassword(true); setNotice('ابتدا با رمز اصلی وارد شوید و در تنظیمات رمز چهاررقمی بسازید.'); return }
    setBusy(true)
    try { const data = await decryptPinWallet(record, pin); setWallet(data); setLastActivity(Date.now()); setScreen('home'); setLockDigits(''); setShowUnlockPassword(false); setNotice('کیف پول باز شد.') }
    catch { setLockDigits(''); setNotice('رمز چهاررقمی اشتباه است.') }
    finally { setBusy(false) }
  }
  const updatePin = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (!wallet) return
    if (!/^\d{4}$/.test(newPin) || newPin !== confirmNewPin) { setNotice('رمز جدید باید دقیقاً چهار رقم باشد و تکرار آن یکسان باشد.'); return }
    setBusy(true)
    try {
      const stored = readStoredPinWallet()
      if (stored) { const verified = await decryptPinWallet(stored, currentPin); if (verified.address.toLowerCase() !== wallet.address.toLowerCase()) throw new Error('Wallet mismatch') }
      const updated = await encryptPinWallet({ address: wallet.address, privateKey: wallet.privateKey }, newPin)
      localStorage.setItem(PIN_STORAGE_KEY, JSON.stringify(updated)); setPinConfigured(true); setCurrentPin(''); setNewPin(''); setConfirmNewPin(''); setNotice('رمز چهاررقمی با موفقیت ذخیره شد.')
    } catch { setNotice('رمز چهاررقمی فعلی اشتباه است.') } finally { setBusy(false) }
  }
  const removePin = () => { if (!window.confirm('با حذف رمز چهاررقمی، ورود بعدی با رمز اصلی کیف پول انجام می‌شود. ادامه می‌دهید؟')) return; localStorage.removeItem(PIN_STORAGE_KEY); setPinConfigured(false); setCurrentPin(''); setNewPin(''); setConfirmNewPin(''); setNotice('رمز چهاررقمی حذف شد.') }

  const changeWalletPassword = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!wallet) return
    if (newWalletPassword.length < 12) { setNotice('رمز جدید باید حداقل ۱۲ کاراکتر باشد.'); return }
    if (newWalletPassword !== confirmNewWalletPassword) { setNotice('تکرار رمز جدید مطابقت ندارد.'); return }
    if (currentWalletPassword === newWalletPassword) { setNotice('رمز جدید باید با رمز فعلی متفاوت باشد.'); return }
    setBusy(true)
    try {
      const record = readStoredWallet()
      if (!record) throw new Error('Stored wallet not found')
      const verified = await decryptWallet(record, currentWalletPassword)
      if (verified.address.toLowerCase() !== wallet.address.toLowerCase()) throw new Error('Wallet mismatch')
      const updatedRecord = await encryptWallet(verified, newWalletPassword)
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updatedRecord))
      setCurrentWalletPassword('')
      setNewWalletPassword('')
      setConfirmNewWalletPassword('')
      setNotice('رمز کیف پول با موفقیت تغییر کرد. از این پس با رمز جدید وارد شوید.')
    } catch {
      setNotice('رمز فعلی اشتباه است یا ذخیره کیف پول معتبر نیست؛ تغییری اعمال نشد.')
    } finally { setBusy(false) }
  }

  const checkBalance = async () => {
    if (!wallet) return
    setBalanceStatus('Reading the DotOne Mainnet balance…')
    let provider: JsonRpcProvider | undefined
    try {
      provider = new JsonRpcProvider(RPC_URL, CHAIN_ID, { staticNetwork: true })
      const network = await provider.getNetwork()
      if (Number(network.chainId) !== CHAIN_ID) throw new Error('Wrong network')
      const amount = await provider.getBalance(wallet.address)
      setBalance(formatEther(amount))
      setBalanceStatus('Live balance · DotOne Mainnet')
      void getPriceInWusdt('native').then(setNativePrice).catch(() => setNativePrice(null))
    } catch {
      setBalance(null)
      setBalanceStatus('Balance could not be loaded. Try again later.')
    } finally {
      if (provider) await provider.destroy()
    }
  }

  useEffect(() => { if (wallet) void checkBalance() }, [wallet?.address])

  const loadTokenBalances = async () => {
    if (!wallet) return
    let provider: JsonRpcProvider | undefined
    try {
      provider = new JsonRpcProvider(RPC_URL, CHAIN_ID, { staticNetwork: true })
      const network = await provider.getNetwork()
      if (Number(network.chainId) !== CHAIN_ID) throw new Error('Wrong network')
      const saved: string[] = (() => { try { return JSON.parse(localStorage.getItem(TOKEN_STORAGE_KEY) || '[]') as string[] } catch { return [] } })()
      const items = await Promise.all(saved.map(async address => {
        try {
          const token = new Contract(address, TOKEN_ABI, provider!)
          const [name, symbol, decimals, raw] = await Promise.all([token.name(), token.symbol(), token.decimals(), token.balanceOf(wallet.address)])
          const priceWusdt = await getPriceInWusdt(address).catch(() => null)
          return { address, name: String(name), symbol: String(symbol), decimals: Number(decimals), balance: formatUnits(raw, Number(decimals)), priceWusdt } as TokenAsset
        } catch { return null }
      }))
      const valid = items.filter((item): item is TokenAsset => item !== null)
      setTokenAssets(valid)
    } catch { setNotice('خواندن موجودی توکن‌ها ممکن نشد؛ اتصال شبکه را بررسی کنید.') }
    finally { if (provider) await provider.destroy() }
  }

  const addToken = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!isAddress(tokenAddress.trim())) { setNotice('آدرس قرارداد توکن معتبر نیست.'); return }
    setActionBusy(true)
    let provider: JsonRpcProvider | undefined
    try {
      provider = new JsonRpcProvider(RPC_URL, CHAIN_ID, { staticNetwork: true })
      const network = await provider.getNetwork()
      if (Number(network.chainId) !== CHAIN_ID) throw new Error('Wrong network')
      const address = getAddress(tokenAddress.trim())
      const code = await provider.getCode(address)
      if (code === '0x') throw new Error('در این آدرس قرارداد توکن پیدا نشد.')
      const token = new Contract(address, TOKEN_ABI, provider)
      await token.symbol()
      const saved: string[] = (() => { try { return JSON.parse(localStorage.getItem(TOKEN_STORAGE_KEY) || '[]') as string[] } catch { return [] } })()
      if (!saved.some(item => item.toLowerCase() === address.toLowerCase())) localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify([...saved, address]))
      setTokenAddress('')
      await loadTokenBalances()
      setNotice('توکن با موفقیت اضافه شد و اطلاعات آن از قرارداد خوانده شد.')
    } catch (error) { setNotice(error instanceof Error ? error.message : 'افزودن توکن ناموفق بود.') }
    finally { if (provider) await provider.destroy(); setActionBusy(false) }
  }

  const sendDoto = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!wallet) return
    const recipient = sendTo.trim()
    if (!isAddress(recipient)) { setNotice('آدرس مقصد معتبر نیست.'); return }
    if (!/^\d+(\.\d+)?$/.test(sendAmount.trim()) || (sendAmount.trim().split('.')[1]?.length ?? 0) > 18 || parseEther(sendAmount.trim()) <= 0n) { setNotice('مقدار DOTO باید عددی بزرگ‌تر از صفر باشد.'); return }
    if (!window.confirm(`ارسال ${sendAmount.trim()} DOTO روی شبکه DotOne (Chain ID ${CHAIN_ID}) به این آدرس؟\n\n${recipient}\n\nاین عملیات پس از ثبت در شبکه قابل برگشت نیست.`)) return
    setActionBusy(true)
    let provider: JsonRpcProvider | undefined
    try {
      provider = new JsonRpcProvider(RPC_URL, CHAIN_ID, { staticNetwork: true })
      const network = await provider.getNetwork()
      if (Number(network.chainId) !== CHAIN_ID) throw new Error('شبکه متصل‌شده با DotOne مطابقت ندارد.')
      const value = parseEther(sendAmount.trim())
      const available = await provider.getBalance(wallet.address)
      const destination = getAddress(recipient)
      const estimatedGas = await provider.estimateGas({ from: wallet.address, to: destination, value })
      const feeData = await provider.getFeeData()
      const gasPrice = feeData.maxFeePerGas ?? feeData.gasPrice
      const estimatedFee = gasPrice === null ? 0n : estimatedGas * gasPrice
      if (available < value + estimatedFee) throw new Error('موجودی برای مبلغ انتقال و کارمزد تخمینی شبکه کافی نیست.')
      const signer = new EthersWallet(wallet.privateKey, provider)
      const tx = await signer.sendTransaction({ to: destination, value })
      const record: WalletActivity = { hash: tx.hash, from: wallet.address, to: getAddress(recipient), value: value.toString(), timestamp: Date.now(), out: true, status: 'pending' }
      const updated = [record, ...activity.filter(item => item.hash !== tx.hash)].slice(0, 30)
      setActivity(updated); localStorage.setItem(ACTIVITY_STORAGE_KEY, JSON.stringify(updated))
      setSendTo(''); setSendAmount(''); setNotice(`تراکنش ارسال شد و در انتظار تأیید شبکه است: ${tx.hash}`)
      setActiveTab('activity')
      void (async () => {
        const confirmationProvider = new JsonRpcProvider(RPC_URL, CHAIN_ID, { staticNetwork: true })
        try {
          const receipt = await confirmationProvider.waitForTransaction(tx.hash, 1, 120000)
          setActivity(previous => { const next = previous.map(item => item.hash === tx.hash ? { ...item, status: receipt?.status === 1 ? 'confirmed' as const : 'failed' as const } : item); localStorage.setItem(ACTIVITY_STORAGE_KEY, JSON.stringify(next)); return next })
          void checkBalance()
        } catch { setActivity(previous => { const next = previous.map(item => item.hash === tx.hash ? { ...item, status: 'pending' as const } : item); localStorage.setItem(ACTIVITY_STORAGE_KEY, JSON.stringify(next)); return next }) }
        finally { await confirmationProvider.destroy() }
      })()
    } catch (error) { setNotice(error instanceof Error ? error.message : 'ارسال تراکنش ناموفق بود.') }
    finally { if (provider) await provider.destroy(); setActionBusy(false) }
  }

  const loadTransactionHistory = async () => {
    if (!wallet) return
    setActivityLoading(true)
    setActivityError('')
    try {
      const params = new URLSearchParams({ module: 'account', action: 'txlist', address: wallet.address, page: '1', offset: '20', sort: 'desc' })
      const response = await fetch(`${EXPLORER_API}?${params.toString()}`, { method: 'GET', headers: { Accept: 'application/json' } })
      if (!response.ok) throw new Error(`خطای سرویس تاریخچه (HTTP ${response.status})`)
      const payload = await response.json() as { status?: string; message?: string; result?: unknown }
      if (!Array.isArray(payload.result)) {
        if (payload.status === '0' && /no transactions found/i.test(String(payload.message ?? ''))) {
          setActivity([])
          localStorage.setItem(ACTIVITY_STORAGE_KEY, '[]')
          return
        }
        throw new Error(String(payload.result || payload.message || 'پاسخ API تاریخچه معتبر نیست.'))
      }
      const rows = payload.result as Array<Record<string, unknown>>
      const normalized: WalletActivity[] = rows.map((row): WalletActivity => {
        const from = String(row.from ?? '')
        const to = String(row.to ?? '')
        const hash = String(row.hash ?? '')
        const value = String(row.value ?? '0')
        const timestamp = Number(row.timeStamp ?? row.timestamp ?? 0) * 1000
        const isError = String(row.isError ?? '0') === '1' || String(row.txreceipt_status ?? '1') === '0'
        return {
          hash, from, to, value, timestamp: Number.isFinite(timestamp) ? timestamp : 0,
          out: from.toLowerCase() === wallet.address.toLowerCase(),
          status: isError ? 'failed' : 'confirmed',
          blockNumber: String(row.blockNumber ?? '')
        }
      }).filter(item => /^0x[0-9a-fA-F]{64}$/.test(item.hash))
      const localPending = activity.filter(item => item.status === 'pending' && !normalized.some(row => row.hash.toLowerCase() === item.hash.toLowerCase()))
      const merged = [...localPending, ...normalized].sort((a,b) => b.timestamp - a.timestamp).slice(0, 20)
      setActivity(merged)
      localStorage.setItem(ACTIVITY_STORAGE_KEY, JSON.stringify(merged))
    } catch (error) {
      setActivityError(error instanceof Error ? error.message : 'دریافت تاریخچه تراکنش‌ها ناموفق بود.')
    } finally {
      setActivityLoading(false)
    }
  }

  useEffect(() => {
    if (wallet) void loadTransactionHistory()
  }, [wallet?.address])

  const lookupOnChain = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const query = explorerQuery.trim()
    setExplorerError(''); setExplorerRows(null)
    let provider: JsonRpcProvider | undefined
    try {
      provider = new JsonRpcProvider(RPC_URL, CHAIN_ID, { staticNetwork: true })
      const network = await provider.getNetwork()
      if (Number(network.chainId) !== CHAIN_ID) throw new Error('Wrong network')
      if (/^0x[0-9a-fA-F]{64}$/.test(query)) {
        const [tx, receipt] = await Promise.all([provider.getTransaction(query), provider.getTransactionReceipt(query)])
        if (!tx) throw new Error('تراکنشی با این هش پیدا نشد.')
        setExplorerRows([['Hash', tx.hash], ['From', tx.from], ['To', tx.to || 'Contract creation'], ['Value', `${formatEther(tx.value)} DOTO`], ['Block', String(tx.blockNumber ?? 'Pending')], ['Status', receipt ? (receipt.status === 1 ? 'Success' : 'Failed') : 'Pending']])
      } else if (isAddress(query)) {
        const address = getAddress(query)
        const [raw, nonce, code] = await Promise.all([provider.getBalance(address), provider.getTransactionCount(address), provider.getCode(address)])
        setExplorerRows([['Address', address], ['Balance', `${formatEther(raw)} DOTO`], ['Transactions sent', String(nonce)], ['Type', code === '0x' ? 'Wallet' : 'Contract']])
      } else throw new Error('یک آدرس 0x یا هش تراکنش معتبر وارد کنید.')
    } catch (error) { setExplorerError(error instanceof Error ? error.message : 'جست‌وجو ناموفق بود.') }
    finally { if (provider) await provider.destroy() }
  }

  useEffect(() => {
    if (!wallet) return
    let active = true
    let socket: WebSocketProvider | undefined
    let lastLiveRefresh = 0
    const onBlock = () => {
      if (!active) return
      const now = Date.now()
      if (now - lastLiveRefresh < 10000) return
      lastLiveRefresh = now
      void checkBalance()
      void loadTokenBalances()
    }
    try {
      socket = new WebSocketProvider(WS_URL)
      void socket.on('block', onBlock).catch(() => {
        if (active) setNotice('اتصال زنده شبکه قطع شد؛ برای به‌روزرسانی دستی از دکمه تازه‌سازی استفاده کنید.')
      })
    } catch {
      setNotice('اتصال زنده شبکه در دسترس نیست؛ به‌روزرسانی دستی همچنان فعال است.')
    }
    return () => {
      active = false
      if (socket) {
        void socket.off('block', onBlock)
        void socket.destroy()
      }
    }
  }, [wallet?.address])

  useEffect(() => { if (wallet) void loadTokenBalances() }, [wallet?.address])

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

  const normalizeDappUrl = (raw: string) => {
    const value = raw.trim()
    const withProtocol = /^https?:\/\//i.test(value) ? value : `https://${value}`
    const parsed = new URL(withProtocol)
    if (!['https:','http:'].includes(parsed.protocol)) throw new Error('فقط آدرس‌های HTTP یا HTTPS مجاز هستند.')
    if (parsed.protocol !== 'https:' && !['localhost','127.0.0.1'].includes(parsed.hostname)) throw new Error('برای امنیت، فقط سایت‌های HTTPS مجاز هستند.')
    return parsed.toString()
  }
  const openDapp = (raw: string) => {
    try {
      const url = normalizeDappUrl(raw)
      setDappError('')
      const recent = [url,...dappRecent.filter(item=>item!==url)].slice(0,8)
      setDappRecent(recent)
      localStorage.setItem('dotone-dapp-recent',JSON.stringify(recent))
      window.open(url,'_blank','noopener,noreferrer')
    } catch (error) {
      setDappError(error instanceof Error ? error.message : 'آدرس سایت معتبر نیست.')
    }
  }
  const pairWalletConnect = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const uri = wcUri.trim()
    if (!uri.startsWith('wc:')) { setWcStatus('شناسه Pairing معتبر نیست؛ URI باید با wc: شروع شود.'); return }
    const kit = walletKitRef.current
    if (!kit) { setWcStatus('WalletConnect هنوز آماده نشده است.'); return }
    setWcPairingBusy(true)
    try {
      await kit.pair({ uri })
      setWcUri('')
      setWcStatus('درخواست اتصال ارسال شد؛ منتظر تأیید DApp یا نمایش درخواست اتصال هستیم.')
    } catch (error) {
      setWcStatus(error instanceof Error ? error.message : 'اتصال WalletConnect ناموفق بود.')
    } finally { setWcPairingBusy(false) }
  }

  const approveWalletConnectProposal = async () => {
    const kit = walletKitRef.current
    if (!kit || !wallet || !wcProposal) return
    try {
      const proposal = wcProposal
      const requiredNamespaces = proposal.params?.requiredNamespaces || {}
      const optionalNamespaces = proposal.params?.optionalNamespaces || {}
      if (Object.keys(requiredNamespaces).some((key: string) => key !== 'eip155')) throw new Error('این کیف پول فعلاً فقط namespace شبکه EVM را پشتیبانی می‌کند.')
      const required = requiredNamespaces.eip155 || {}
      const optional = optionalNamespaces.eip155 || {}
      const requestedChains = [...(required.chains || []), ...(optional.chains || [])]
      const unsupportedRequiredChains = (required.chains || []).filter((chain: string) => chain !== WC_CHAIN)
      if (unsupportedRequiredChains.length) throw new Error(`شبکه‌های ضروری پشتیبانی نمی‌شوند: ${unsupportedRequiredChains.join(', ')}`)
      if (requestedChains.length && !requestedChains.includes(WC_CHAIN)) throw new Error('این DApp شبکه DotOne (eip155:505) را درخواست نکرده است.')
      const supportedMethods = new Set([
        'eth_sendTransaction','personal_sign','eth_signTypedData_v4','eth_chainId','eth_accounts','eth_requestAccounts','wallet_switchEthereumChain','wallet_addEthereumChain',
        'eth_getBalance','eth_call','eth_estimateGas','eth_gasPrice','eth_getTransactionCount','eth_getCode',
        'eth_getBlockByNumber','eth_getBlockByHash','eth_getTransactionByHash','eth_getTransactionReceipt',
        'eth_blockNumber','eth_getLogs','eth_feeHistory','eth_maxPriorityFeePerGas'
      ])
      const requiredMethods: string[] = required.methods || []
      const unsupported = requiredMethods.filter((method: string) => !supportedMethods.has(method))
      if (unsupported.length) throw new Error(`متدهای ضروری پشتیبانی نمی‌شوند: ${unsupported.join(', ')}`)
      const methods = [...new Set([...requiredMethods, ...(optional.methods || [])])].filter((method: string) => supportedMethods.has(method))
      const events = [...new Set([...(required.events || []), ...(optional.events || [])])].filter((name: string) => ['accountsChanged','chainChanged'].includes(name))
      const session = await kit.approveSession({
        id: proposal.id,
        namespaces: { eip155: { chains: [WC_CHAIN], accounts: [`${WC_CHAIN}:${wallet.address}`], methods, events } }
      })
      setWcProposal(null)
      setWcSessions(Object.values(kit.getActiveSessions() || {}))
      setWcStatus(`اتصال ${proposal.params?.proposer?.metadata?.name || 'DApp'} برقرار شد.`)
      void session
    } catch (error) {
      setWcStatus(error instanceof Error ? error.message : 'تأیید اتصال ناموفق بود.')
    }
  }

  const rejectWalletConnectProposal = async () => {
    const kit = walletKitRef.current
    if (!kit || !wcProposal) return
    try { await kit.rejectSession({ id: wcProposal.id, reason: { code: 5000, message: 'User rejected' } }) }
    catch (error) { setWcStatus(error instanceof Error ? error.message : 'رد درخواست ناموفق بود.') }
    setWcProposal(null)
  }

  const disconnectWalletConnectSession = async (topic: string) => {
    const kit = walletKitRef.current
    if (!kit) return
    try {
      await kit.disconnectSession({ topic, reason: { code: 6000, message: 'User disconnected' } })
      setWcSessions(Object.values(kit.getActiveSessions() || {}))
      setWcStatus('اتصال برنامه قطع شد.')
    } catch (error) { setWcStatus(error instanceof Error ? error.message : 'قطع اتصال ناموفق بود.') }
  }

  const respondWalletConnectRequest = async (approved: boolean) => {
    const kit = walletKitRef.current
    const event = wcRequest
    if (!kit || !event) return
    const { id, topic, params } = event
    const method = params?.request?.method
    const args = params?.request?.params || []
    if (!approved) {
      try { await kit.respondSessionRequest({ topic, response: { id, jsonrpc: '2.0', error: { code: 4001, message: 'User rejected the request' } } }) }
      finally { setWcRequest(null) }
      return
    }
    if (!wallet) { setWcStatus('برای امضا ابتدا کیف پول را باز کن.'); return }
    let rpc: JsonRpcProvider | undefined
    try {
      let result: unknown
      if (method === 'wallet_switchEthereumChain' || method === 'wallet_addEthereumChain') {
        const requestedChainId = args[0]?.chainId
        if (!requestedChainId || BigInt(requestedChainId) !== BigInt(CHAIN_ID)) throw new Error('این کیف پول فقط شبکه DotOne با Chain ID 505 را پشتیبانی می‌کند.')
        result = null
      } else if (method === 'eth_sendTransaction') {
        const tx = args[0] || {}
        if (!tx.from || getAddress(String(tx.from)) !== getAddress(wallet.address)) throw new Error('آدرس فرستنده با کیف پول فعال مطابقت ندارد.')
        if (tx.chainId && BigInt(tx.chainId) !== BigInt(CHAIN_ID)) throw new Error('Chain ID درخواست با DotOne مطابقت ندارد.')
        const summary = `ارسال تراکنش روی DotOne؟\n\nبه: ${tx.to || 'ایجاد قرارداد'}\nمقدار: ${tx.value ? formatEther(BigInt(tx.value)) : '0'} DOTO\n\nداده قرارداد: ${tx.data ? String(tx.data).slice(0, 42) + '…' : 'ندارد'}`
        if (!window.confirm(summary)) throw new Error('کاربر درخواست تراکنش را رد کرد.')
        rpc = new JsonRpcProvider(RPC_URL, CHAIN_ID, { staticNetwork: true })
        const network = await rpc.getNetwork()
        if (Number(network.chainId) !== CHAIN_ID) throw new Error('اتصال RPC روی شبکه اشتباه است.')
        const { from: _from, chainId: _chainId, ...transaction } = tx
        const signer = new EthersWallet(wallet.privateKey, rpc)
        const sent = await signer.sendTransaction(transaction)
        result = sent.hash
      } else if (method === 'personal_sign') {
        const first = String(args[0] ?? '')
        const second = String(args[1] ?? '')
        const address = isAddress(first) ? first : second
        const message = isAddress(first) ? second : first
        if (address && isAddress(address) && getAddress(address) !== getAddress(wallet.address)) throw new Error('درخواست امضا برای آدرس دیگری است.')
        if (!window.confirm(`امضای پیام برای ${wallet.address}؟\n\n${message.slice(0, 500)}`)) throw new Error('کاربر امضای پیام را رد کرد.')
        const signer = new EthersWallet(wallet.privateKey)
        result = await signer.signMessage(/^0x([0-9a-fA-F]{2})*$/.test(message) ? Uint8Array.from(message.slice(2).match(/.{2}/g)?.map((byte: string) => parseInt(byte, 16)) || []) : message)
      } else if (method === 'eth_signTypedData_v4') {
        const address = String(args[0] ?? '')
        if (getAddress(address) !== getAddress(wallet.address)) throw new Error('درخواست امضا برای آدرس دیگری است.')
        const typed = typeof args[1] === 'string' ? JSON.parse(args[1]) : args[1]
        if (!window.confirm(`امضای داده ساختاریافته برای ${wallet.address}؟\n\nدامنه: ${typed?.domain?.name || 'نامشخص'}\nنسخه: ${typed?.domain?.version || '—'}`)) throw new Error('کاربر امضای داده را رد کرد.')
        const signer = new EthersWallet(wallet.privateKey)
        const { EIP712Domain: _domainType, ...types } = typed.types || {}
        result = await signer.signTypedData(typed.domain || {}, types, typed.message || {})
      } else {
        throw new Error(`این متد هنوز پشتیبانی نمی‌شود: ${method}`)
      }
      await kit.respondSessionRequest({ topic, response: { id, jsonrpc: '2.0', result } })
      setWcStatus(`درخواست ${method} با تأیید کاربر انجام شد.`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'درخواست انجام نشد.'
      try { await kit.respondSessionRequest({ topic, response: { id, jsonrpc: '2.0', error: { code: message.includes('رد کرد') ? 4001 : -32000, message } } }) } catch { /* Session may have expired */ }
      setWcStatus(message)
    } finally {
      if (rpc) await rpc.destroy()
      setWcRequest(null)
    }
  }

  const toggleDappFavorite = (raw: string) => {
    try {
      const url = normalizeDappUrl(raw)
      const next = dappFavorites.includes(url) ? dappFavorites.filter(item=>item!==url) : [url,...dappFavorites]
      setDappFavorites(next)
      localStorage.setItem('dotone-dapp-favorites',JSON.stringify(next))
    } catch (error) { setDappError(error instanceof Error ? error.message : 'آدرس معتبر نیست.') }
  }

  const swapTokenOptions = [
    { address: 'native', symbol: 'DOTO', name: 'DotOne (Native)', decimals: 18 },
    { address: WUSDT_ADDRESS, symbol: 'WUSDT', name: 'Wrapped USDT', decimals: 18 },
    ...tokenAssets.filter(token => token.address.toLowerCase() !== WUSDT_ADDRESS.toLowerCase()).map(token => ({ address: token.address, symbol: token.symbol, name: token.name, decimals: token.decimals })),
  ]

  const getSwapQuote = async () => {
    if (!wallet) throw new Error('ابتدا کیف پول را باز کن.')
    if (!swapAmount.trim() || !/^\\d+(\\.\\d+)?$/.test(swapAmount.trim()) || Number(swapAmount) <= 0) throw new Error('مقدار ورودی معتبر نیست.')
    if (swapFrom === swapTo) throw new Error('توکن مبدأ و مقصد باید متفاوت باشند.')
    const provider = new JsonRpcProvider(RPC_URL, CHAIN_ID, { staticNetwork: true })
    try {
      const network = await provider.getNetwork()
      if (Number(network.chainId) !== CHAIN_ID) throw new Error('شبکه کیف پول با DotOne Mainnet مطابقت ندارد.')
      const fromMeta = swapTokenOptions.find(token => token.address.toLowerCase() === swapFrom.toLowerCase())
      const toMeta = swapTokenOptions.find(token => token.address.toLowerCase() === swapTo.toLowerCase())
      if (!fromMeta || !toMeta) throw new Error('توکن انتخاب‌شده در فهرست دارایی‌ها وجود ندارد.')
      const tokenIn = swapFrom === 'native' ? V3_WRAPPED_DOTO : getAddress(swapFrom)
      const tokenOut = swapTo === 'native' ? V3_WRAPPED_DOTO : getAddress(swapTo)
      if (tokenIn.toLowerCase() === tokenOut.toLowerCase()) throw new Error('انتخاب این جفت معاملاتی معتبر نیست.')
      const [inCode,outCode] = await Promise.all([provider.getCode(tokenIn),provider.getCode(tokenOut)])
      if (inCode === '0x' || outCode === '0x') throw new Error('قرارداد یکی از توکن‌ها روی شبکه پیدا نشد.')
      const inContract = new Contract(tokenIn,TOKEN_ABI,provider)
      const outContract = new Contract(tokenOut,TOKEN_ABI,provider)
      const [inDecimals,outDecimals] = await Promise.all([inContract.decimals(),outContract.decimals()])
      const amountIn = parseUnits(swapAmount.trim(),Number(inDecimals))
      const quoter = new Contract(V3_QUOTER_ADDRESS,V3_QUOTER_ABI,provider)
      const fees = [500,3000,10000]
      const quotes: Array<{amountOut:bigint;fee:number;gasEstimate:bigint}> = []
      for (const fee of fees) {
        try {
          const result = await quoter.quoteExactInputSingle.staticCall({tokenIn,tokenOut,amountIn,fee,sqrtPriceLimitX96:0})
          const amountOut = BigInt(result.amountOut ?? result[0])
          const gasEstimate = BigInt(result.gasEstimate ?? result[3])
          if (amountOut > 0n) quotes.push({amountOut,fee,gasEstimate})
        } catch { /* pool may not exist or have usable liquidity at this fee */ }
      }
      if (!quotes.length) throw new Error('برای این جفت توکن استخر فعال و قابل قیمت‌گذاری پیدا نشد.')
      quotes.sort((a,b)=>a.amountOut===b.amountOut?0:a.amountOut>b.amountOut?-1:1)
      const best = quotes[0]
      return { amountOut: best.amountOut.toString(), decimalsOut: Number(outDecimals), symbolOut: toMeta.symbol, fee: best.fee, gasEstimate: best.gasEstimate.toString(), amountIn: amountIn.toString(), decimalsIn: Number(inDecimals), symbolIn: fromMeta.symbol }
    } finally { await provider.destroy() }
  }

  const requestSwapQuote = async () => {
    setSwapError('')
    setSwapQuote(null)
    setSwapHash('')
    setActionBusy(true)
    try {
      const quote = await getSwapQuote()
      setSwapQuote(quote)
    } catch (error) {
      setSwapError(error instanceof Error ? error.message : 'دریافت قیمت معامله ناموفق بود.')
    } finally { setActionBusy(false) }
  }

  const executeSwap = async () => {
    if (!wallet) return
    setSwapError('')
    setSwapHash('')
    setActionBusy(true)
    let provider: JsonRpcProvider | undefined
    try {
      const slippage = Number(swapSlippage)
      if (!Number.isFinite(slippage) || slippage < 0.1 || slippage > 50) throw new Error('لغزش قیمت باید بین 0.1 تا 50 درصد باشد.')
      const quote = await getSwapQuote()
      setSwapQuote(quote)
      const amountIn = BigInt(quote.amountIn)
      const quotedOut = BigInt(quote.amountOut)
      const amountOutMinimum = quotedOut * BigInt(Math.floor((100 - slippage) * 100)) / 10000n
      provider = new JsonRpcProvider(RPC_URL, CHAIN_ID, { staticNetwork: true })
      const network = await provider.getNetwork()
      if (Number(network.chainId) !== CHAIN_ID) throw new Error('شبکه اشتباه است؛ معامله متوقف شد.')
      const signer = new EthersWallet(wallet.privateKey,provider)
      const nativeInput = swapFrom === 'native'
      const nativeOutput = swapTo === 'native'
      if (nativeInput) {
        const nativeBalance = await provider.getBalance(wallet.address)
        const feeData = await provider.getFeeData()
        const gasEstimate = 350000n
        const gasPrice = feeData.maxFeePerGas ?? feeData.gasPrice ?? 0n
        if (nativeBalance < amountIn + gasEstimate * gasPrice) throw new Error('موجودی DOTO برای مقدار معامله و کارمزد شبکه کافی نیست.')
      } else {
        const inputToken = new Contract(swapFrom,['function balanceOf(address) view returns (uint256)','function allowance(address,address) view returns (uint256)','function approve(address,uint256) returns (bool)'],signer)
        const balanceIn = BigInt(await inputToken.balanceOf(wallet.address))
        if (balanceIn < amountIn) throw new Error('موجودی توکن مبدأ کافی نیست.')
        const allowance = BigInt(await inputToken.allowance(wallet.address,V3_ROUTER_ADDRESS))
        if (allowance < amountIn) {
          setNotice('در انتظار تأیید مجوز محدود توکن در کیف پول…')
          const approval = await inputToken.approve(V3_ROUTER_ADDRESS,amountIn)
          await approval.wait()
        }
      }
      const params = {
        tokenIn: swapFrom === 'native' ? V3_WRAPPED_DOTO : getAddress(swapFrom),
        tokenOut: swapTo === 'native' ? V3_WRAPPED_DOTO : getAddress(swapTo),
        fee: quote.fee,
        recipient: nativeOutput ? V3_ROUTER_ADDRESS : wallet.address,
        deadline: Math.floor(Date.now()/1000)+1200,
        amountIn,
        amountOutMinimum,
        sqrtPriceLimitX96: 0,
      }
      const router = new Contract(V3_ROUTER_ADDRESS,V3_ROUTER_ABI,signer)
      let tx
      if (nativeOutput) {
        const routerInterface = new Interface(V3_ROUTER_ABI)
        const swapCall = routerInterface.encodeFunctionData('exactInputSingle',[params])
        const unwrapCall = routerInterface.encodeFunctionData('unwrapWETH9',[amountOutMinimum,wallet.address])
        tx = await router.multicall([swapCall,unwrapCall],nativeInput ? {value:amountIn} : {})
      } else {
        tx = await router.exactInputSingle(params,nativeInput ? {value:amountIn} : {})
      }
      setSwapHash(tx.hash)
      setNotice('تراکنش Swap ارسال شد؛ منتظر تأیید شبکه هستیم.')
      await tx.wait()
      setNotice('معامله با موفقیت تأیید شد.')
      setSwapAmount('')
      setSwapQuote(null)
      await Promise.all([checkBalance(),loadTokenBalances(),loadTransactionHistory()])
      setActiveTab('activity')
    } catch (error) {
      setSwapError(error instanceof Error ? error.message : 'اجرای معامله ناموفق بود.')
    } finally {
      if (provider) await provider.destroy()
      setActionBusy(false)
    }
  }

  const resetLocalWallet = () => {
    const accepted = window.confirm('This removes the encrypted wallet from this browser. Continue only if you have your recovery phrase safely backed up.')
    if (!accepted) return
    localStorage.removeItem(STORAGE_KEY)
    localStorage.removeItem(PIN_STORAGE_KEY)
    localStorage.removeItem(TOKEN_STORAGE_KEY)
    localStorage.removeItem(ACTIVITY_STORAGE_KEY)
    setTokenAssets([])
    setActivity([])
    setPinConfigured(false)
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
            <section className="pin-unlock-screen">
              <div className="pin-lock-icon"><LockKeyhole size={66} strokeWidth={2.8}/></div>
              <h1>Unlock</h1>
              <p className="pin-subtitle">Enter passcode or use fingerprint</p>
              <div className="pin-dots" aria-label={lockDigits.length + ' of 4 digits entered'}>
                {[0,1,2,3].map(index => <span key={index} className={index < lockDigits.length ? 'filled' : ''}/>)}
              </div>
              <div className="pin-keypad">
                {['1','2','3','4','5','6','7','8','9','fingerprint','0','delete'].map(key => key === 'fingerprint' ?
                  <div className="pin-key pin-key-symbol" key={key} aria-label="Fingerprint icon"><Fingerprint size={43}/></div> :
                  key === 'delete' ?
                  <button type="button" className="pin-key pin-key-symbol" key={key} aria-label="Delete digit" onClick={() => setLockDigits(value => value.slice(0,-1))}><Delete size={27}/></button> :
                  <button type="button" className="pin-key" key={key} disabled={busy} onClick={() => setLockDigits(value => { const next = value.length < 4 ? value + key : value; if (next.length === 4) window.setTimeout(() => { void unlockWithPin(next) }, 0); return next })}><strong>{key}</strong>{key === '2' ? <small>ABC</small> : key === '3' ? <small>DEF</small> : key === '4' ? <small>GHI</small> : key === '5' ? <small>JKL</small> : key === '6' ? <small>MNO</small> : key === '7' ? <small>PQRS</small> : key === '8' ? <small>TUV</small> : key === '9' ? <small>WXYZ</small> : <small>&nbsp;</small>}</button>
                )}
              </div>
              <button className="pin-password-toggle" type="button" onClick={() => setShowUnlockPassword(value => !value)}>{showUnlockPassword ? 'Hide wallet password' : 'Use wallet password instead'}</button>
              {(!pinConfigured || showUnlockPassword) && <form className="pin-password-form" onSubmit={event => { event.preventDefault(); void unlockWallet() }}>
                <label className="field-label">Wallet password</label>
                <input className="field" type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} placeholder="Enter your wallet password" autoFocus/>
                <button className="primary-btn full" disabled={busy || !password}>{busy ? 'Unlocking…' : 'Unlock wallet'} <LockKeyhole size={17}/></button>
              </form>}
              <p className="pin-security-note">رمز چهاررقمی برای ورود سریع است. اگر هنوز تنظیم نکرده‌اید، با رمز اصلی وارد شوید و آن را در تنظیمات بسازید.</p>
            </section>
            <button className="text-button" onClick={() => { setScreen('restore'); setPassword(''); setConfirmPassword(''); setLockDigits('') }}>Restore using recovery phrase</button>          </> : screen === 'create' ? <>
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
              <div className="welcome-emblem"><img className="dotone-brand-logo" src="/dotone-wallet/dotone-logo.png" alt="DotOne logo"/></div>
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
      <header className="reference-header">
        <div className="reference-tabs" dir="ltr">
          <button className={activeTab === 'wallet' ? 'active' : ''} onClick={() => setActiveTab('wallet')}>Wallet</button>
          <button className={activeTab === 'market' ? 'active' : ''} onClick={() => setActiveTab('market')}>Market</button>
          <button className={activeTab === 'agent' ? 'active' : ''} onClick={() => setActiveTab('agent')}>Agent</button>
        </div>
        <button className="profile-orb" onClick={() => setActiveTab('settings')} aria-label="Open settings"><img src="/dotone-wallet/dotone-logo.png" alt="DotOne"/></button>
      </header>
      <section className="wallet-content dashboard-content reference-content">
        {activeTab === 'wallet' && <>
          <section className={gyroEnabled ? 'blue-balance-card gyro-active' : 'blue-balance-card'} dir="rtl" onClick={() => { if (!gyroEnabled) void enableGyroscope() }} style={{ '--gyro-x': `${50 + gyroTilt.x * 30}%`, '--gyro-y': `${50 + gyroTilt.y * 30}%`, '--gyro-shadow-x': `${gyroTilt.x * 7}px`, '--gyro-shadow-y': `${gyroTilt.y * 7}px` } as CSSProperties}>
            <div className="blue-card-top"><span>موجودی کیف پول</span><div className="blue-card-controls"><button className="privacy-toggle" onClick={() => setShowBalance(value => !value)} aria-label="Toggle balance visibility">{showBalance ? <Eye size={18}/> : <EyeOff size={18}/>}</button></div></div>
            <div className="blue-portfolio-total">
              <small>ارزش کل دارایی‌ها</small>
              <strong>{showBalance ? (totalPortfolioValue === null ? '—' : totalPortfolioValue.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})) : '••••••'}</strong>
              <span>WUSDT</span>
            </div>
            <div className="blue-balance-value">{showBalance ? (balance === null ? '—' : Number(balance).toLocaleString('en-US',{maximumFractionDigits:8})) : '••••••••'} <small>DOTO</small></div>
            <div className="blue-balance-status"><span className={networkStatus === 'connected' ? 'status-dot online' : 'status-dot'}/>{balanceStatus}</div>
            <div className="blue-card-brand"><img src="/dotone-wallet/dotone-logo.png" alt="DotOne"/> DotOne Wallet</div>
            <button className="card-refresh" onClick={checkBalance} aria-label="Refresh balance"><RefreshCw size={17}/></button>
          </section>
          <section className="reference-actions" dir="ltr">
            <button onClick={() => setActiveTab('receive')}><span><ArrowDownLeft size={25}/></span><strong>Fund</strong></button>
            <button onClick={() => setActiveTab('send')}><span><ArrowUpRight size={25}/></span><strong>Send</strong></button>
            <button onClick={() => setActiveTab('swap')}><span><Activity size={24}/></span><strong>Trade</strong></button>
            <button onClick={() => setActiveTab('tokens')}><span><Gem size={24}/></span><strong>Assets</strong></button>
          </section>
          <section className="reference-assets" dir="rtl">
            <div className="reference-section-title"><h2>دارایی‌ها</h2><span>Assets</span></div>
            <button className="reference-asset-row" onClick={checkBalance}>
              <img className="reference-coin reference-coin-image" src="https://raw.githubusercontent.com/dotOneSmartChain/icons/b93c1a12da33f47d96e373be822c458ae8ed7870/assets/chains/rsz_dotone.png" alt="DOTO native token logo" />
              <span className="reference-asset-name"><strong>DotOne</strong><small>شبکه اصلی · DOTO</small></span>
              <span className="reference-asset-balance"><strong>{showBalance ? (balance === null ? '—' : Number(balance).toLocaleString('en-US',{maximumFractionDigits:8})) : '••••'}</strong><small>DOTO</small><small className="asset-usd-value">{showBalance ? (nativePrice === null ? 'قیمت WUSDT: —' : `≈ ${(Number(balance || 0) * nativePrice).toLocaleString('en-US',{maximumFractionDigits:4})} WUSDT`) : '••••'}</small></span>
            </button>
            <p className="reference-note">فقط دارایی‌هایی نمایش داده می‌شوند که موجودی آن‌ها از شبکه تأیید شده باشد.</p>
          </section>
          <section className="reference-activity" dir="rtl">
            <div className="reference-section-title"><h2>Activity</h2><span>فعالیت اخیر</span></div>
            {activity.slice(0,3).length ? <>{activity.slice(0,3).map(item => <a className="chain-activity-row" key={item.hash} href={`https://dotscan.one/tx/${item.hash}`} target="_blank" rel="noreferrer"><span className={`activity-state ${item.status}`}>{item.status === 'confirmed' ? 'تأیید' : item.status === 'pending' ? 'در انتظار' : 'ناموفق'}</span><span className="activity-main"><strong>{item.out ? 'ارسال DOTO' : 'دریافت DOTO'}</strong><small>{new Date(item.timestamp) .toLocaleString('en-US')}</small></span><strong className="activity-amount">{item.out ? '-' : '+'}{formatEther(BigInt(item.value || '0'))} DOTO</strong></a>)}<button className="text-button" onClick={() => setActiveTab('activity')}>مشاهده همه تراکنش‌ها</button></> : <div className="reference-empty"><span><Clock3 size={22}/></span><div><strong>{activityLoading ? 'در حال دریافت تاریخچه…' : 'هنوز فعالیتی ثبت نشده'}</strong><small>{activityError || 'تراکنش‌های ورودی و خروجی پس از دریافت از DotScan اینجا نمایش داده می‌شوند.'}</small></div></div>}
          </section>
        </>}
        {activeTab === 'market' && <section className="dashboard-tab-page market-page" dir="rtl">
          <p className="eyebrow">DOTONE ECOSYSTEM</p><h1>Market</h1>
          <p className="muted">نمای کلی شبکه و دارایی بومی DotOne</p>
          <button className="primary-btn full" onClick={() => setActiveTab('swap')}>باز کردن صرافی DotOne <Activity size={17}/></button>
          <section className="market-network-card">
            <div className="market-network-top"><span className="reference-coin">D</span><div><strong>DotOne Mainnet</strong><small>شبکه اصلی · Chain ID {CHAIN_ID}</small></div><span className={networkStatus === 'connected' ? 'network-pill online' : 'network-pill'}>{networkStatus === 'connected' ? 'Connected' : networkStatus === 'checking' ? 'Checking' : 'Offline'}</span></div>
            <div className="market-data-grid"><div><small>Native asset</small><strong>DOTO</strong></div><div><small>Wallet balance</small><strong>{showBalance ? (balance === null ? '—' : Number(balance).toLocaleString('en-US',{maximumFractionDigits:6})) : '••••'}</strong></div></div>
          </section>
          <section className="contract-verification-card">
            <div className="contract-verification-heading"><div><strong>بررسی قراردادهای Swap</strong><small>بررسی کد قراردادها روی RPC شبکه اصلی</small></div><span className={Object.values(dexChecks).every(status => status === 'verified') ? 'network-pill online' : 'network-pill'}>{Object.values(dexChecks).filter(status => status === 'verified').length}/{DEX_CONTRACTS.length} Verified</span></div>
            <div className="contract-list">
              {DEX_CONTRACTS.map(contract => {
                const status = dexChecks[contract.id] ?? 'checking'
                const label = status === 'verified' ? 'تأیید شد' : status === 'missing' ? 'کد پیدا نشد' : status === 'error' ? 'خطای RPC' : 'در حال بررسی'
                return <div className="contract-row" key={contract.id}>
                  <div className="contract-row-info"><strong>{contract.name}</strong><small>{contract.address.slice(0, 10)}…{contract.address.slice(-6)}</small></div>
                  <span className={`contract-status ${status}`}>{label}</span>
                </div>
              })}
            </div>
            <p className="contract-footnote">این بررسی فقط وجود کد قرارداد را تأیید می‌کند؛ هنوز به معنی فعال بودن Swap یا تأیید امنیت قرارداد نیست.</p>
          </section>
          <div className="market-unavailable"><Gem size={24}/><strong>{nativePrice === null ? 'قیمت DOTO در دسترس نیست' : `1 DOTO ≈ ${nativePrice.toLocaleString('en-US',{maximumFractionDigits:8})} WUSDT`}</strong><p>{nativePrice === null ? 'استخر فعال WUSDT در DEX پیدا نشد یا داده قیمت قابل تأیید نبود.' : 'قیمت محاسبه‌شده از استخر V3 شبکه DotOne است؛ به‌روزرسانی با بلاک جدید و کش ۱۰ ثانیه‌ای.'}</p>{balance !== null && nativePrice !== null && <small>ارزش موجودی شما: {(Number(balance) * nativePrice).toLocaleString('en-US',{maximumFractionDigits:4})} WUSDT</small>}</div>
          <section className="market-content-section">
            <div className="market-section-heading"><div><h2>Today's Movers</h2><small>تغییرات بازار شبکه</small></div><span className="market-live-dot">● Live</span></div>
            <div className="market-mover-grid">
              <article className="market-mover-card"><span className="mover-icon">D</span><strong>DOTO</strong><small>Native asset</small><b>{nativePrice === null ? '—' : `${nativePrice.toLocaleString('en-US',{maximumFractionDigits:8})} WUSDT`}</b></article>
              <article className="market-mover-card"><span className="mover-icon">₮</span><strong>WUSDT</strong><small>Quote asset</small><b>قیمت مرجع در انتظار تأیید</b></article>
            </div>
          </section>
          <section className="market-content-section">
            <div className="market-section-heading"><div><h2>Popular Tokens</h2><small>دارایی‌های قابل مشاهده در کیف پول</small></div><button onClick={() => setActiveTab('tokens')}>See all</button></div>
            <div className="market-token-grid">
              <button className="market-token-tile" onClick={() => setActiveTab('tokens')}><span className="token-mark">D</span><strong>DOTO</strong><small>{nativePrice === null ? 'Price unavailable' : `${nativePrice.toLocaleString('en-US',{maximumFractionDigits:6})} WUSDT`}</small></button>
              {tokenAssets.slice(0,7).map(token => <button className="market-token-tile" key={token.address} onClick={() => setActiveTab('tokens')}><span className="token-mark">{token.symbol.slice(0,1)}</span><strong>{token.symbol}</strong><small>{token.priceWusdt == null ? 'Price unavailable' : `${token.priceWusdt.toLocaleString('en-US',{maximumFractionDigits:6})} WUSDT`}</small></button>)}
            </div>
          </section>
          <button className="secondary-action" onClick={checkBalance}><RefreshCw size={16}/> به‌روزرسانی موجودی شبکه</button>
        </section>}
        {activeTab === 'dapps' && <section className="dashboard-tab-page dapp-page" dir="rtl">
          <p className="eyebrow">DOTONE DAPP HUB</p><h1>DApp Browser</h1>
          <p className="muted">برنامه‌های غیرمتمرکز را از اینجا پیدا و باز کن. برای امنیت، هر سایت در زبانه جداگانه مرورگر باز می‌شود.</p>
          <form className="dapp-address-bar" onSubmit={event=>{event.preventDefault();openDapp(dappUrl)}}>
            <Globe size={19}/><input aria-label="DApp URL" value={dappUrl} onChange={event=>setDappUrl(event.target.value)} placeholder="https://dapp.example"/><button type="submit" aria-label="Open DApp"><ArrowUpRight size={19}/></button>
          </form>
          {dappError && <div className="notice" role="alert">{dappError}</div>}
          <div className="dapp-section-heading"><h2>DotOne Ecosystem</h2><small>Official links</small></div>
          <div className="dapp-cards">
            <article className="dapp-card"><span className="dapp-icon"><Activity size={23}/></span><div><strong>DotOne Swap</strong><small>مبادله توکن‌ها روی DotOne</small><code>swap.dotone.online</code></div><button onClick={()=>openDapp('https://swap.dotone.online/trade')} aria-label="Open DotOne Swap"><ExternalLink size={18}/></button></article>
            <article className="dapp-card"><span className="dapp-icon"><Search size={23}/></span><div><strong>DotScan Explorer</strong><small>اکسپلورر و بررسی تراکنش‌ها</small><code>dotscan.one</code></div><button onClick={()=>openDapp('https://dotscan.one/')} aria-label="Open DotScan"><ExternalLink size={18}/></button></article>
            <article className="dapp-card"><span className="dapp-icon"><Globe size={23}/></span><div><strong>Developer Docs</strong><small>مستندات شبکه و API</small><code>docs.dotone.online</code></div><button onClick={()=>openDapp('https://docs.dotone.online/developers/api-reference')} aria-label="Open docs"><ExternalLink size={18}/></button></article>
          </div>
          <div className="dapp-section-heading"><h2>Favorites</h2><small>{dappFavorites.length} saved</small></div>
          {dappFavorites.length ? dappFavorites.map(url=><div className="dapp-list-row" key={url}><Bookmark size={17}/><button className="dapp-url-button" onClick={()=>openDapp(url)}>{new URL(url).hostname}</button><button onClick={()=>toggleDappFavorite(url)} aria-label="Remove favorite"><Trash2 size={16}/></button></div>) : <div className="reference-empty">هنوز سایتی ذخیره نشده است.</div>}
          <div className="dapp-section-heading"><h2>Recent</h2><small>آخرین سایت‌های بازشده</small></div>
          {dappRecent.length ? dappRecent.map(url=><div className="dapp-list-row" key={url}><Clock3 size={17}/><button className="dapp-url-button" onClick={()=>openDapp(url)}>{new URL(url).hostname}</button><button onClick={()=>toggleDappFavorite(url)} aria-label="Toggle favorite"><Bookmark size={16}/></button></div>) : <div className="reference-empty">هنوز سابقه‌ای وجود ندارد.</div>}
          <div className="settings-card wc-connect-card">
            <div className="settings-heading"><ShieldCheck size={19}/><div><strong>WalletConnect</strong><small>اتصال DAppها به DotOne Wallet</small></div><span>{wcReady ? 'آماده' : 'در حال اتصال'}</span></div>
            <p className="muted">{wcStatus}</p>
            <form className="chain-form" onSubmit={pairWalletConnect}>
              <label className="field-label">WalletConnect Pairing URI</label>
              <input className="field" value={wcUri} onChange={event => setWcUri(event.target.value)} placeholder="wc:…" autoComplete="off" spellCheck={false} required />
              <button className="primary-btn full" type="submit" disabled={!wcReady || wcPairingBusy || !wcUri.trim()}>{wcPairingBusy ? 'در حال اتصال…' : 'اتصال به DApp'} <Globe size={17}/></button>
            </form>
            {wcProposal && <div className="settings-card"><h3>درخواست اتصال جدید</h3><p><strong>{wcProposal.params?.proposer?.metadata?.name || 'DApp'}</strong></p><p className="muted">{wcProposal.params?.proposer?.metadata?.url || 'آدرس اعلام نشده'}</p><p className="muted">این برنامه درخواست اتصال به شبکه DotOne با Chain ID 505 را دارد. قبل از تأیید، نام و دامنه برنامه را بررسی کن.</p><div className="settings-choice-row"><button className="choice-active" onClick={() => void approveWalletConnectProposal()} disabled={!wallet}>تأیید اتصال</button><button onClick={() => void rejectWalletConnectProposal()}>رد درخواست</button></div></div>}
            {wcRequest && <div className="settings-card"><h3>درخواست امضا یا تراکنش</h3><p><strong>{wcRequest.params?.request?.method}</strong></p><p className="muted">{wcRequest.verifyContext?.verified?.origin || 'درخواست از DApp متصل‌شده'}</p><p className="muted">درخواست فقط پس از تأیید تو اجرا می‌شود. جزئیات تراکنش یا پیام را پیش از تأیید بررسی کن.</p><div className="settings-choice-row"><button className="choice-active" onClick={() => void respondWalletConnectRequest(true)} disabled={!wallet}>تأیید و اجرا</button><button onClick={() => void respondWalletConnectRequest(false)}>رد درخواست</button></div></div>}
            <div className="dapp-section-heading"><h2>Connected Apps</h2><small>{wcSessions.length} connected</small></div>
            {wcSessions.length ? wcSessions.map((session: any) => <div className="dapp-list-row" key={session.topic}><Globe size={17}/><span className="dapp-url-button">{session.peer?.metadata?.name || 'DApp'}<small>{session.peer?.metadata?.url || session.topic.slice(0, 12)}</small></span><button onClick={() => void disconnectWalletConnectSession(session.topic)} aria-label="Disconnect app"><Trash2 size={16}/></button></div>) : <div className="reference-empty">هنوز برنامه‌ای متصل نشده است.</div>}
          </div>
          <div className="dapp-connection-note"><ShieldCheck size={18}/><div><strong>امنیت اتصال</strong><p>کلید خصوصی در اختیار DApp قرار نمی‌گیرد. درخواست‌های امضا و انتقال وجه جداگانه تأیید می‌شوند. فقط شبکه DotOne (eip155:505) مجاز است.</p></div></div>
        </section>}
        {activeTab === 'swap' && <section className="dashboard-tab-page swap-page" dir="rtl">
          <p className="eyebrow">DOTONE DEX V3</p><h1>Swap</h1>
          <p className="muted">مبادله مستقیم توکن‌ها روی DotOne Mainnet؛ قیمت از Quoter قرارداد رسمی و بهترین خروجی بین کارمزدهای موجود انتخاب می‌شود.</p>
          <div className="swap-panel">
            <div className="swap-token-box">
              <div className="swap-box-heading"><span>پرداخت می‌کنید</span><small>{swapTokenOptions.find(token=>token.address.toLowerCase()===swapFrom.toLowerCase())?.symbol || 'Token'}</small></div>
              <div className="swap-input-line"><input className="swap-amount-input" inputMode="decimal" value={swapAmount} onChange={event=>{setSwapAmount(event.target.value);setSwapQuote(null);setSwapError('')}} placeholder="0.0"/><select className="swap-token-select" value={swapFrom} onChange={event=>{setSwapFrom(event.target.value);setSwapQuote(null)}}>{swapTokenOptions.map(token=><option key={token.address} value={token.address}>{token.symbol}</option>)}</select></div>
              <small className="swap-token-sub">{swapTokenOptions.find(token=>token.address.toLowerCase()===swapFrom.toLowerCase())?.name}</small>
            </div>
            <button className="swap-flip" type="button" aria-label="تعویض توکن‌های مبدأ و مقصد" onClick={()=>{setSwapFrom(swapTo);setSwapTo(swapFrom);setSwapQuote(null)}}><ArrowDownLeft size={20}/></button>
            <div className="swap-token-box">
              <div className="swap-box-heading"><span>دریافت می‌کنید</span><small>{swapTokenOptions.find(token=>token.address.toLowerCase()===swapTo.toLowerCase())?.symbol || 'Token'}</small></div>
              <div className="swap-input-line"><div className="swap-output-value">{swapQuote ? Number(formatUnits(BigInt(swapQuote.amountOut),swapQuote.decimalsOut)).toLocaleString('en-US',{maximumFractionDigits:8}) : '—'}</div><select className="swap-token-select" value={swapTo} onChange={event=>{setSwapTo(event.target.value);setSwapQuote(null)}}>{swapTokenOptions.map(token=><option key={token.address} value={token.address}>{token.symbol}</option>)}</select></div>
              <small className="swap-token-sub">{swapTokenOptions.find(token=>token.address.toLowerCase()===swapTo.toLowerCase())?.name}</small>
            </div>
            <div className="swap-settings-row"><label>Slippage <select value={swapSlippage} onChange={event=>setSwapSlippage(event.target.value)}><option value="0.1">0.1%</option><option value="0.5">0.5%</option><option value="1">1%</option><option value="2">2%</option></select></label><span>Fee tier: {swapQuote ? (swapQuote.fee/10000).toFixed(2)+'%' : 'Auto'}</span></div>
            {swapQuote && <div className="swap-quote-details"><div><span>حداقل دریافتی</span><strong>{Number(formatUnits(BigInt(swapQuote.amountOut)*BigInt(Math.floor((100-Number(swapSlippage))*100))/10000n,swapQuote.decimalsOut)).toLocaleString('en-US',{maximumFractionDigits:8})} {swapQuote.symbolOut}</strong></div><div><span>برآورد Gas</span><strong>{swapQuote.gasEstimate}</strong></div><div><span>مسیر</span><strong>{swapQuote.fee} fee · Single pool</strong></div></div>}
            {swapError && <div className="notice" role="alert">{swapError}</div>}
            {swapHash && <a className="swap-tx-link" href={`https://dotscan.one/tx/${swapHash}`} target="_blank" rel="noreferrer">مشاهده تراکنش در DotScan ↗</a>}
            <button className="primary-btn full" disabled={actionBusy || !swapAmount || swapFrom===swapTo} onClick={()=>swapQuote ? void executeSwap() : void requestSwapQuote()}>{actionBusy ? 'در حال بررسی شبکه…' : swapQuote ? 'تأیید و اجرای Swap' : 'دریافت قیمت و بررسی استخر'} <ArrowUpRight size={17}/></button>
            <p className="swap-security-note">قبل از اجرا، مقدار، توکن مقصد، لغزش قیمت و کارمزد شبکه را بررسی کنید. برای توکن‌های ERC-20 ممکن است ابتدا مجوز خرج‌کردن همان مقدار لازم باشد. امضا فقط با کلید کیف پول محلی شما انجام می‌شود.</p>
          </div>
          <button className="text-button" onClick={()=>setActiveTab('wallet')}>بازگشت به کیف پول</button>
        </section>}
        {activeTab === 'agent' && <section className="dashboard-tab-page agent-page" dir="rtl">
          <p className="eyebrow">DOTONE SMART ASSISTANT</p><h1>Agent</h1>
          <section className="agent-welcome-card"><div className="agent-orb"><span>.1.1</span></div><div><h2>Good evening</h2><p>دستیار هوشمند کیف پول DotOne</p></div><span className="agent-status-pill">Preview</span></section>
          <section className="agent-feed-section"><div className="agent-feed-heading"><h2>News</h2><small>آخرین رویدادهای شبکه</small></div><article className="agent-feed-card"><span className="feed-icon">✦</span><div><strong>DotOne updates</strong><p>خبر یا اطلاعیه تأییدشده‌ای در این بخش منتشر نشده است.</p><small>Network feed · Not connected</small></div></article><article className="agent-feed-card"><span className="feed-icon">↗</span><div><strong>Market insights</strong><p>تحلیل بازار پس از اتصال منبع داده معتبر نمایش داده می‌شود.</p><small>Market data · Pending</small></div></article></section>
          <section className="agent-suggestion"><strong>Ask your wallet</strong><p>در نسخه فعلی، Agent فقط پیش‌نمایش رابط است و هنوز به سرویس هوش مصنوعی متصل نیست. هیچ فرمان یا تراکنش مالی اجرا نمی‌کند.</p></section>
        </section>}
        {activeTab === 'receive' && <section className="dashboard-tab-page receive-page" dir="rtl">
          <p className="eyebrow">RECEIVE ASSETS</p><h1>{receiveAsset ? `دریافت ${receiveAsset.symbol}` : 'دریافت دارایی'}</h1>
          {!receiveAsset ? <>
            <p className="muted">ارز دیجیتالی را که می‌خواهید دریافت کنید انتخاب کنید.</p>
            <div className="receive-asset-list">
              <button className="receive-asset-choice" onClick={() => setReceiveAsset({name:'DotOne',symbol:'DOTO'})}>
                <span className="reference-coin">D</span><span><strong>DOTO</strong><small>ارز اصلی شبکه DotOne</small></span><ArrowLeft size={18}/>
              </button>
              {tokenAssets.map(token => <button className="receive-asset-choice" key={token.address} onClick={() => setReceiveAsset({name:token.name,symbol:token.symbol,address:token.address})}>
                <span className="reference-coin">{token.symbol.slice(0,1)}</span><span><strong>{token.symbol}</strong><small>{token.name}</small></span><ArrowLeft size={18}/>
              </button>)}
              {!tokenAssets.length && <p className="receive-empty-hint">توکن دیگری اضافه نشده است. می‌توانید توکن‌های ERC-20 را از بخش Assets اضافه کنید.</p>}
            </div>
          </> : <>
            <button className="text-button receive-back" onClick={() => setReceiveAsset(null)}><ArrowRight size={16}/> بازگشت به انتخاب ارز</button>
            <p className="muted">برای دریافت {receiveAsset.symbol}، آدرس عمومی کیف پول را برای فرستنده ارسال کنید.</p>
            <section className="receive-address-card">
              <div className="receive-network"><span className="reference-coin">{receiveAsset.symbol.slice(0,1)}</span><div><strong>{receiveAsset.name} · {receiveAsset.symbol}</strong><small>شبکه دریافت · DotOne Mainnet · Chain ID {CHAIN_ID}</small></div></div>
              <div className="receive-qr"><QRCodeSVG value={wallet.address} size={184} level="M" includeMargin/></div>
              <p className="receive-address">{wallet.address}</p>
              <button className="secondary-action" onClick={copyAddress}><Copy size={16}/> کپی آدرس دریافت</button>
              {receiveAsset.address && <p className="receive-token-contract">قرارداد توکن: <span>{receiveAsset.address}</span></p>}
            </section>
            <div className="receive-warning"><ShieldCheck size={18}/><p>فقط {receiveAsset.symbol} روی شبکه DotOne (Chain ID {CHAIN_ID}) را به این آدرس ارسال کنید. ارسال از شبکه دیگر ممکن است باعث از دست رفتن دارایی شود.</p></div>
          </>}
          <button className="text-button receive-back" onClick={() => { setReceiveAsset(null); setActiveTab('wallet') }}>بازگشت به کیف پول</button>
        </section>}
        {activeTab === 'activity' && <section className="dashboard-tab-page" dir="rtl"><p className="eyebrow">TRANSACTION HISTORY</p><h1>Activity</h1><p className="muted">تاریخچه تراکنش‌های ورودی و خروجی DOTO از DotScan دریافت می‌شود؛ ۲۰ مورد آخر.</p><button className="secondary-action" onClick={() => void loadTransactionHistory()} disabled={activityLoading}><RefreshCw size={16}/> {activityLoading ? 'در حال دریافت…' : 'به‌روزرسانی تاریخچه'}</button>{activityError && <div className="notice">{activityError}</div>}{activity.length ? activity.map(item => <a className="chain-activity-row" key={item.hash} href={`https://dotscan.one/tx/${item.hash}`} target="_blank" rel="noreferrer"><span className={`activity-state ${item.status}`}>{item.status === 'confirmed' ? 'تأیید' : item.status === 'pending' ? 'در انتظار' : 'ناموفق'}</span><span className="activity-main"><strong>{item.out ? 'ارسال DOTO' : 'دریافت DOTO'}</strong><small>{item.out ? `به: ${item.to || '—'}` : `از: ${item.from || '—'}`}</small><small>{item.timestamp ? new Date(item.timestamp) .toLocaleString('en-US') : 'زمان نامشخص'}{item.blockNumber ? ` · بلوک ${item.blockNumber}` : ''}</small></span><strong className="activity-amount">{item.out ? '-' : '+'}{formatEther(BigInt(item.value || '0'))} DOTO</strong></a>) : <div className="reference-empty"><span><Clock3 size={22}/></span><div><strong>{activityLoading ? 'در حال بارگذاری تاریخچه…' : 'تراکنشی پیدا نشد'}</strong><small>{activityError ? 'اتصال API اکسپلورر را بررسی کنید.' : 'در این آدرس هنوز تراکنش ثبت‌شده‌ای نمایش داده نشده است.'}</small></div></div>}<p className="dashboard-disclaimer">این فهرست تراکنش‌های عادی شبکه (txlist) را نشان می‌دهد؛ انتقال‌های داخلی قراردادها و انتقال توکن‌های ERC-20 در این مرحله جداگانه دریافت نمی‌شوند.</p></section>}
        {activeTab === 'send' && <section className="dashboard-tab-page" dir="rtl"><p className="eyebrow">SEND ASSETS</p><h1>ارسال DOTO</h1><p className="muted">تراکنش مستقیماً با کلید کیف پول شما امضا می‌شود. قبل از تأیید، شبکه و آدرس مقصد را بررسی کنید.</p><form className="chain-form" onSubmit={sendDoto}><label className="field-label">آدرس مقصد</label><input className="field" value={sendTo} onChange={e => setSendTo(e.target.value)} placeholder="0x…" autoComplete="off" spellCheck={false} required/><label className="field-label">مقدار DOTO</label><input className="field" inputMode="decimal" value={sendAmount} onChange={e => setSendAmount(e.target.value)} placeholder="0.0" required/><p className="chain-hint">موجودی فعلی: {balance ?? '—'} DOTO · کارمزد شبکه جداگانه محاسبه می‌شود.</p><button className="primary-btn full" disabled={actionBusy || !sendTo || !sendAmount}>{actionBusy ? 'در حال ارسال…' : 'بررسی و ارسال تراکنش'} <ArrowUpRight size={17}/></button></form><button className="text-button" onClick={() => setActiveTab('wallet')}>بازگشت</button></section>}
        {activeTab === 'tokens' && <section className="dashboard-tab-page" dir="rtl"><p className="eyebrow">TOKEN ASSETS</p><h1>توکن‌ها</h1><p className="muted">توکن‌های ERC-20 را با آدرس قرارداد اضافه کن. نام، نماد، اعشار و موجودی از قرارداد خوانده می‌شود. قیمت از استخرهای V3 با مظنه WUSDT خوانده می‌شود.</p>{tokenAssets.filter(token => !hideSmallBalances || Number(token.balance) >= 0.0001).map(token => <div className="token-asset-row" key={token.address}><span className="reference-coin">{token.symbol.slice(0,1)}</span><span className="reference-asset-name"><strong>{token.name}</strong><small>{token.symbol} · {token.address.slice(0,10)}…{token.address.slice(-6)}</small></span><span className="token-balance-price"><strong>{Number(token.balance).toLocaleString('en-US',{maximumFractionDigits:6})} {token.symbol}</strong><small>{token.priceWusdt === null || token.priceWusdt === undefined ? 'قیمت: —' : `${token.priceWusdt.toLocaleString('en-US',{maximumFractionDigits:8})} WUSDT · ارزش: ${(Number(token.balance) * token.priceWusdt).toLocaleString('en-US',{maximumFractionDigits:4})} WUSDT`}</small></span></div>)}{!tokenAssets.length && <div className="reference-empty"><span><Gem size={22}/></span><div><strong>توکنی اضافه نشده</strong><small>آدرس قرارداد توکن روی شبکه DotOne را وارد کنید.</small></div></div>}<form className="chain-form" onSubmit={addToken}><label className="field-label">آدرس قرارداد توکن</label><input className="field" value={tokenAddress} onChange={e => setTokenAddress(e.target.value)} placeholder="0x…" autoComplete="off" spellCheck={false} required/><button className="primary-btn full" disabled={actionBusy || !tokenAddress}>{actionBusy ? 'در حال بررسی قرارداد…' : 'افزودن توکن' } <Plus size={17}/></button></form><button className="secondary-action" onClick={() => void loadTokenBalances()}><RefreshCw size={16}/> به‌روزرسانی موجودی توکن‌ها</button></section>}
        {activeTab === 'explorer' && <section className="dashboard-tab-page" dir="rtl"><p className="eyebrow">DOTONE EXPLORER</p><h1>جست‌وجوی شبکه</h1><p className="muted">آدرس کیف پول یا هش تراکنش را مستقیماً از RPC شبکه DotOne بررسی کن.</p><form className="chain-form" onSubmit={lookupOnChain}><label className="field-label">آدرس یا هش تراکنش</label><input className="field" value={explorerQuery} onChange={e => setExplorerQuery(e.target.value)} placeholder="0x…" autoComplete="off" spellCheck={false} required/><button className="primary-btn full" disabled={!explorerQuery}>جست‌وجو <Activity size={17}/></button></form>{explorerError && <div className="notice">{explorerError}</div>}{explorerRows && <div className="explorer-result">{explorerRows.map(([label,value]) => <div className="explorer-result-row" key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>}</section>}
        {activeTab === 'settings' && <section className="dashboard-tab-page" dir="rtl">
          <p className="eyebrow">WALLET PREFERENCES</p><h1>تنظیمات</h1><p className="muted">مدیریت امنیت و دسترسی کیف پول.</p>
          <div className="settings-menu-grid">
            {[
              ['portfolio','Portfolio','ارزش کل و تغییرات دارایی'],
              ['appearance','Appearance','تم و ظاهر کیف پول'],
              ['security','Security','رمز، قفل و امنیت'],
              ['assets','Assets & Activity','نمایش دارایی‌ها و فعالیت'],
              ['subwallets','Subwallets','مدیریت کیف پول‌های فرعی'],
              ['versions','Wallet Versions','اطلاعات نسخه کیف پول'],
              ['connected','Connected Apps','اتصال برنامه‌های غیرمتمرکز'],
              ['notifications','Notifications & Sounds','اعلان‌ها و صدا'],
              ['language','Language','زبان برنامه'],
              ['help','Help & About','راهنما و اطلاعات برنامه']
            ].map(([key,title,description]) => <button key={key} className={settingsPage === key ? 'settings-menu-item selected' : 'settings-menu-item'} onClick={() => setSettingsPage(key)}><strong>{title}</strong><small>{description}</small><span>‹</span></button>)}
          </div>
          {settingsPage === 'main' && <section className="settings-card"><div className="settings-heading"><ShieldCheck size={19}/><div><strong>وضعیت کیف پول</strong><small>DotOne Mainnet · Chain ID {CHAIN_ID}</small></div><span>{networkStatus === 'connected' ? 'متصل' : networkStatus === 'error' ? 'خطای اتصال' : 'در حال بررسی'}</span></div><div className="settings-line"><span>وضعیت RPC</span><strong>{networkStatus === 'connected' ? 'Connected' : networkStatus === 'error' ? 'Offline' : 'Checking'}</strong></div><div className="settings-line"><span>آخرین بلاک شبکه</span><strong>{latestBlockNumber === null ? '—' : latestBlockNumber.toLocaleString('en-US')}</strong></div><div className="settings-line"><span>تست دریافت بلاک</span><strong>{blockCheckStatus === 'ok' ? 'موفق' : blockCheckStatus === 'error' ? 'ناموفق' : 'در حال بررسی'}</strong></div><p className="muted">شماره بلاک به‌صورت خودکار هر ۱۵ ثانیه از RPC شبکه دریافت می‌شود.</p><p className="muted">برای مدیریت هر بخش، یکی از گزینه‌های بالا را انتخاب کن.</p></section>}
          {settingsPage === 'portfolio' && <section className="settings-card"><h2>Portfolio</h2><div className="portfolio-total"><small>ارزش قابل محاسبه</small><strong>{nativePrice !== null && balance !== null ? (Number(balance)*nativePrice).toLocaleString('en-US',{maximumFractionDigits:4})+' WUSDT' : '—'}</strong><small>قیمت مرجع فقط در صورت دریافت داده معتبر نمایش داده می‌شود.</small></div><div className="settings-line"><span>DOTO</span><strong>{balance === null ? '—' : Number(balance).toLocaleString('en-US',{maximumFractionDigits:6})}</strong></div>{tokenAssets.map(t=><div className="settings-line" key={t.address}><span>{t.symbol}</span><strong>{Number(t.balance).toLocaleString('en-US',{maximumFractionDigits:6})}</strong></div>)}</section>}
          {settingsPage === 'appearance' && <section className="settings-card"><h2>Appearance</h2><p className="muted">انتخاب پوسته برنامه</p><div className="settings-choice-row">{[['dark','Dark'],['light','Light'],['system','System']].map(([v,l])=><button key={v} className={walletTheme===v?'choice-active':''} onClick={()=>{setWalletTheme(v);localStorage.setItem('dotone-theme',v)}}>{l}</button>)}</div><p className="muted">حالت Dark پوسته اصلی DotOne است. حالت‌های دیگر در نسخه فعلی ذخیره می‌شوند؛ ممکن است برخی اجزا هنوز پوسته کامل نداشته باشند.</p></section>}
          {settingsPage === 'assets' && <section className="settings-card"><h2>Assets & Activity</h2><label className="settings-toggle-row"><span><strong>مخفی‌کردن موجودی‌های کوچک</strong><small>فقط روی نمایش فهرست دارایی‌ها اثر می‌گذارد.</small></span><input type="checkbox" checked={hideSmallBalances} onChange={e=>{setHideSmallBalances(e.target.checked);localStorage.setItem('dotone-hide-small',String(e.target.checked))}}/></label><div className="settings-line"><span>تاریخچه تراکنش</span><button onClick={()=>setActiveTab('activity')}>مشاهده Activity</button></div><div className="settings-line"><span>مدیریت توکن‌ها</span><button onClick={()=>setActiveTab('tokens')}>مدیریت Assets</button></div></section>}
          {settingsPage === 'subwallets' && <section className="settings-card"><h2>Subwallets</h2><p className="muted">مدیریت چند حساب هنوز به ذخیره‌سازی امن چندکیف‌پولی متصل نشده است؛ برای جلوگیری از ساخت حساب نمایشی، این قابلیت فعلاً غیرفعال است.</p><span className="feature-status">در حال توسعه</span></section>}
          {settingsPage === 'versions' && <section className="settings-card"><h2>Wallet Versions</h2><div className="settings-line"><span>نسخه رابط وب</span><strong>0.1.0</strong></div><div className="settings-line"><span>شبکه فعال</span><strong>DotOne · {CHAIN_ID}</strong></div><div className="settings-line"><span>RPC</span><strong>rpc.dotone.online</strong></div></section>}
          {settingsPage === 'connected' && <section className="settings-card"><h2>Connected Apps</h2><p className="muted">مدیریت نشست‌های WalletConnect روی شبکه DotOne.</p>{wcSessions.length ? wcSessions.map((session: any) => <div className="settings-line" key={session.topic}><span>{session.peer?.metadata?.name || 'DApp'}<small>{session.peer?.metadata?.url || session.topic.slice(0, 12)}</small></span><button onClick={() => void disconnectWalletConnectSession(session.topic)}>قطع اتصال</button></div>) : <span className="feature-status">هیچ برنامه‌ای متصل نیست</span>}<p className="dashboard-disclaimer">فقط درخواست‌های خواندنی به‌صورت خودکار پاسخ داده می‌شوند؛ امضا و ارسال تراکنش نیازمند تأیید صریح کاربر است.</p></section>}
          {settingsPage === 'notifications' && <section className="settings-card"><h2>Notifications & Sounds</h2><label className="settings-toggle-row"><span><strong>اعلان‌ها</strong><small>ترجیح نمایش اعلان‌ها در این دستگاه</small></span><input type="checkbox" checked={notificationsEnabled} onChange={e=>{setNotificationsEnabled(e.target.checked);localStorage.setItem('dotone-notifications',String(e.target.checked))}}/></label><label className="settings-toggle-row"><span><strong>صداها</strong><small>ترجیح صدای رابط کاربری</small></span><input type="checkbox" checked={soundEnabled} onChange={e=>{setSoundEnabled(e.target.checked);localStorage.setItem('dotone-sounds',String(e.target.checked))}}/></label><p className="muted">این گزینه‌ها فعلاً ترجیحات محلی رابط هستند و اعلان پوش یا صدای تراکنش هنوز متصل نیست.</p></section>}
          {settingsPage === 'language' && <section className="settings-card"><h2>Language</h2><div className="settings-choice-row"><button className={walletLanguage==='fa'?'choice-active':''} onClick={()=>{setWalletLanguage('fa');localStorage.setItem('dotone-language','fa')}}>فارسی</button><button className={walletLanguage==='en'?'choice-active':''} onClick={()=>{setWalletLanguage('en');localStorage.setItem('dotone-language','en')}}>English</button></div><p className="muted">انتخاب زبان ذخیره می‌شود؛ ترجمه کامل همه صفحات در مرحله بعد تکمیل می‌شود.</p></section>}
          {settingsPage === 'help' && <section className="settings-card"><h2>Help & About</h2><div className="settings-line"><span>DotOne Wallet</span><strong>نسخه وب 0.1.0</strong></div><div className="settings-line"><span>Explorer</span><a href="https://dotscan.one" target="_blank" rel="noreferrer">DotScan</a></div><div className="settings-line"><span>Docs</span><a href="https://docs.dotone.online/developers/api-reference" target="_blank" rel="noreferrer">Developer API</a></div><p className="muted">این کیف پول مستقل است؛ قبل از انتقال دارایی، آدرس شبکه و جزئیات تراکنش را بررسی کن.</p></section>}
          {settingsPage === 'security' && <>
          <section className="settings-card"><div className="settings-heading"><ShieldCheck size={19}/><div><strong>امنیت کیف پول</strong><small>اطلاعات کلید به‌صورت رمزنگاری‌شده ذخیره شده است.</small></div><span>فعال</span></div>
            <div className="settings-line"><span>رمزنگاری حافظه محلی</span><strong>فعال</strong></div><div className="settings-line"><span>قفل خودکار</span><strong>۵ دقیقه</strong></div><div className="settings-line"><span>شبکه</span><strong>DotOne · {CHAIN_ID}</strong></div>
            <div className="settings-address"><strong>آدرس عمومی کیف پول</strong><p>{showAddress ? wallet.address : wallet.address.slice(0, 10) + '••••••••••••' + wallet.address.slice(-6)}</p><button onClick={() => setShowAddress(value => !value)}>{showAddress ? <EyeOff size={15}/> : <Eye size={15}/>} {showAddress ? 'مخفی کردن' : 'نمایش آدرس'}</button><button onClick={copyAddress}><Copy size={15}/> کپی آدرس</button></div>
          </section>
          <section className="settings-card password-change-card">
            <div className="settings-heading"><KeyRound size={19}/><div><strong>تغییر رمز ورود</strong><small>رمز جدید با کلید رمزنگاری تازه روی همین دستگاه ذخیره می‌شود.</small></div></div>
            <form className="password-change-form" onSubmit={changeWalletPassword}>
              <label className="field-label">رمز فعلی</label>
              <input className="field" type="password" autoComplete="current-password" value={currentWalletPassword} onChange={event => setCurrentWalletPassword(event.target.value)} placeholder="رمز فعلی کیف پول" required/>
              <label className="field-label">رمز جدید <span>حداقل ۱۲ کاراکتر</span></label>
              <input className="field" type="password" autoComplete="new-password" value={newWalletPassword} onChange={event => setNewWalletPassword(event.target.value)} placeholder="رمز جدید" required/>
              <label className="field-label">تکرار رمز جدید</label>
              <input className="field" type="password" autoComplete="new-password" value={confirmNewWalletPassword} onChange={event => setConfirmNewWalletPassword(event.target.value)} placeholder="تکرار رمز جدید" required/>
              <button className="primary-btn full" disabled={busy || !currentWalletPassword || !newWalletPassword || !confirmNewWalletPassword}>{busy ? 'در حال تغییر رمز…' : 'ذخیره رمز جدید'} <ShieldCheck size={17}/></button>
            </form>
          </section>
          <section className="settings-card password-change-card">
            <div className="settings-heading"><KeyRound size={19}/><div><strong>{pinConfigured ? "تغییر رمز چهاررقمی" : "تنظیم رمز چهاررقمی"}</strong><small>رمز ۴ رقمی برای ورود سریع به همین دستگاه</small></div><span>{pinConfigured ? "فعال" : "تنظیم‌نشده"}</span></div>
            <form className="password-change-form" onSubmit={updatePin}>
              {pinConfigured && <><label className="field-label">رمز چهاررقمی فعلی</label><input className="field pin-number-field" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} type="password" value={currentPin} onChange={event => setCurrentPin(event.target.value.replace(/\D/g,"").slice(0,4))} placeholder="••••" required/></>}
              <label className="field-label">رمز چهاررقمی جدید</label><input className="field pin-number-field" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} type="password" value={newPin} onChange={event => setNewPin(event.target.value.replace(/\D/g,"").slice(0,4))} placeholder="۴ رقم" required/>
              <label className="field-label">تکرار رمز چهاررقمی</label><input className="field pin-number-field" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} type="password" value={confirmNewPin} onChange={event => setConfirmNewPin(event.target.value.replace(/\D/g,"").slice(0,4))} placeholder="۴ رقم" required/>
              <button className="primary-btn full" disabled={busy || (pinConfigured ? currentPin.length !== 4 : false) || newPin.length !== 4 || confirmNewPin.length !== 4}>{busy ? "در حال ذخیره…" : pinConfigured ? "تغییر رمز چهاررقمی" : "فعال‌سازی رمز چهاررقمی"} <ShieldCheck size={17}/></button>
            </form>
            {pinConfigured && <button className="text-button" type="button" onClick={removePin}>حذف رمز چهاررقمی</button>}
            <p className="pin-security-note">رمز اصلی و عبارت بازیابی را نگه دارید. رمز چهاررقمی برای ورود سریع همین دستگاه است.</p>
          </section>
          <button className="dashboard-lock" onClick={lockWallet}><LockKeyhole size={17}/> قفل کردن کیف پول</button><button className="dashboard-remove" onClick={resetLocalWallet}><LogOut size={16}/> حذف کیف پول از این دستگاه</button>
                    <p className="dashboard-disclaimer">ارسال DOTO و خواندن موجودی توکن‌های ERC-20 از طریق RPC فعال است. تاریخچه تراکنش‌های عادی از API اکسپلورر دریافت می‌شود؛ انتقال‌های داخلی و ERC-20 جداگانه هستند. قیمت‌ها از استخر V3 و با واحد WUSDT نمایش داده می‌شوند؛ برابری WUSDT با دلار هنوز مستقل تأیید نشده است. تا پیش از بررسی امنیتی مستقل، دارایی قابل‌توجهی منتقل نکنید.</p>
          </>}
        </section>}
      </section>
      <nav className="dashboard-nav reference-bottom-nav" aria-label="Main navigation">
        <button className={activeTab === 'wallet' ? 'selected' : ''} onClick={() => setActiveTab('wallet')}><Wallet size={20}/><span>Wallet</span></button>
        <button className={activeTab === 'receive' ? 'selected' : ''} onClick={() => setActiveTab('receive')}><ArrowDownLeft size={20}/><span>Receive</span></button>
        <button className={activeTab === 'activity' ? 'selected' : ''} onClick={() => setActiveTab('activity')}><Activity size={20}/><span>Activity</span></button>
        <button className={activeTab === 'dapps' ? 'selected' : ''} onClick={() => setActiveTab('dapps')}><Globe size={20}/><span>DApps</span></button>
        <button className={activeTab === 'settings' ? 'selected' : ''} onClick={() => setActiveTab('settings')}><Settings size={20}/><span>Settings</span></button>
      </nav>
      {notice && <div className="toast" role="status">{notice}</div>}
    </main>
  )
}

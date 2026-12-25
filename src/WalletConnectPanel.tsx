import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Core } from '@walletconnect/core'
import { WalletKit } from '@reown/walletkit'
import { buildApprovedNamespaces, getSdkError } from '@walletconnect/utils'
import { JsonRpcProvider, Wallet as EthersWallet, getAddress, getBytes, isHexString } from 'ethers'
import { Copy, Link2, ShieldCheck, Unplug } from 'lucide-react'

const PROJECT_ID = '6cec24c8c5d669d5540e2695391ba3a3'
const CHAIN_ID = 505
const CHAIN = 'eip155:505'
const RPC_URL = 'https://rpc.dotone.online'
const SUPPORTED_METHODS = [
  'eth_accounts', 'eth_requestAccounts', 'eth_chainId', 'net_version',
  'eth_blockNumber', 'eth_call', 'eth_getBalance', 'eth_getTransactionCount',
  'eth_gasPrice', 'eth_estimateGas', 'eth_getCode', 'eth_getLogs',
  'eth_getBlockByNumber', 'eth_getBlockByHash', 'eth_getTransactionByHash',
  'eth_getTransactionReceipt', 'eth_feeHistory',
  'eth_sendTransaction', 'personal_sign', 'eth_signTypedData_v4'
]
const READ_METHODS = new Set(SUPPORTED_METHODS.filter(method =>
  !['eth_sendTransaction', 'personal_sign', 'eth_signTypedData_v4'].includes(method)
))

type Props = { address: string; privateKey: string }
type Proposal = any
type RequestEvent = any

export default function WalletConnectPanel({ address, privateKey }: Props) {
  const [uri, setUri] = useState(() => new URLSearchParams(window.location.search).get('uri') || '')
  const [status, setStatus] = useState('در حال آماده‌سازی WalletKit…')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [proposal, setProposal] = useState<Proposal | null>(null)
  const [pendingRequest, setPendingRequest] = useState<RequestEvent | null>(null)
  const [sessions, setSessions] = useState<any[]>([])
  const kitRef = useRef<any>(null)
  const identityRef = useRef({ address, privateKey })
  identityRef.current = { address, privateKey }

  const refreshSessions = () => {
    try {
      const active = kitRef.current?.getActiveSessions?.() || {}
      setSessions(Object.values(active))
    } catch { setSessions([]) }
  }

  // DApps that explicitly hand off their WalletConnect URI to the parent
  // can start pairing without requiring the user to copy/paste the URI.
  const lastHandoffRef = useRef('')
  useEffect(() => {
    const extractUri = (data: any): string => {
      if (typeof data === 'string') return data.startsWith('wc:') ? data : ''
      if (!data || typeof data !== 'object') return ''
      const candidate = data.uri || data.params?.uri || data.data?.uri || data.walletconnect?.uri
      return typeof candidate === 'string' && candidate.startsWith('wc:') ? candidate : ''
    }
    const onHandoff = (event: MessageEvent) => {
      const handedOffUri = extractUri(event.data)
      if (!handedOffUri || handedOffUri === lastHandoffRef.current) return
      lastHandoffRef.current = handedOffUri
      setUri(handedOffUri)
      setError('')
      // Pairing only creates a pending session proposal; it never grants
      // account access or signs a transaction without an explicit approval.
      const kit = kitRef.current
      if (kit) {
        setBusy(true)
        void kit.pair({ uri: handedOffUri })
          .then(() => setStatus('درخواست اتصال DApp دریافت شد؛ قبل از دسترسی، آن را تأیید کن.'))
          .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
          .finally(() => setBusy(false))
      } else {
        setStatus('URI از DApp دریافت شد؛ پس از آماده‌شدن WalletKit اتصال آغاز می‌شود.')
      }
    }
    window.addEventListener('message', onHandoff)
    return () => window.removeEventListener('message', onHandoff)
  }, [])

  useEffect(() => {
    let alive = true
    let kit: any
    let onProposal: ((event: Proposal) => void) | undefined
    let onRequest: ((event: RequestEvent) => void) | undefined
    let onDelete: (() => void) | undefined
    const initialize = async () => {
      try {
        const core = new Core({ projectId: PROJECT_ID })
        kit = await WalletKit.init({
          core,
          metadata: {
            name: 'DotOne Wallet',
            description: 'Non-custodial wallet for DotOne Smart Chain',
            url: 'https://arshmirza.github.io/dotone-wallet/',
            icons: ['https://arshmirza.github.io/dotone-wallet/favicon.ico']
          }
        })
        if (!alive) return
        kitRef.current = kit
        onProposal = (event: Proposal) => { if (alive) { setProposal(event); setError('') } }
        onRequest = (event: RequestEvent) => {
          const method = event?.params?.request?.method
          if (alive && (method === 'eth_sendTransaction' || method === 'personal_sign' || method === 'eth_signTypedData_v4')) setPendingRequest(event)
          else if (alive) void respondToReadRequest(kit, event)
        }
        onDelete = () => { if (alive) refreshSessions() }
        kit.on('session_proposal', onProposal)
        kit.on('session_request', onRequest)
        kit.on('session_delete', onDelete)
        refreshSessions()
        setStatus('WalletKit آماده است؛ URI را وارد کن یا از DApp سازگار، درخواست اتصال بفرست.')
        if (lastHandoffRef.current) {
          const handedOffUri = lastHandoffRef.current
          setBusy(true)
          void kit.pair({ uri: handedOffUri })
            .then(() => setStatus('درخواست اتصال DApp دریافت شد؛ منتظر تأیید تو هستیم.'))
            .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
            .finally(() => setBusy(false))
        }
      } catch (e) {
        if (alive) { setStatus('راه‌اندازی WalletKit ناموفق بود.'); setError(e instanceof Error ? e.message : String(e)) }
      }
    }
    void initialize()
    return () => {
      alive = false
      if (kit) {
        if (onProposal) kit.off?.('session_proposal', onProposal)
        if (onRequest) kit.off?.('session_request', onRequest)
        if (onDelete) kit.off?.('session_delete', onDelete)
      }
      kitRef.current = null
    }
  }, [])

  async function respondToReadRequest(kit: any, event: RequestEvent) {
    const { id, topic, params } = event
    const method = params?.request?.method
    try {
      let result: any
      if (method === 'eth_accounts' || method === 'eth_requestAccounts') result = [identityRef.current.address]
      else if (method === 'eth_chainId') result = '0x1f9'
      else if (method === 'net_version') result = '505'
      else if (READ_METHODS.has(method)) {
        const provider = new JsonRpcProvider(RPC_URL, CHAIN_ID, { staticNetwork: true })
        try { result = await provider.send(method, params.request.params || []) }
        finally { await provider.destroy() }
      } else {
        await kit.respondSessionRequest({ topic, response: { id, jsonrpc: '2.0', error: { code: 4200, message: 'Unsupported method' } } })
        return
      }
      await kit.respondSessionRequest({ topic, response: { id, jsonrpc: '2.0', result } })
    } catch (e) {
      await kit.respondSessionRequest({ topic, response: { id, jsonrpc: '2.0', error: { code: -32000, message: e instanceof Error ? e.message : 'RPC request failed' } } })
    }
  }

  async function pair() {
    const cleanUri = uri.trim()
    if (!cleanUri.startsWith('wc:')) { setError('WalletConnect URI معتبر نیست؛ رشته باید با wc: شروع شود.'); return }
    if (!kitRef.current) { setError('WalletKit هنوز آماده نشده است.'); return }
    setBusy(true); setError('')
    try {
      await kitRef.current.pair({ uri: cleanUri })
      setStatus('درخواست Pairing ارسال شد؛ منتظر تأیید DApp هستیم.')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally { setBusy(false) }
  }

  async function approveProposal() {
    if (!proposal || !kitRef.current) return
    setBusy(true); setError('')
    try {
      const namespaces = buildApprovedNamespaces({
        proposal: proposal.params,
        supportedNamespaces: {
          eip155: {
            chains: [CHAIN],
            methods: SUPPORTED_METHODS,
            events: ['accountsChanged', 'chainChanged'],
            accounts: [`${CHAIN}:${getAddress(address)}`]
          }
        }
      })
      await kitRef.current.approveSession({ id: proposal.id, namespaces })
      setProposal(null); setStatus('اتصال DApp برقرار شد. درخواست‌های امضا جداگانه تأیید می‌شوند.')
      refreshSessions()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally { setBusy(false) }
  }

  async function rejectProposal() {
    if (!proposal || !kitRef.current) return
    setBusy(true)
    try {
      await kitRef.current.rejectSession({ id: proposal.id, reason: getSdkError('USER_REJECTED') })
      setProposal(null); setStatus('درخواست اتصال رد شد.')
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    finally { setBusy(false) }
  }

  async function approveRequest() {
    if (!pendingRequest || !kitRef.current) return
    const event = pendingRequest
    const { id, topic, params } = event
    const request = params.request
    const method = request.method
    setBusy(true); setError('')
    try {
      const provider = new JsonRpcProvider(RPC_URL, CHAIN_ID, { staticNetwork: true })
      const signer = new EthersWallet(identityRef.current.privateKey, provider)
      let result: string
      if (method === 'personal_sign') {
        const [first, second] = request.params
        const message = typeof first === 'string' && first.toLowerCase() === identityRef.current.address.toLowerCase() ? second : first
        const requestedAddress = typeof first === 'string' && first.toLowerCase() === identityRef.current.address.toLowerCase() ? first : second
        if (typeof requestedAddress === 'string' && getAddress(requestedAddress) !== getAddress(identityRef.current.address)) throw new Error('آدرس درخواست‌شده با حساب فعال یکسان نیست.')
        result = await signer.signMessage(typeof message === 'string' && isHexString(message) ? getBytes(message) : String(message))
      } else if (method === 'eth_signTypedData_v4') {
        const [requestedAddress, typedDataRaw] = request.params
        if (getAddress(requestedAddress) !== getAddress(identityRef.current.address)) throw new Error('آدرس درخواست‌شده با حساب فعال یکسان نیست.')
        const typedData = typeof typedDataRaw === 'string' ? JSON.parse(typedDataRaw) : typedDataRaw
        const types = { ...(typedData.types || {}) }
        delete types.EIP712Domain
        result = await signer.signTypedData(typedData.domain, types, typedData.message)
      } else if (method === 'eth_sendTransaction') {
        const tx = request.params?.[0] || {}
        if (!tx.from || getAddress(tx.from) !== getAddress(identityRef.current.address)) throw new Error('فرستنده تراکنش با حساب فعال یکسان نیست.')
        const txChain = tx.chainId ? Number(BigInt(tx.chainId)) : CHAIN_ID
        if (txChain !== CHAIN_ID) throw new Error('شبکه درخواست‌شده DotOne (505) نیست.')
        const allowed: Record<string, unknown> = { to: tx.to, data: tx.data, value: tx.value, gasLimit: tx.gas || tx.gasLimit, gasPrice: tx.gasPrice, maxFeePerGas: tx.maxFeePerGas, maxPriorityFeePerGas: tx.maxPriorityFeePerGas, nonce: tx.nonce }
        for (const key of Object.keys(allowed)) if (allowed[key] === undefined || allowed[key] === null) delete allowed[key]
        const sent = await signer.sendTransaction(allowed as any)
        result = sent.hash
      } else throw new Error('روش امضا پشتیبانی نمی‌شود.')
      await kitRef.current.respondSessionRequest({ topic, response: { id, jsonrpc: '2.0', result } })
      setPendingRequest(null)
      setStatus(method === 'eth_sendTransaction' ? 'تراکنش به شبکه ارسال شد؛ هش آن در DApp نمایش داده می‌شود.' : 'امضا با موفقیت پاسخ داده شد.')
      await provider.destroy()
    } catch (e) {
      try { await kitRef.current.respondSessionRequest({ topic, response: { id, jsonrpc: '2.0', error: { code: 4001, message: e instanceof Error ? e.message : 'User rejected' } } }) } catch { /* request may have expired */ }
      setPendingRequest(null)
      setError(e instanceof Error ? e.message : String(e))
    } finally { setBusy(false) }
  }

  async function rejectRequest() {
    if (!pendingRequest || !kitRef.current) return
    const { id, topic } = pendingRequest
    try {
      await kitRef.current.respondSessionRequest({ topic, response: { id, jsonrpc: '2.0', error: { code: 4001, message: 'User rejected the request' } } })
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    setPendingRequest(null)
  }

  async function disconnect(topic: string) {
    if (!kitRef.current) return
    try {
      await kitRef.current.disconnectSession({ topic, reason: getSdkError('USER_DISCONNECTED') })
      refreshSessions()
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
  }

  const cardStyle: CSSProperties = { border: '1px solid var(--line,#2d3b30)', background: 'var(--card,#1b241d)', borderRadius: 16, padding: 14, marginTop: 12 }
  
  return <section className="wc-panel" dir="rtl">
    <div className="dapp-section-heading"><h2>اتصال WalletConnect</h2><small>WalletKit · DotOne 505</small></div>
    <p className="muted">در DAppهای سازگار، URI می‌تواند خودکار به این بخش تحویل شود؛ در غیر این صورت آن را دستی وارد کن. فقط نشست‌های شبکه DotOne پذیرفته می‌شوند و دسترسی نهایی نیازمند تأیید توست.</p>
    <textarea className="field wc-uri-input" value={uri} onChange={e => setUri(e.target.value)} placeholder="wc:…?relay-protocol=irn&symKey=…" rows={3} spellCheck={false}/>
    <div className="wc-actions">
      <button className="primary-btn" onClick={() => void pair()} disabled={busy || !uri.trim()}><Link2 size={16}/> {busy ? 'در حال اتصال…' : 'Pair / اتصال'}</button>
      <button className="secondary-action" onClick={() => { void navigator.clipboard?.writeText(uri).then(() => setStatus('URI کپی شد.')).catch(() => setError('کپی خودکار در این مرورگر در دسترس نیست.')) }} disabled={!uri.trim()}><Copy size={15}/> کپی URI</button>
    </div>
    <p className="wc-status"><span className="wc-status-dot"/>{status}</p>
    {error && <div className="notice" role="alert">{error}</div>}

    {proposal && <div className="wc-approval-card" style={cardStyle}>
      <div className="wc-card-title"><ShieldCheck size={18}/> درخواست اتصال جدید</div>
      <strong>{proposal.params?.proposer?.metadata?.name || 'DApp ناشناس'}</strong>
      <p className="muted">{proposal.params?.proposer?.metadata?.url || 'آدرس سایت اعلام نشده'}</p>
      <p className="muted">شبکه‌های درخواستی: {(proposal.params?.requiredNamespaces?.eip155?.chains || proposal.params?.optionalNamespaces?.eip155?.chains || []).join(', ') || 'درخواست EVM'}</p>
      <p className="muted">روش‌های درخواستی: {[...(proposal.params?.requiredNamespaces?.eip155?.methods || []), ...(proposal.params?.optionalNamespaces?.eip155?.methods || [])].join(', ') || '—'}</p>
      <div className="wc-actions"><button className="primary-btn" onClick={() => void approveProposal()} disabled={busy}>تأیید اتصال</button><button className="secondary-action" onClick={() => void rejectProposal()} disabled={busy}>رد درخواست</button></div>
    </div>}

    {pendingRequest && <div className="wc-approval-card" style={cardStyle}>
      <div className="wc-card-title"><ShieldCheck size={18}/> تأیید امنیتی لازم است</div>
      <strong>{pendingRequest.params?.request?.method}</strong>
      <p className="muted">سایت درخواست‌کننده: {pendingRequest.verifyContext?.verified?.origin || pendingRequest.peer?.metadata?.url || 'DApp متصل'}</p>
      <pre className="wc-request-data">{JSON.stringify(pendingRequest.params?.request?.params || [], null, 2)}</pre>
      <p className="muted">قبل از تأیید، آدرس، مقدار، پیام یا داده امضا را با دقت بررسی کن.</p>
      <div className="wc-actions"><button className="primary-btn" onClick={() => void approveRequest()} disabled={busy}>{busy ? 'در حال پردازش…' : 'تأیید و امضا'}</button><button className="secondary-action" onClick={() => void rejectRequest()} disabled={busy}>رد درخواست</button></div>
    </div>}

    <div className="dapp-section-heading"><h2>برنامه‌های متصل</h2><small>{sessions.length} نشست فعال</small></div>
    {sessions.length ? sessions.map((session: any) => <div className="wc-session-row" key={session.topic}>
      <div><strong>{session.peer?.metadata?.name || 'DApp'}</strong><small>{session.peer?.metadata?.url || 'WalletConnect session'}</small><small>{Object.keys(session.namespaces || {}).join(', ')}</small></div>
      <button className="wc-disconnect" onClick={() => void disconnect(session.topic)} aria-label="قطع اتصال"><Unplug size={17}/></button>
    </div>) : <p className="muted">هنوز DApp متصلی وجود ندارد.</p>}
    <p className="wc-security-footnote"><ShieldCheck size={16}/> کلید خصوصی به DApp ارسال نمی‌شود. هر درخواست امضا یا تراکنش باید در این صفحه جداگانه تأیید شود؛ فقط شبکه DotOne پشتیبانی می‌شود.</p>
  </section>
}

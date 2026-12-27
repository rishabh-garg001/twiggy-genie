
import { useEffect, useState } from 'react'
import {
  Bot, Send, ShoppingBag, Plus, Utensils,
  LogOut, MessageSquare, LoaderCircle, CheckCircle2,
  MapPin, Sparkles, RefreshCw, ChevronRight, Eye, EyeOff
} from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import AdminPanel from './AdminPanel'
import { useToast } from './ToastContext'

type UserData = {
  id?: string
  name?: string
  email?: string
  city?: string
  dietaryPreference?: string
  role?: 'USER' | 'ADMIN' | 'SUPER_ADMIN'
}
const API_BASE = import.meta.env.VITE_API_URL || ''
const authErrorMessage = (error: unknown) => {
  const code = error instanceof Error ? error.message : ''
  const messages: Record<string, string> = {
    EMAIL_TAKEN: 'An account with this email already exists. Sign in or verify the pending account.',
    INVALID_CREDENTIALS: 'Email or password is incorrect.',
    UNAUTHORIZED: 'Your session has expired. Please sign in again.',
    EMAIL_NOT_VERIFIED: 'Please verify your email before signing in.',
    EMAIL_NOT_FOUND: 'No pending account was found for this email.',
    EMAIL_ALREADY_VERIFIED: 'This email is already verified. You can sign in.',
    EMAIL_DELIVERY_FAILED: 'We could not send the verification email. Wait a minute, then try resending the code.',
    OTP_INVALID: 'That code is incorrect. Check the email and try again.',
    OTP_EXPIRED: 'That code has expired. Request a new verification code.',
    OTP_RESEND_COOLDOWN: 'Please wait a minute before requesting another code.',
    OTP_ATTEMPTS_EXCEEDED: 'Too many incorrect codes. Request a new code and try again.',
    RATE_LIMITED: 'Too many attempts. Please wait before trying again.',
    INTERNAL_ERROR: 'A server error occurred. Please try again shortly.',
    INVALID_REQUEST: 'Please check the form fields and correct any highlighted values.',
  }
  if (code === 'Failed to fetch' || error instanceof TypeError) return 'Network error. Check your connection and try again.'
  return messages[code] || code || 'Something went wrong. Please try again.'
}
const api = async (path: string, options: RequestInit = {}, token?: string) => {
  const response = await fetch(`${API_BASE}/api/v1${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`)
  return data
}


type Restaurant = {
  id: string
  name: string
  cuisine?: string
  rating?: number
  isOpen?: boolean
  is_open?: boolean
  description?: string
}

type Dish = {
  id: string
  name: string
  price: number
  veg_type?: string
  rating?: number
  prep_minutes?: number
  restaurantId?: string
}

type Cart = {
  items?: any[]
  [key: string]: any
}

type ChatMessage = {
  role: 'assistant' | 'user'
  text: string
  trace?: any[]
}

export default function App() {
  const { notify, dismiss } = useToast()
  const [token, setToken] = useState(localStorage.getItem('twiggy_token') || '')
  const [user, setUser] = useState<UserData | null>(null)
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login')
  const [authForm, setAuthForm] = useState({
    name: '', email: '', password: '', city: 'Bengaluru',
    dietaryPreference: 'veg',
  })
  const [authLoading, setAuthLoading] = useState(false)
  const [authError, setAuthError] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [confirmPassword, setConfirmPassword] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [verificationEmail, setVerificationEmail] = useState('')
  const [verificationCode, setVerificationCode] = useState('')
  const [verificationLoading, setVerificationLoading] = useState(false)
  const [resendLoading, setResendLoading] = useState(false)

  const [restaurants, setRestaurants] = useState<Restaurant[]>([])
  const [selectedRestaurant, setSelectedRestaurant] = useState<Restaurant | null>(null)
  const [menu, setMenu] = useState<Dish[]>([])
  const [cart, setCart] = useState<Cart | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([
    { role: 'assistant', text: "Hey! I'm Genie, your food-ordering assistant. 🍜\nTell me what you're craving, your budget, and any dietary preferences. I'll help you find the perfect meal!" }
  ])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<any>(null)

//   const emptyDish = {
//   id: '',
//   restaurantId: '',
//   name: '',
//   diet: 'veg' as 'veg' | 'egg' | 'nonveg',
//   isJainFriendly: false,
//   spiceLevel: 2,
//   allergens: '',
//   price: 100,
//   preparationTime: 20,
//   rating: 4,
//   isAvailable: true,
// }

  const [activeTab, setActiveTab] = useState('chat')

  const loadCart = async (accessToken = token) => {
    if (!accessToken) return
    try {
      setCart(await api('/cart', {}, accessToken))
    } catch (e) {
      console.error('Cart load failed', e)
      notify('error', authErrorMessage(e))
    }
  }

  const loadRestaurants = async (accessToken = token) => {
    if (!accessToken) return
    try {
      const data = await api('/restaurants', {}, accessToken)
      setRestaurants(data.restaurants || [])
    } catch (e) {
      notify('error', authErrorMessage(e))
    }
  }

  const loadProfile = async (accessToken: string) => {
    try {
      const data = await api('/auth/me', {}, accessToken)
      setUser(data)
    } catch (e) {
      localStorage.removeItem('twiggy_token')
      setToken('')
      setUser(null)
      notify('error', authErrorMessage(e))
    }
  }

  useEffect(() => {
    if (token) {
      loadProfile(token)
      loadRestaurants(token)
      loadCart(token)
    }
  }, [token, notify])

  const validateAuth = () => {
    const errors: Record<string, string> = {}
    const email = authForm.email.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 120) {
      errors.email = 'Enter a valid email address.'
    }
    if (!authForm.password) errors.password = 'Password is required.'
    if (authMode === 'register') {
      if (!authForm.name.trim()) errors.name = 'Name is required.'
      else if (authForm.name.trim().length > 80) errors.name = 'Name must be 80 characters or fewer.'
      if (authForm.password.length < 8) errors.password = 'Password must be at least 8 characters.'
      else if (!/[A-Z]/.test(authForm.password) || !/[a-z]/.test(authForm.password) ||
        !/\d/.test(authForm.password) || !/[^A-Za-z0-9]/.test(authForm.password)) {
        errors.password = 'Use uppercase and lowercase letters, a number, and a special character.'
      } else if (authForm.password.length > 72 || new TextEncoder().encode(authForm.password).length > 72) {
        errors.password = 'Password must be no more than 72 bytes.'
      }
      if (confirmPassword !== authForm.password) errors.confirmPassword = 'Passwords do not match.'
      if (!authForm.city.trim()) errors.city = 'City is required.'
      else if (authForm.city.trim().length > 60) errors.city = 'City must be 60 characters or fewer.'
    } else if (authForm.password.length > 72 || new TextEncoder().encode(authForm.password).length > 72) {
      errors.password = 'Password must be no more than 72 bytes.'
    }
    setFieldErrors(errors)
    return Object.keys(errors).length === 0
  }

  const submitAuth = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!validateAuth()) return
    setAuthLoading(true)
    setAuthError('')
    const loadingToast = notify('loading', authMode === 'login' ? 'Signing in…' : 'Creating your account…')
    try {
      const path = authMode === 'login' ? '/auth/login' : '/auth/register'
      const body = authMode === 'login'
        ? { email: authForm.email.trim(), password: authForm.password }
        : {
            name: authForm.name.trim(),
            email: authForm.email.trim(),
            password: authForm.password,
            city: authForm.city,
            dietaryPreference: authForm.dietaryPreference,
            allergens: [],
          }
      const data = await api(path, { method: 'POST', body: JSON.stringify(body) })
      if (data.verificationRequired) {
        setVerificationEmail(data.email)
        setVerificationCode('')
        setAuthForm(form => ({ ...form, password: '' }))
        setConfirmPassword('')
        notify('success', 'Verification email sent. Enter the 6-digit code to continue.')
        return
      }
      localStorage.setItem('twiggy_token', data.accessToken)
      localStorage.setItem('twiggy_refresh', data.refreshToken)
      setUser(data.user)
      setToken(data.accessToken)
      notify('success', 'Signed in successfully. Welcome back!')
    } catch (e) {
      const code = e instanceof Error ? e.message : ''
      const message = authErrorMessage(e)
      setAuthError(message)
      if (code === 'EMAIL_DELIVERY_FAILED' || code === 'EMAIL_NOT_VERIFIED') {
        setVerificationEmail(authForm.email.trim())
        setAuthForm(form => ({ ...form, password: '' }))
        setConfirmPassword('')
      }
      notify(code === 'EMAIL_DELIVERY_FAILED' ? 'warning' : 'error', message)
    } finally {
      dismiss(loadingToast)
      setAuthLoading(false)
    }
  }

  const verifyEmail = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!/^\d{6}$/.test(verificationCode)) {
      setAuthError('Enter the 6-digit code from your email.')
      return
    }
    setVerificationLoading(true)
    setAuthError('')
    const loadingToast = notify('loading', 'Verifying your email…')
    try {
      await api('/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({ email: verificationEmail, otp: verificationCode }),
      })
      setVerificationEmail('')
      setVerificationCode('')
      setAuthMode('login')
      setAuthForm(form => ({ ...form, password: '' }))
      setConfirmPassword('')
      setAuthError('')
      notify('success', 'Email verified. You can now sign in.')
    } catch (e) {
      const message = authErrorMessage(e)
      setAuthError(message)
      notify('error', message)
    } finally {
      dismiss(loadingToast)
      setVerificationLoading(false)
    }
  }

  const resendVerification = async () => {
    setResendLoading(true)
    setAuthError('')
    const loadingToast = notify('loading', 'Sending a new verification code…')
    try {
      await api('/auth/resend-verification', {
        method: 'POST',
        body: JSON.stringify({ email: verificationEmail }),
      })
      setVerificationCode('')
      notify('success', 'A new verification code was sent.')
    } catch (e) {
      const message = authErrorMessage(e)
      setAuthError(message)
      notify('error', message)
    } finally {
      dismiss(loadingToast)
      setResendLoading(false)
    }
  }

  const logout = async () => {
    const refreshToken = localStorage.getItem('twiggy_refresh')
    if (refreshToken) {
      try {
        await api('/auth/logout', {
          method: 'POST',
          body: JSON.stringify({ refreshToken }),
        })
      } catch { /* local logout still proceeds */ }
    }
    localStorage.removeItem('twiggy_token')
    localStorage.removeItem('twiggy_refresh')
    setToken('')
    setUser(null)
    setCart(null)
    setPreview(null)
    setSelectedRestaurant(null)
    setMenu([])
  }

  const openMenu = async (restaurant: Restaurant) => {
    setSelectedRestaurant(restaurant)
    try {
      const data = await api(`/restaurants/${restaurant.id}/menu`, {}, token)
      setMenu(data.dishes || data.menu || [])
      setActiveTab('restaurants')
    } catch (e) {
      notify('error', authErrorMessage(e))
    }
  }

  const addDish = async (dish: Dish) => {
    try {
      await api('/cart/items', {
        method: 'POST',
        body: JSON.stringify({ dishId: dish.id, quantity: 1, replaceCart: false }),
      }, token)
      await loadCart()
      notify('success', `${dish.name} added to your cart.`)
    } catch (e) {
      notify('error', authErrorMessage(e))
    }
  }

  const sendMessage = async (e?: React.FormEvent) => {
    e?.preventDefault()
    const text = message.trim()
    if (!text || busy) return
    setMessage('')
    setPreview(null)
    setMessages(prev => [...prev, { role: 'user', text }])
    setBusy(true)
    try {
      const data = await api('/chat', {
        method: 'POST',
        body: JSON.stringify({ message: text }),
      }, token)
      setMessages(prev => [...prev, {
        role: 'assistant',
        text: data.text || 'I have processed your request.',
        trace: data.trace || [],
      }])
      if (data.preview) setPreview(data.preview)
      await loadCart()
    } catch (e) {
      notify('error', authErrorMessage(e))
      setMessages(prev => [...prev, {
        role: 'assistant',
        text: `Sorry, something went wrong: ${authErrorMessage(e)}`,
      }])
    } finally {
      setBusy(false)
    }
  }

  const confirmOrder = async () => {
  if (!preview?.confirmationId) {
    notify('warning', 'Order confirmation is missing. Please review your cart again.')
    return
  }

  setBusy(true)
  try {
    const data = await api('/orders', {
      method: 'POST',
      body: JSON.stringify({
        confirmationId: preview.confirmationId,
        confirmHighValue: false,
      }),
    }, token)

    setMessages(prev => [...prev, {
      role: 'assistant',
      text: `Order placed successfully! Order ID: ${data.orderId || data.id || 'Check your orders'}`,
    }])

    setPreview(null)
    await loadCart()
    notify('success', 'Order placed successfully.')
  } catch (e) {
    notify('error', authErrorMessage(e))
  } finally {
    setBusy(false)
  }
}

  const makePreview = async () => {
    setBusy(true)
    try {
      const data = await api('/orders/preview', {
        method: 'POST',
        body: JSON.stringify({}),
      }, token)
      setPreview(data)
    } catch (e) {
      notify('error', authErrorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const cartItems = cart?.items || []
  const totalItems = cartItems.reduce((sum: number, item: any) => sum + (item.quantity || 1), 0)
  const formatMoney = (n: any) => `₹${Number(n || 0).toLocaleString('en-IN')}`

  if (!token || !user) {
    return (
      <main className="auth-page">
        <div className="auth-art">
          <div className="brand"><span className="brand-icon">✳</span> twiggy<span>genie</span></div>
          <div className="auth-hero">
            <div className="eyebrow"><Sparkles size={15} /> YOUR AI FOOD COMPANION</div>
            <h1>Good food.<br /><em>Great mood.</em></h1>
            <p>Tell Genie what you're craving. Discover dishes, build your cart, and order with a little AI magic.</p>
            <div className="food-orbit">
              <div className="orbit orbit-one" />
              <div className="orbit orbit-two" />
              <span className="food-emoji">🍜</span>
              <span className="float-food f1">🥑</span>
              <span className="float-food f2">🥟</span>
              <span className="float-food f3">🍓</span>
            </div>
          </div>
          <div className="auth-foot">MADE FOR YOUR CRAVINGS · POWERED BY GENIE AI</div>
        </div>
        <div className="auth-form-side">
          <form className="auth-card" onSubmit={verificationEmail ? verifyEmail : submitAuth} noValidate>
            <div className="mobile-brand brand"><span className="brand-icon">✳</span> twiggy<span>genie</span></div>
            <div className="eyebrow">WELCOME TO YOUR TABLE</div>
            <h2>{verificationEmail ? 'Verify your email' : authMode === 'login' ? 'Welcome back' : 'Create your account'}</h2>
            <p className="muted">
              {verificationEmail
                ? `Enter the 6-digit code sent to ${verificationEmail}.`
                : authMode === 'login'
                  ? "Sign in and let's find something delicious."
                  : 'A few details and your food journey begins.'}
            </p>
            {verificationEmail ? (
              <>
                <label htmlFor="verification-code">Verification code</label>
                <input
                  id="verification-code"
                  required
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={verificationCode}
                  onChange={e => setVerificationCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="6-digit code"
                  aria-invalid={Boolean(authError)}
                />
                {authError && <div className="error-note" role="alert">{authError}</div>}
                <button className="primary-btn auth-submit" disabled={verificationLoading}>
                  {verificationLoading ? <LoaderCircle className="spin" size={18} /> : null}
                  Verify email <ChevronRight size={18} />
                </button>
                <div className="verification-actions">
                  <button type="button" onClick={resendVerification} disabled={resendLoading}>
                    {resendLoading ? 'Sending…' : 'Resend code'}
                  </button>
                  <button type="button" onClick={() => {
                    setVerificationEmail('')
                    setVerificationCode('')
                    setAuthMode('login')
                    setAuthError('')
                  }}>
                    Use another email
                  </button>
                </div>
              </>
            ) : (
              <>
                {authMode === 'register' && (
                  <>
                    <label htmlFor="auth-name">Your name</label>
                    <input
                      id="auth-name"
                      required
                      value={authForm.name}
                      onChange={e => {
                        setAuthForm({ ...authForm, name: e.target.value })
                        setFieldErrors(errors => ({ ...errors, name: '' }))
                      }}
                      placeholder="Your name"
                      aria-invalid={Boolean(fieldErrors.name)}
                    />
                    {fieldErrors.name && <p className="field-error">{fieldErrors.name}</p>}
                  </>
                )}
                <label htmlFor="auth-email">Email address</label>
                <input
                  id="auth-email"
                  required
                  type="email"
                  value={authForm.email}
                  onChange={e => {
                    setAuthForm({ ...authForm, email: e.target.value })
                    setFieldErrors(errors => ({ ...errors, email: '' }))
                  }}
                  placeholder="you@example.com"
                  aria-invalid={Boolean(fieldErrors.email)}
                />
                {fieldErrors.email && <p className="field-error">{fieldErrors.email}</p>}
                <label htmlFor="auth-password">Password</label>
                <div className="password-field">
                  <input
                    id="auth-password"
                    required
                    type={showPassword ? 'text' : 'password'}
                    minLength={authMode === 'register' ? 8 : 1}
                    value={authForm.password}
                    onChange={e => {
                      setAuthForm({ ...authForm, password: e.target.value })
                      setFieldErrors(errors => ({ ...errors, password: '' }))
                    }}
                    placeholder="Enter your password"
                    aria-invalid={Boolean(fieldErrors.password)}
                  />
                  <button
                    type="button"
                    className="password-toggle"
                    onClick={() => setShowPassword(value => !value)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
                {authMode === 'register' && <p className="password-hint">At least 8 characters, including uppercase and lowercase letters, a number, and a special character.</p>}
                {fieldErrors.password && <p className="field-error">{fieldErrors.password}</p>}
                {authMode === 'register' && (
                  <>
                    <label htmlFor="auth-confirm-password">Confirm password</label>
                    <input
                      id="auth-confirm-password"
                      required
                      type="password"
                      value={confirmPassword}
                      onChange={e => {
                        setConfirmPassword(e.target.value)
                        setFieldErrors(errors => ({ ...errors, confirmPassword: '' }))
                      }}
                      placeholder="Re-enter your password"
                      aria-invalid={Boolean(fieldErrors.confirmPassword)}
                    />
                    {fieldErrors.confirmPassword && <p className="field-error">{fieldErrors.confirmPassword}</p>}
                    <label htmlFor="auth-city">City</label>
                    <input
                      id="auth-city"
                      required
                      value={authForm.city}
                      onChange={e => {
                        setAuthForm({ ...authForm, city: e.target.value })
                        setFieldErrors(errors => ({ ...errors, city: '' }))
                      }}
                      placeholder="Bengaluru"
                      aria-invalid={Boolean(fieldErrors.city)}
                    />
                    {fieldErrors.city && <p className="field-error">{fieldErrors.city}</p>}
                    <label htmlFor="auth-diet">Food preference</label>
                    <select id="auth-diet" value={authForm.dietaryPreference} onChange={e => setAuthForm({ ...authForm, dietaryPreference: e.target.value })}>
                      <option value="veg">Vegetarian</option>
                      <option value="jain">Jain</option>
                      <option value="eggetarian">Eggetarian</option>
                      <option value="nonveg">Non-vegetarian</option>
                    </select>
                  </>
                )}
                {authError && <div className="error-note" role="alert">{authError}</div>}
                <button className="primary-btn auth-submit" disabled={authLoading}>
                  {authLoading ? <LoaderCircle className="spin" size={18} /> : null}
                  {authMode === 'login' ? 'Sign in' : 'Create account'} <ChevronRight size={18} />
                </button>
                <p className="switch-auth">
                  {authMode === 'login' ? "New to Twiggy Genie?" : 'Already have an account?'}
                  <button type="button" onClick={() => {
                    setAuthMode(authMode === 'login' ? 'register' : 'login')
                    setAuthError('')
                    setFieldErrors({})
                    setConfirmPassword('')
                    setShowPassword(false)
                  }}>
                    {authMode === 'login' ? 'Create account' : 'Sign in'}
                  </button>
                </p>
              </>
            )}
          </form>
        </div>
      </main>
    )
  }
if (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN') {
  return <AdminPanel token={token} user={user} onLogout={logout} />
}
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-icon">✳</span> twiggy<span>genie</span></div>
        <button className={`side-link ${activeTab === 'chat' ? 'active' : ''}`} onClick={() => setActiveTab('chat')}><MessageSquare size={18} /> AI Assistant</button>
        <button className={`side-link ${activeTab === 'restaurants' ? 'active' : ''}`} onClick={() => { setActiveTab('restaurants'); setSelectedRestaurant(null); loadRestaurants() }}><Utensils size={18} /> Restaurants</button>
        <button className={`side-link ${activeTab === 'orders' ? 'active' : ''}`} onClick={() => setActiveTab('orders')}><ShoppingBag size={18} /> Orders</button>
        <div className="sidebar-bottom">
          <div className="profile-mini"><div className="avatar">{user.name?.charAt(0).toUpperCase() || 'G'}</div><div><strong>{user.name || 'Guest'}</strong><small>{user.city || 'Your city'}</small></div></div>
          <button className="side-link logout" onClick={logout}><LogOut size={17} /> Sign out</button>
        </div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div><div className="eyebrow">YOUR PERSONAL FOOD ASSISTANT</div><h2>{activeTab === 'chat' ? 'What are we craving today?' : activeTab === 'restaurants' ? 'Explore restaurants' : 'Your orders'}</h2></div>
          <div className="top-user"><span className="online-dot" /> Genie is online <div className="avatar">{user.name?.charAt(0).toUpperCase() || 'G'}</div></div>
        </header>

        {activeTab === 'chat' && (
          <div className="chat-layout">
            <section className="chat-section">
              <div className="chat-welcome">
                <div className="genie-avatar"><Bot size={25} /></div>
                <div><strong>Your Genie is ready</strong><p>Personalised picks. Easy ordering. Happy eating.</p></div>
              </div>
              <div className="messages">
                {messages.map((m, i) => (
                  <div className={`message-row ${m.role}`} key={i}>
                    {m.role === 'assistant' && <div className="message-avatar"><Sparkles size={15} /></div>}
                    <div className="message-bubble">
                    <div className="message-text markdown-body">
  <ReactMarkdown remarkPlugins={[remarkGfm]}>
    {m.text || ''}
  </ReactMarkdown>
</div>
                      {(m.trace?.length ?? 0) > 0 && (
  <details className="tool-trace">
    <summary>⚙️ {m.trace?.length ?? 0} tool actions</summary>
    {m.trace?.map((t: any, j: number) => (
      <div key={j}>{t.name || t.tool || 'Tool'} · completed</div>
    ))}
  </details>
)}
                    </div>
                  </div>
                ))}
                {busy && <div className="typing"><span /><span /><span /> Genie is thinking</div>}
              </div>
              <div className="suggestions">
                {['Find veg food under ₹300', 'Something spicy', 'Show restaurants near me'].map(s => <button key={s} onClick={() => setMessage(s)}>{s}</button>)}
              </div>
              <form className="chat-composer" onSubmit={sendMessage}>
                <input value={message} onChange={e => setMessage(e.target.value)} placeholder="Ask Genie for anything delicious..." />
                <button disabled={busy || !message.trim()} aria-label="Send message"><Send size={19} /></button>
              </form>
              <p className="composer-note">Genie checks your dietary preferences and allergies before recommending food.</p>
            </section>

            <aside className="cart-panel">
              <div className="panel-heading"><div><span className="eyebrow">YOUR SELECTION</span><h3>Live cart <span className="count-pill">{totalItems}</span></h3></div><ShoppingBag size={21} /></div>
              {!cartItems.length ? (
                <div className="empty-cart"><div className="empty-icon"><ShoppingBag size={25} /></div><strong>Your cart is waiting</strong><p>Ask Genie to find something tasty and add it here.</p></div>
              ) : (
                <div className="cart-items">
                  {cartItems.map((item: any, i: number) => <div className="cart-item" key={item.dishId || item.id || i}><div className="dish-thumb">🍽️</div><div className="cart-item-info"><strong>{item.name || item.dishName || item.dishId}</strong><small>Qty: {item.quantity || 1}</small></div><b>{formatMoney(item.price || item.unitPrice)}</b></div>)}
                </div>
              )}
              {cartItems.length > 0 && <button className="primary-btn full-btn" onClick={makePreview} disabled={busy}>Review order <ChevronRight size={17} /></button>}
              {preview && <div className="preview-card"><div className="preview-title"><CheckCircle2 size={17} /> Order preview</div><pre>{JSON.stringify(preview, null, 2)}</pre><button className="primary-btn full-btn" disabled={busy} onClick={confirmOrder}>Confirm order</button><small>Only confirm if the order details are correct.</small></div>}
              <div className="cart-tip"><Sparkles size={16} /><span><b>Genie tip</b><br />Tell Genie your budget and food preferences for better picks.</span></div>
            </aside>
          </div>
        )}

        {activeTab === 'restaurants' && (
          <section className="browse-section">
            {selectedRestaurant ? (
              <>
                <button className="back-link" onClick={() => setSelectedRestaurant(null)}>← All restaurants</button>
                <div className="section-title"><div><div className="eyebrow">THE MENU</div><h2>{selectedRestaurant.name}</h2><p>{selectedRestaurant.cuisine} · {selectedRestaurant.rating || '—'} ★</p></div></div>
                <div className="dish-grid">{menu.map(d => <div className="dish-card" key={d.id}><div className="dish-art">🍛</div><div className="dish-info"><span className="veg-tag">• {d.veg_type || 'Dish'}</span><h3>{d.name}</h3><div className="dish-bottom"><b>{formatMoney(d.price)}</b><button onClick={() => addDish(d)}><Plus size={16} /> Add</button></div></div></div>)}</div>
              </>
            ) : (
              <>
                <div className="section-title"><div><div className="eyebrow">DISCOVER YOUR NEXT FAVOURITE</div><h2>Restaurants in {user.city || 'your city'}</h2><p>Fresh picks from your city, ready to explore.</p></div><button className="refresh-btn" onClick={() => loadRestaurants()}><RefreshCw size={16} /> Refresh</button></div>
                <div className="restaurant-grid">{restaurants.map(r => <button className="restaurant-card" key={r.id} onClick={() => openMenu(r)}><div className="restaurant-art">🍽️</div><div className="restaurant-info"><span className="eyebrow">{r.cuisine || 'RESTAURANT'}</span><h3>{r.name}</h3><div className="restaurant-meta"><span>★ {r.rating || '—'}</span><span><MapPin size={13} /> {user.city}</span></div><div className="view-menu">View menu <ChevronRight size={15} /></div></div></button>)}</div>
                {!restaurants.length && <div className="empty-state">No restaurants loaded. Try refreshing.</div>}
              </>
            )}
          </section>
        )}

        {activeTab === 'orders' && <Orders token={token} />}
      </main>
    </div>
  )
}



function Orders({ token }: { token: string }) {
  const { notify } = useToast()
  const [orders, setOrders] = useState<any[]>([])
  const [selectedOrder, setSelectedOrder] = useState<any>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    api('/orders', {}, token)
      .then(data => setOrders(data.orders || []))
      .catch(e => {
        const message = authErrorMessage(e)
        setError(message)
        notify('error', message)
      })
  }, [token, notify])

  const viewOrder = async (orderId: string) => {
    if (!orderId) {
      setError('Order ID is missing')
      return
    }

    setLoading(true)
    setError('')
    try {
      const data = await api(
        `/orders/${encodeURIComponent(orderId)}`,
        {},
        token
      )
      setSelectedOrder(data)
    } catch (e) {
      const message = authErrorMessage(e)
      setError(message)
      notify('error', message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <section className="browse-section">
      <div className="eyebrow">PAST PURCHASES</div>
      <h2>Your order history</h2>

      {error && <p className="error-note">{error}</p>}

      {selectedOrder && (
        <div className="preview-card">
          <button
            className="back-link"
            onClick={() => setSelectedOrder(null)}
          >
            ← Back to orders
          </button>

          <h3>Order Details</h3>
          <p><b>Order ID:</b> {selectedOrder.orderId}</p>
          <p><b>Status:</b> {selectedOrder.status}</p>
          <p><b>Total:</b> ₹{selectedOrder.total}</p>
          <p><b>ETA:</b> {selectedOrder.etaMinutes ?? '—'} minutes</p>

          <h4>Order History</h4>
          {selectedOrder.history?.map((item: any, i: number) => (
            <p key={i}>
              {item.status} — {new Date(item.at).toLocaleString()}
            </p>
          ))}
        </div>
      )}

      {!selectedOrder && orders.map((o, i) => (
        <button
          className="order-row"
          key={o.orderId || i}
          onClick={() => viewOrder(o.orderId)}
          disabled={loading}
          style={{ width: '100%', textAlign: 'left', cursor: 'pointer' }}
        >
          <div className="dish-thumb"><ShoppingBag /></div>
          <div>
            <strong>Order #{i + 1}</strong>
            <p>{o.status || 'Order placed'}</p>
          </div>
          <b>₹{o.total ?? '—'}</b>
          <span>View details →</span>
        </button>
      ))}

      {loading && <p>Loading order details...</p>}

      {!orders.length && !error && (
        <div className="empty-state">
          No orders yet. Your next favourite meal is waiting!
        </div>
      )}
    </section>
  )
}




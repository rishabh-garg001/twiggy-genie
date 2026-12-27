
import { useEffect, useState } from 'react'
import {
  Bot, Send, ShoppingBag, Plus, Utensils,
  LogOut, MessageSquare, LoaderCircle, CheckCircle2,
  MapPin, Sparkles, RefreshCw, ChevronRight, Eye, EyeOff
} from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import AdminPanel from './AdminPanel'

type UserData = {
  id?: string
  name?: string
  email?: string
  city?: string
  dietaryPreference?: string
  role?: 'USER' | 'ADMIN' | 'SUPER_ADMIN'
}
const API_BASE = import.meta.env.VITE_API_URL || ''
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
  const [notice, setNotice] = useState('')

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
    }
  }

  const loadRestaurants = async (accessToken = token) => {
    if (!accessToken) return
    try {
      const data = await api('/restaurants', {}, accessToken)
      setRestaurants(data.restaurants || [])
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Could not load restaurants')
    }
  }

  const loadProfile = async (accessToken: string) => {
    try {
      const data = await api('/auth/me', {}, accessToken)
      setUser(data)
    } catch {
      localStorage.removeItem('twiggy_token')
      setToken('')
      setUser(null)
    }
  }

  useEffect(() => {
    if (token) {
      loadProfile(token)
      loadRestaurants(token)
      loadCart(token)
    }
  }, [token])

  const submitAuth = async (e: React.FormEvent) => {
    e.preventDefault()
    setAuthLoading(true)
    setAuthError('')
    try {
      const path = authMode === 'login' ? '/auth/login' : '/auth/register'
      const body = authMode === 'login'
        ? { email: authForm.email, password: authForm.password }
        : {
            name: authForm.name,
            email: authForm.email,
            password: authForm.password,
            city: authForm.city,
            dietaryPreference: authForm.dietaryPreference,
            allergens: [],
          }
      const data = await api(path, { method: 'POST', body: JSON.stringify(body) })
      localStorage.setItem('twiggy_token', data.accessToken)
      localStorage.setItem('twiggy_refresh', data.refreshToken)
      setUser(data.user)
      setToken(data.accessToken)
    } catch (e) {
      setAuthError(e instanceof Error ? e.message : 'Authentication failed')
    } finally {
      setAuthLoading(false)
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
    setNotice('')
    try {
      const data = await api(`/restaurants/${restaurant.id}/menu`, {}, token)
      setMenu(data.dishes || data.menu || [])
      setActiveTab('restaurants')
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Could not load menu')
    }
  }

  const addDish = async (dish: Dish) => {
    try {
      await api('/cart/items', {
        method: 'POST',
        body: JSON.stringify({ dishId: dish.id, quantity: 1, replaceCart: false }),
      }, token)
      await loadCart()
      setNotice(`${dish.name} added to cart`)
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Could not add item')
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
      setMessages(prev => [...prev, {
        role: 'assistant',
        text: e instanceof Error ? `Sorry, something went wrong: ${e.message}` : 'Chat request failed.',
      }])
    } finally {
      setBusy(false)
    }
  }

  const confirmOrder = async () => {
  if (!preview?.confirmationId) {
    setNotice('Order confirmation ID is missing. Please review your cart again.')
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
    setNotice('Order placed successfully!')
  } catch (e) {
    setNotice(e instanceof Error ? e.message : 'Could not place order')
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
      setNotice(e instanceof Error ? e.message : 'Could not create preview')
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
          <form className="auth-card" onSubmit={submitAuth}>
            <div className="mobile-brand brand"><span className="brand-icon">✳</span> twiggy<span>genie</span></div>
            <div className="eyebrow">WELCOME TO YOUR TABLE</div>
            <h2>{authMode === 'login' ? 'Welcome back' : 'Create your account'}</h2>
           <p className="muted">
  {authMode === 'login'
    ? "Sign in and let's find something delicious."
    : 'A few details and your food journey begins.'}
</p>
{authMode === 'register' && (
              <>
                <label>Your name</label>
                <input required value={authForm.name} onChange={e => setAuthForm({ ...authForm, name: e.target.value })} placeholder="Your name" />
              </>
            )}
            <label>Email address</label>
            <input required type="email" value={authForm.email} onChange={e => setAuthForm({ ...authForm, email: e.target.value })} placeholder="you@example.com" />
            <label>Password</label>
            <div className="password-field">
              <input required type={showPassword ? 'text' : 'password'} minLength={authMode === 'register' ? 10 : 1} value={authForm.password} onChange={e => setAuthForm({ ...authForm, password: e.target.value })} placeholder="Enter your password" />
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
            {authMode === 'register' && (
              <>
                <label>City</label>
                <input required value={authForm.city} onChange={e => setAuthForm({ ...authForm, city: e.target.value })} placeholder="Bengaluru" />
                <label>Food preference</label>
                <select value={authForm.dietaryPreference} onChange={e => setAuthForm({ ...authForm, dietaryPreference: e.target.value })}>
                  <option value="veg">Vegetarian</option>
                  <option value="jain">Jain</option>
                  <option value="eggetarian">Eggetarian</option>
                  <option value="nonveg">Non-vegetarian</option>
                </select>
              </>
            )}
            {authError && <div className="error-note">{authError}</div>}
            <button className="primary-btn auth-submit" disabled={authLoading}>
              {authLoading ? <LoaderCircle className="spin" size={18} /> : null}
              {authMode === 'login' ? 'Sign in' : 'Create account'} <ChevronRight size={18} />
            </button>
            <p className="switch-auth">
              {authMode === 'login' ? "New to Twiggy Genie?" : 'Already have an account?'}
              <button type="button" onClick={() => { setAuthMode(authMode === 'login' ? 'register' : 'login'); setAuthError(''); setShowPassword(false) }}>
                {authMode === 'login' ? 'Create account' : 'Sign in'}
              </button>
            </p>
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

        {notice && <div className="notice" onClick={() => setNotice('')}>{notice} <span>×</span></div>}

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
  const [orders, setOrders] = useState<any[]>([])
  const [selectedOrder, setSelectedOrder] = useState<any>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    api('/orders', {}, token)
      .then(data => setOrders(data.orders || []))
      .catch(e => setError(e.message))
  }, [token])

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
      setError(e instanceof Error ? e.message : 'Could not load order')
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




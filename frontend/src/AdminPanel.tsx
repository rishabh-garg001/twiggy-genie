
import { useEffect, useState } from 'react'
import {
    LayoutDashboard, Utensils, ChefHat, ShoppingBag,
    Users, LogOut, RefreshCw, ShieldCheck
} from 'lucide-react'

type Props = {
    token: string
    user: {
        name?: string
        email?: string
        role?: string
    }
    onLogout: () => void | Promise<void>
}
const API_BASE = import.meta.env.VITE_API_URL || ''

const api = async (path: string, token: string, options: RequestInit = {}) => {
    const response = await fetch(`${API_BASE}/api/v1/admin${path}`, {
        ...options,
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
            ...options.headers,
        },
    })

    const data = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`)
    return data
}

const menuItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'restaurants', label: 'Restaurants', icon: Utensils },
    { id: 'dishes', label: 'Dishes & Menu', icon: ChefHat },
    { id: 'orders', label: 'Orders', icon: ShoppingBag },
    { id: 'users', label: 'Users', icon: Users },
]

export default function AdminPanel({ token, user, onLogout }: Props) {
    const [activeTab, setActiveTab] = useState('dashboard')
    const [stats, setStats] = useState<any>(null)
    const [restaurants, setRestaurants] = useState<any[]>([])
    const [dishes, setDishes] = useState<any[]>([])
    const [orders, setOrders] = useState<any[]>([])
    const [users, setUsers] = useState<any[]>([])
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')
    const [notice, setNotice] = useState('')
const emptyDish = {
  id: '',
  restaurantId: '',
  name: '',
  diet: 'veg' as 'veg' | 'egg' | 'nonveg',
  isJainFriendly: false,
  spiceLevel: 2,
  allergens: '',
  price: 100,
  preparationTime: 20,
  rating: 4,
  isAvailable: true,
}

const [dishForm, setDishForm] = useState(emptyDish)
const [editingDish, setEditingDish] = useState<string | null>(null)
const [showDishForm, setShowDishForm] = useState(false)
const [savingDish, setSavingDish] = useState(false)
    const emptyRestaurant = {
        id: '',
        name: '',
        city: '',
        cuisine: '',
        description: '',
        lat: 0,
        lng: 0,
        rating: 4,
        openHours: '09:00-23:00',
        isOpen: true,
        priceBand: 2,
    }

    const [restaurantForm, setRestaurantForm] = useState(emptyRestaurant)
    const [editingRestaurant, setEditingRestaurant] = useState<string | null>(null)
    const [showRestaurantForm, setShowRestaurantForm] = useState(false)
    const [savingRestaurant, setSavingRestaurant] = useState(false)
    const loadDashboard = async () => {
        setLoading(true)
        setError('')
        try {
            const data = await api('/dashboard', token)
            setStats(data)
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Dashboard load failed')
        } finally {
            setLoading(false)
        }
    }

    const loadSection = async (section: string) => {
        setActiveTab(section)
        setLoading(true)
        setError('')
        try {
            if (section === 'dashboard') {
                await loadDashboard()
                return
            }
            if (section === 'restaurants') setRestaurants(await api('/restaurants', token))
            if (section === 'dishes') setDishes(await api('/dishes', token))
            if (section === 'orders') setOrders(await api('/orders', token))
            if (section === 'users') setUsers(await api('/users', token))
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not load data')
        } finally {
            setLoading(false)
        }
    }

    useEffect(() => {
        loadDashboard()
    }, [token])

    const openAddRestaurant = () => {
        setEditingRestaurant(null)
        setRestaurantForm({ ...emptyRestaurant })
        setShowRestaurantForm(true)
        setError('')
    }

    const openEditRestaurant = (restaurant: any) => {
        setEditingRestaurant(restaurant._id)
        setRestaurantForm({
            id: restaurant._id,
            name: restaurant.name || '',
            city: restaurant.city || '',
            cuisine: restaurant.cuisine || '',
            description: restaurant.description || '',
            lat: restaurant.location?.lat ?? 0,
            lng: restaurant.location?.lng ?? 0,
            rating: restaurant.rating ?? 4,
            openHours: restaurant.openHours || '09:00-23:00',
            isOpen: restaurant.isOpen ?? true,
            priceBand: restaurant.priceBand ?? 2,
        })
        setShowRestaurantForm(true)
        setError('')
    }

    const saveRestaurant = async () => {
        setSavingRestaurant(true)
        setError('')
        setNotice('')

        try {
            const { id, ...details } = restaurantForm

            if (editingRestaurant) {
                await api(`/restaurants/${encodeURIComponent(editingRestaurant)}`, token, {
                    method: 'PATCH',
                    body: JSON.stringify(details),
                })
                setNotice('Restaurant updated successfully')
            } else {
                await api('/restaurants', token, {
                    method: 'POST',
                    body: JSON.stringify(restaurantForm),
                })
                setNotice('Restaurant added successfully')
            }

            setShowRestaurantForm(false)
            await loadSection('restaurants')
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Restaurant save failed')
        } finally {
            setSavingRestaurant(false)
        }
    }

    const deleteRestaurant = async (id: string) => {
        if (!window.confirm('Are you sure you want to delete this restaurant?')) return

        try {
            await api(`/restaurants/${encodeURIComponent(id)}`, token, {
                method: 'DELETE',
            })

            setNotice('Restaurant deleted successfully')
            await loadSection('restaurants')
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Restaurant delete failed')
        }
    }
    const openAddDish = () => {
        setEditingDish(null)
        setDishForm({ ...emptyDish })
        setShowDishForm(true)
        setError('')
    }

    const openEditDish = (dish: any) => {
        setEditingDish(dish._id)

        setDishForm({
            id: dish._id,
            restaurantId: dish.restaurantId || '',
            name: dish.name || '',
            diet: dish.diet || 'veg',
            isJainFriendly: dish.isJainFriendly ?? false,
            spiceLevel: dish.spiceLevel ?? 2,
            allergens: Array.isArray(dish.allergens)
                ? dish.allergens.join(', ')
                : '',
            price: dish.price ?? 100,
            preparationTime: dish.preparationTime ?? 20,
            rating: dish.rating ?? 4,
            isAvailable: dish.isAvailable ?? true,
        })

        setShowDishForm(true)
        setError('')
    }

    const saveDish = async () => {
        setSavingDish(true)
        setError('')
        setNotice('')

        try {
            const { id, allergens, ...details } = dishForm

            const payload = {
                ...details,
                allergens: allergens.split(',').map(x => x.trim()).filter(Boolean),
            }

            if (editingDish) {
                await api(`/dishes/${encodeURIComponent(editingDish)}`, token, {
                    method: 'PATCH',
                    body: JSON.stringify(payload),
                })
                setNotice('Dish updated successfully')
            } else {
                await api('/dishes', token, {
                    method: 'POST',
                    body: JSON.stringify({ id, ...payload }),
                })
                setNotice('Dish added successfully')
            }

            setShowDishForm(false)
            await loadSection('dishes')
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Dish save failed')
        } finally {
            setSavingDish(false)
        }
    }

    const deleteDish = async (id: string) => {
        if (!window.confirm('Are you sure you want to delete this dish?')) return

        try {
            await api(`/dishes/${encodeURIComponent(id)}`, token, {
                method: 'DELETE',
            })

            setNotice('Dish deleted successfully')
            await loadSection('dishes')
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Dish delete failed')
        }
    }

    const toggleDishAvailability = async (dish: any) => {
        try {
            await api(`/dishes/${encodeURIComponent(dish._id)}`, token, {
                method: 'PATCH',
                body: JSON.stringify({ isAvailable: !dish.isAvailable }),
            })

            setNotice('Dish availability updated')
            await loadSection('dishes')
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Availability update failed')
        }
    }
    const updateOrder = async (id: string, status: string) => {
        try {
            await api(`/orders/${encodeURIComponent(id)}/status`, token, {
                method: 'PATCH',
                body: JSON.stringify({ status }),
            })
            setNotice('Order status updated')
            await loadSection('orders')
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not update order')
        }
    }

    const updateUser = async (id: string, role: string) => {
        try {
            await api(`/users/${encodeURIComponent(id)}/role`, token, {
                method: 'PATCH',
                body: JSON.stringify({ role }),
            })
            setNotice('User role updated')
            await loadSection('users')
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not update user')
        }
    }

    const toggleUser = async (id: string, isActive: boolean) => {
        try {
            await api(`/users/${encodeURIComponent(id)}/active`, token, {
                method: 'PATCH',
                body: JSON.stringify({ isActive }),
            })
            setNotice('User account updated')
            await loadSection('users')
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not update account')
        }
    }

    const money = (value: number) =>
        `₹${Number(value || 0).toLocaleString('en-IN')}`

    const cardStyle: React.CSSProperties = {
        background: '#fff',
        border: '1px solid #e8e9e2',
        borderRadius: 14,
        padding: 22,
    }

    const tableStyle: React.CSSProperties = {
        width: '100%',
        borderCollapse: 'collapse',
        textAlign: 'left',
    }

    const cellStyle: React.CSSProperties = {
        padding: '14px 12px',
        borderBottom: '1px solid #eeeeea',
        fontSize: 13,
    }

    return (
        <div style={{
            minHeight: '100vh',
            display: 'flex',
            background: '#f5f6f0',
            color: '#202b23',
            fontFamily: 'Inter, Arial, sans-serif',
        }}>
            <aside style={{
                width: 245,
                background: '#173b2b',
                color: '#fff',
                padding: 22,
                display: 'flex',
                flexDirection: 'column',
                flexShrink: 0,
            }}>
                <h2 style={{ margin: '8px 0 6px', fontSize: 23 }}>
                    twiggy<span style={{ color: '#b7d8a6' }}>genie</span>
                </h2>
                <p style={{ color: '#b8c9bd', fontSize: 11, marginBottom: 35 }}>
                    ADMINISTRATION PANEL
                </p>

                {menuItems.map(item => {
                    const Icon = item.icon
                    return (
                        <button
                            key={item.id}
                            onClick={() => loadSection(item.id)}
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 12,
                                padding: '13px 14px',
                                marginBottom: 7,
                                border: 0,
                                borderRadius: 9,
                                cursor: 'pointer',
                                textAlign: 'left',
                                color: '#fff',
                                background: activeTab === item.id ? '#315b43' : 'transparent',
                            }}
                        >
                            <Icon size={18} /> {item.label}
                        </button>
                    )
                })}

                <div style={{ marginTop: 'auto' }}>
                    <div style={{
                        borderTop: '1px solid #496454',
                        paddingTop: 18,
                        marginBottom: 15,
                    }}>
                        <strong>{user.name || 'Admin'}</strong>
                        <p style={{ fontSize: 11, color: '#b8c9bd' }}>{user.role}</p>
                    </div>
                    <button
                        onClick={onLogout}
                        style={{
                            width: '100%',
                            padding: 12,
                            border: '1px solid #688170',
                            borderRadius: 9,
                            background: 'transparent',
                            color: '#fff',
                            cursor: 'pointer',
                            display: 'flex',
                            gap: 10,
                            alignItems: 'center',
                        }}
                    >
                        <LogOut size={17} /> Sign out
                    </button>
                </div>
            </aside>

            <main style={{ flex: 1, padding: '30px 35px', minWidth: 0 }}>
                <header style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 15,
                    marginBottom: 30,
                }}>
                    <div>
                        <p style={{ color: '#738176', fontSize: 11, letterSpacing: 2 }}>
                            TWIGGY GENIE / ADMIN
                        </p>
                        <h1 style={{ fontSize: 27, margin: '8px 0' }}>
                            {menuItems.find(x => x.id === activeTab)?.label}
                        </h1>
                        <p style={{ color: '#758077', fontSize: 13 }}>
                            Manage your Twiggy Genie platform.
                        </p>
                    </div>
                    <button
                        onClick={() => loadSection(activeTab)}
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            padding: '11px 15px',
                            border: '1px solid #dce1d8',
                            background: '#fff',
                            borderRadius: 9,
                            cursor: 'pointer',
                        }}
                    >
                        <RefreshCw size={16} /> Refresh
                    </button>
                </header>

                {error && <p style={{ color: '#b42318' }}>{error}</p>}
                {notice && (
                    <p style={{ color: '#237044' }} onClick={() => setNotice('')}>
                        {notice} ×
                    </p>
                )}

                {loading && <p>Loading data...</p>}

                {activeTab === 'dashboard' && stats && (
                    <>
                        <div style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                            gap: 16,
                        }}>
                            {[
                                ['Total Users', stats.users, 'Registered accounts'],
                                ['Restaurants', stats.restaurants, 'Available restaurants'],
                                ['Total Dishes', stats.dishes, 'Menu items'],
                                ['Total Orders', stats.orders, 'Customer orders'],
                                ['Revenue', money(stats.revenue), 'Non-cancelled orders'],
                            ].map(([label, value, description]) => (
                                <div key={String(label)} style={cardStyle}>
                                    <p style={{ color: '#748077', fontSize: 13 }}>{label}</p>
                                    <h2 style={{ fontSize: 29, margin: '12px 0' }}>{value}</h2>
                                    <small style={{ color: '#89948b' }}>{description}</small>
                                </div>
                            ))}
                        </div>

                        <div style={{ ...cardStyle, marginTop: 22 }}>
                            <ShieldCheck size={25} color="#28734b" />
                            <h3>Admin control centre</h3>
                            <p style={{ color: '#748077', fontSize: 14 }}>
                                Your admin account is authenticated and connected to the live database.
                                Use the sidebar to manage platform data.
                            </p>
                        </div>
                    </>
                )}


                {activeTab === 'restaurants' && (
                    <div style={cardStyle}>
                        <div style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            marginBottom: 20,
                            flexWrap: 'wrap',
                            gap: 12,
                        }}>
                            <h3>Restaurants ({restaurants.length})</h3>
                            <button onClick={openAddRestaurant} style={{
                                background: '#28734b', color: 'white', border: 0,
                                padding: '11px 18px', borderRadius: 8, cursor: 'pointer',
                            }}>
                                + Add Restaurant
                            </button>
                        </div>

                        {showRestaurantForm && (
                            <div style={{
                                padding: 20, border: '1px solid #dce3dc',
                                borderRadius: 10, marginBottom: 24,
                            }}>
                                <h3>{editingRestaurant ? 'Edit Restaurant' : 'Add Restaurant'}</h3>

                                <div style={{
                                    display: 'grid',
                                    gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                                    gap: 14,
                                }}>
                                    {([
                                        ['id', 'Restaurant ID', 'text'],
                                        ['name', 'Restaurant Name', 'text'],
                                        ['city', 'City', 'text'],
                                        ['cuisine', 'Cuisine', 'text'],
                                        ['description', 'Description', 'text'],
                                        ['lat', 'Latitude', 'number'],
                                        ['lng', 'Longitude', 'number'],
                                        ['rating', 'Rating (0-5)', 'number'],
                                        ['openHours', 'Open Hours (09:00-23:00)', 'text'],
                                        ['priceBand', 'Price Band (1-4)', 'number'],
                                    ] as const).map(([key, label, type]) => (
                                        <label key={key} style={{ display: 'grid', gap: 6 }}>
                                            <span style={{ fontSize: 13, color: '#526157' }}>{label}</span>
                                            <input
                                                type={type}
                                                value={restaurantForm[key]}
                                                disabled={key === 'id' && !!editingRestaurant}
                                                step={key === 'lat' || key === 'lng' || key === 'rating' ? 'any' : '1'}
                                                onChange={e => setRestaurantForm(prev => ({
                                                    ...prev,
                                                    [key]: type === 'number' ? Number(e.target.value) : e.target.value,
                                                }))}
                                                style={{
                                                    padding: 10, border: '1px solid #ccd5cc',
                                                    borderRadius: 6, width: '100%', boxSizing: 'border-box',
                                                }}
                                            />
                                        </label>
                                    ))}

                                    <label style={{ display: 'grid', gap: 6 }}>
                                        <span style={{ fontSize: 13, color: '#526157' }}>Restaurant Open?</span>
                                        <select
                                            value={String(restaurantForm.isOpen)}
                                            onChange={e => setRestaurantForm(prev => ({
                                                ...prev, isOpen: e.target.value === 'true',
                                            }))}
                                            style={{ padding: 10, borderRadius: 6 }}
                                        >
                                            <option value="true">Open</option>
                                            <option value="false">Closed</option>
                                        </select>
                                    </label>
                                </div>

                                <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
                                    <button
                                        onClick={saveRestaurant}
                                        disabled={savingRestaurant}
                                        style={{
                                            background: '#28734b', color: 'white', border: 0,
                                            padding: '11px 20px', borderRadius: 7, cursor: 'pointer',
                                        }}
                                    >
                                        {savingRestaurant ? 'Saving...' : 'Save Restaurant'}
                                    </button>
                                    <button
                                        onClick={() => setShowRestaurantForm(false)}
                                        style={{
                                            padding: '11px 20px', border: '1px solid #ccd5cc',
                                            borderRadius: 7, cursor: 'pointer',
                                        }}
                                    >
                                        Cancel
                                    </button>
                                </div>
                            </div>
                        )}

                        <div style={{ overflowX: 'auto' }}>
                            <table style={tableStyle}>
                                <thead>
                                    <tr>
                                        {['Name', 'City', 'Cuisine', 'Rating', 'Open', 'Actions'].map(x => (
                                            <th key={x} style={cellStyle}>{x}</th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {restaurants.map(r => (
                                        <tr key={r._id}>
                                            <td style={cellStyle}>{r.name}</td>
                                            <td style={cellStyle}>{r.city}</td>
                                            <td style={cellStyle}>{r.cuisine}</td>
                                            <td style={cellStyle}>{r.rating}</td>
                                            <td style={cellStyle}>{r.isOpen ? 'Yes' : 'No'}</td>
                                            <td style={cellStyle}>
                                                <div style={{ display: 'flex', gap: 8 }}>
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            console.log('Editing restaurant:', r)
                                                            openEditRestaurant(r)
                                                        }}
                                                    >
                                                        Edit
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => deleteRestaurant(r._id)}
                                                        style={{ color: '#b42318' }}
                                                    >
                                                        Delete
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}


               
{activeTab === 'dishes' && (
  <div style={cardStyle}>
    <div style={{
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: 12,
      marginBottom: 20,
      flexWrap: 'wrap',
    }}>
      <h3>Dishes ({dishes.length})</h3>
      <button type="button" onClick={openAddDish} style={{
        background: '#28734b',
        color: 'white',
        border: 0,
        padding: '11px 18px',
        borderRadius: 8,
        cursor: 'pointer',
      }}>
        + Add Dish
      </button>
    </div>

    {showDishForm && (
      <div style={{
        padding: 20,
        border: '1px solid #dce3dc',
        borderRadius: 10,
        marginBottom: 24,
      }}>
        <h3>{editingDish ? 'Edit Dish' : 'Add Dish'}</h3>

        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: 14,
        }}>
          {([
            ['id', 'Dish ID', 'text'],
            ['restaurantId', 'Restaurant ID', 'text'],
            ['name', 'Dish Name', 'text'],
            ['price', 'Price', 'number'],
            ['preparationTime', 'Preparation Time (minutes)', 'number'],
            ['rating', 'Rating (0-5)', 'number'],
            ['spiceLevel', 'Spice Level (0-5)', 'number'],
          ] as const).map(([key, label, type]) => (
            <label key={key} style={{ display: 'grid', gap: 6 }}>
              <span style={{ fontSize: 13, color: '#526157' }}>{label}</span>
              <input
                type={type}
                value={dishForm[key]}
                disabled={key === 'id' && !!editingDish}
                step={type === 'number' ? 'any' : undefined}
                onChange={e => setDishForm(prev => ({
                  ...prev,
                  [key]: type === 'number'
                    ? Number(e.target.value)
                    : e.target.value,
                }))}
                style={{
                  padding: 10,
                  border: '1px solid #ccd5cc',
                  borderRadius: 6,
                  width: '100%',
                  boxSizing: 'border-box',
                }}
              />
            </label>
          ))}

          <label style={{ display: 'grid', gap: 6 }}>
            <span style={{ fontSize: 13, color: '#526157' }}>Diet</span>
            <select
              value={dishForm.diet}
              onChange={e => setDishForm(prev => ({
                ...prev,
                diet: e.target.value as 'veg' | 'egg' | 'nonveg',
              }))}
              style={{ padding: 10, borderRadius: 6 }}
            >
              <option value="veg">Vegetarian</option>
              <option value="egg">Egg</option>
              <option value="nonveg">Non-vegetarian</option>
            </select>
          </label>

          <label style={{ display: 'grid', gap: 6 }}>
            <span style={{ fontSize: 13, color: '#526157' }}>Allergens (comma separated)</span>
            <input
              value={dishForm.allergens}
              placeholder="Peanuts, Dairy, Gluten"
              onChange={e => setDishForm(prev => ({
                ...prev,
                allergens: e.target.value,
              }))}
              style={{ padding: 10, borderRadius: 6 }}
            />
          </label>

          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input
              type="checkbox"
              checked={dishForm.isJainFriendly}
              onChange={e => setDishForm(prev => ({
                ...prev,
                isJainFriendly: e.target.checked,
              }))}
            />
            Jain Friendly
          </label>

          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input
              type="checkbox"
              checked={dishForm.isAvailable}
              onChange={e => setDishForm(prev => ({
                ...prev,
                isAvailable: e.target.checked,
              }))}
            />
            Available
          </label>
        </div>

        <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
          <button
            type="button"
            onClick={saveDish}
            disabled={savingDish}
            style={{
              background: '#28734b',
              color: 'white',
              border: 0,
              padding: '11px 20px',
              borderRadius: 7,
              cursor: 'pointer',
            }}
          >
            {savingDish ? 'Saving...' : 'Save Dish'}
          </button>

          <button
            type="button"
            onClick={() => setShowDishForm(false)}
            style={{ padding: '11px 20px', borderRadius: 7 }}
          >
            Cancel
          </button>
        </div>
      </div>
    )}

    <div style={{ overflowX: 'auto' }}>
      <table style={tableStyle}>
        <thead>
          <tr>
            {['Name', 'Restaurant ID', 'Diet', 'Price', 'Available', 'Actions'].map(x => (
              <th key={x} style={cellStyle}>{x}</th>
            ))}
          </tr>
        </thead>

        <tbody>
          {dishes.map(d => (
            <tr key={d._id}>
              <td style={cellStyle}>{d.name}</td>
              <td style={cellStyle}>{d.restaurantId}</td>
              <td style={cellStyle}>{d.diet}</td>
              <td style={cellStyle}>{money(d.price)}</td>
              <td style={cellStyle}>
                <button
                  type="button"
                  onClick={() => toggleDishAvailability(d)}
                >
                  {d.isAvailable ? 'Available' : 'Unavailable'}
                </button>
              </td>
              <td style={cellStyle}>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" onClick={() => openEditDish(d)}>
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteDish(d._id)}
                    style={{ color: '#b42318' }}
                  >
                    Delete
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </div>
)}


                {activeTab === 'orders' && (
                    <div style={cardStyle}>
                        <h3>Orders ({orders.length})</h3>
                        <div style={{ overflowX: 'auto' }}>
                            <table style={tableStyle}>
                                <thead><tr>
                                    {['Order ID', 'User ID', 'Total', 'Status', 'Update status'].map(x =>
                                        <th key={x} style={cellStyle}>{x}</th>
                                    )}
                                </tr></thead>
                                <tbody>
                                    {orders.map(o => (
                                        <tr key={o._id}>
                                            <td style={cellStyle}>{o._id}</td>
                                            <td style={cellStyle}>{o.userId}</td>
                                            <td style={cellStyle}>{money(o.total)}</td>
                                            <td style={cellStyle}>{o.status}</td>
                                            <td style={cellStyle}>
                                                <select
                                                    value={o.status}
                                                    onChange={e => updateOrder(o._id, e.target.value)}
                                                >
                                                    {[o.status, 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED']
                                                        .filter((v, i, a) => a.indexOf(v) === i)
                                                        .map(s => <option key={s}>{s}</option>)}
                                                </select>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {activeTab === 'users' && (
                    <div style={cardStyle}>
                        <h3>Users ({users.length})</h3>
                        <div style={{ overflowX: 'auto' }}>
                            <table style={tableStyle}>
                                <thead><tr>
                                    {['Name', 'Email', 'City', 'Role', 'Active'].map(x =>
                                        <th key={x} style={cellStyle}>{x}</th>
                                    )}
                                </tr></thead>
                                <tbody>
                                    {users.map(u => (
                                        <tr key={u._id}>
                                            <td style={cellStyle}>{u.name}</td>
                                            <td style={cellStyle}>{u.email}</td>
                                            <td style={cellStyle}>{u.city}</td>
                                            <td style={cellStyle}>
                                                {user.role === 'SUPER_ADMIN' ? (
                                                    <select
                                                        value={u.role}
                                                        onChange={e => updateUser(u._id, e.target.value)}
                                                    >
                                                        <option value="USER">USER</option>
                                                        <option value="ADMIN">ADMIN</option>
                                                        <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                                                    </select>
                                                ) : u.role}
                                            </td>
                                            <td style={cellStyle}>
                                                {user.role === 'SUPER_ADMIN' ? (
                                                    <input
                                                        type="checkbox"
                                                        checked={Boolean(u.isActive)}
                                                        onChange={e => toggleUser(u._id, e.target.checked)}
                                                    />
                                                ) : (u.isActive ? 'Active' : 'Inactive')}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}
            </main>
        </div>
    )
}

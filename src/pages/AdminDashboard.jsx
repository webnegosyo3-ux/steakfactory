import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../supabaseClient';
import { safeSetCache } from '../storageCache';
import { uploadImage } from '../imageUpload';
import {
    LayoutDashboard,
    LogOut,
    Save,
    Plus,
    Trash2,
    Edit2,
    Package,
    Settings,
    Image as ImageIcon,
    X,
    List,
    CreditCard,
    ShoppingBag,
    Copy,
    Clock,
    MapPin,
    Phone,
    Printer,
    FileText,
    Camera,
    Utensils,
    Truck,
    Check,
    AlertTriangle,
    Bell,
    Minus,
    ExternalLink,
    BarChart2,
    TrendingUp,
    DollarSign,
    Activity,
    Users,
    Eye
} from 'lucide-react';
import { categories as initialCategories, menuItems as initialItems } from '../data/MenuData';

/* ── New-order ringtone (synthesized with the Web Audio API, no asset file) ── */
let orderAudioCtx = null;
const getAudioContext = () => {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!orderAudioCtx) orderAudioCtx = new Ctx();
    return orderAudioCtx;
};

const playOrderRingtone = () => {
    try {
        const ctx = getAudioContext();
        if (!ctx) return;
        if (ctx.state === 'suspended') ctx.resume();
        const now = ctx.currentTime;
        // "Ding-dong" chime played twice.
        const notes = [
            { t: 0.0, freq: 880 },
            { t: 0.28, freq: 660 },
            { t: 0.72, freq: 880 },
            { t: 1.0, freq: 660 },
        ];
        notes.forEach(({ t, freq }) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.value = freq;
            gain.gain.setValueAtTime(0.0001, now + t);
            gain.gain.linearRampToValueAtTime(0.7, now + t + 0.03);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + t + 0.32);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now + t);
            osc.stop(now + t + 0.34);
        });
    } catch (err) {
        console.error('Ringtone playback failed:', err);
    }
};

/* ── Steak Factory store details (used when the DB row is missing/blank) ── */
const STEAK_FACTORY_DEFAULTS = {
    manual_status: 'auto',
    open_time: '08:00',
    close_time: '23:00',
    store_name: 'Steak Factory',
    address: 'Caltex Road, Banaba South, Batangas City',
    contact: '09947246294 / 09949314800',
    logo_url: '/logo.png',
    banner_images: []
};

/* ── A product's "category" is just its order type ──
   These two fixed rows live in the categories table so `category_id` keeps working. */
const RETAIL_CATEGORY_NAME = 'Order Retail';
const WHOLESALE_CATEGORY_NAME = 'Order Wholesale';

const AdminDashboard = () => {
    const navigate = useNavigate();
    const [activeTab, setActiveTab] = useState('orders'); // categories, orders, orderTypes, payment, settings
    
    // Safe tab switching with validation
    const switchTab = (tabName) => {
        const validTabs = ['menu', 'orders', 'orderTypes', 'payment', 'settings', 'analytics'];
        if (validTabs.includes(tabName)) {
            setActiveTab(tabName);
            console.log(`Switched to tab: ${tabName}`);
        } else {
            console.error(`Invalid tab: ${tabName}`);
            showMessage(`Error: Invalid tab "${tabName}"`);
        }
    };
    const [message, setMessage] = useState('');

    // --- STATE MANAGEMENT ---
    const isUUID = (str) => Boolean(str && typeof str === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str));

    // Units are stored inconsistently (e.g. "/kg" vs "kg"). Always render with a single leading slash.
    const formatUnit = (unit) => {
        const u = String(unit || 'kg').trim();
        return u.startsWith('/') ? u : `/${u}`;
    };

    // Explains why a menu change didn't reach the database (and so won't show on the website).
    // An update blocked by row-level security matches zero rows, which .single() reports as PGRST116.
    const describeSaveError = (err) => {
        if (err?.code === 'PGRST116' || err?.code === '42501' || /row-level security|permission denied/i.test(err?.message || '')) {
            return localStorage.getItem('admin_test_user') === 'true'
                ? 'the database refused the change. You are logged in with the offline test account - log out and sign in with your real Supabase admin account.'
                : 'the database refused the change (check the Supabase row-level security policies).';
        }
        return err?.message || 'database connection issue';
    };

    const normalizeItem = (item) => ({
        ...item,
        category_id: item.category_id || item.categoryId || '',
        low_stock_threshold: item.low_stock_threshold ?? item.lowStockThreshold ?? 5,
        min_order_note: item.min_order_note || item.minOrderNote || '',
    });

    const [items, setItems] = useState(() => {
        const saved = localStorage.getItem('menuItems');
        const raw = saved ? JSON.parse(saved) : initialItems;
        return Array.isArray(raw) ? raw.map(normalizeItem) : raw;
    });

    const [categories, setCategories] = useState(() => {
        const saved = localStorage.getItem('categories');
        const rawCats = saved ? JSON.parse(saved) : initialCategories;
        const unique = [];
        const seen = new Set();
        for (const cat of rawCats) {
            const key = (cat.id || cat.name || '').toLowerCase().trim();
            if (!seen.has(key)) {
                seen.add(key);
                unique.push(cat);
            }
        }
        return unique;
    });

    const [orders, setOrders] = useState(() => {
        const saved = localStorage.getItem('orders');
        return saved ? JSON.parse(saved) : [];
    });

    // Order ids already loaded/notified — used to ring only for genuinely new orders.
    const seenOrderIdsRef = React.useRef(null);

    const [_orderTypes, setOrderTypes] = useState(() => {
        const saved = localStorage.getItem('orderTypes');
        return saved ? JSON.parse(saved) : [
            { id: 'pickup', name: 'Pickup' },
            { id: 'delivery', name: 'Delivery' }
        ];
    });

    const DEFAULT_DELIVERY_LOCATIONS = [
        { id: 'loc_1', name: 'Poblacion', charge: 35 },
        { id: 'loc_2', name: 'San Antonio', charge: 35 },
        { id: 'loc_3', name: 'Mangorocoro', charge: 35 },
        { id: 'loc_4', name: 'Progreso', charge: 35 },
        { id: 'loc_5', name: 'Pili', charge: 35 },
        { id: 'loc_6', name: 'Lanjagan', charge: 35 },
        { id: 'loc_7', name: 'Taguhangin', charge: 35 },
        { id: 'loc_8', name: 'Bugtong Bukid', charge: 35 },
        { id: 'loc_9', name: 'Brgy. Rojas', charge: 35 },
        { id: 'loc_10', name: 'Pinantan Elizalde', charge: 35 },
        { id: 'loc_11', name: 'Puente Bunglas', charge: 35 },
        { id: 'loc_12', name: 'Bat-os', charge: 35 },
        { id: 'loc_13', name: 'Malayu-an', charge: 40 },
        { id: 'loc_14', name: 'Barrido', charge: 40 },
        { id: 'loc_15', name: 'Culasi', charge: 45 },
        { id: 'loc_16', name: 'Luca', charge: 45 },
        { id: 'loc_17', name: 'Bay-ang', charge: 50 }
    ];

    const [deliveryLocations, setDeliveryLocations] = useState(() => {
        const saved = localStorage.getItem('deliveryLocations');
        if (saved) {
            try {
                const list = JSON.parse(saved);
                return Array.isArray(list) ? list.filter(l => l.id !== '__free_shipping__') : DEFAULT_DELIVERY_LOCATIONS;
            } catch { /* ignore parse error */ }
        }
        return DEFAULT_DELIVERY_LOCATIONS;
    });

    const DEFAULT_FREE_SHIPPING = {
        enabled: true,
        note: 'FREE DELIVERY around Metro Manila',
        minAmount: 0
    };
    const [freeShipping, setFreeShipping] = useState(() => {
        try {
            const saved = localStorage.getItem('freeShippingConfig');
            return saved ? { ...DEFAULT_FREE_SHIPPING, ...JSON.parse(saved) } : DEFAULT_FREE_SHIPPING;
        } catch {
            return DEFAULT_FREE_SHIPPING;
        }
    });

    const [paymentSettings, setPaymentSettings] = useState(() => {
        const saved = localStorage.getItem('paymentSettings');
        if (saved) {
            const parsed = JSON.parse(saved);
            if (Array.isArray(parsed) && parsed.length > 0) {
                // Normalize camelCase keys from old cached data + deduplicate
                const unique = [];
                const seen = new Set();
                for (const item of parsed) {
                    const key = (item.name || item.id || '').toLowerCase().trim();
                    if (!seen.has(key)) {
                        seen.add(key);
                        unique.push({
                            ...item,
                            account_number: item.account_number || item.accountNumber || '',
                            account_name: item.account_name || item.accountName || '',
                        });
                    }
                }
                return unique;
            }
        }
        return [
            { id: 'gcash', name: 'GCash', account_number: '09947246294', account_name: 'Steak Factory', qr_url: 'https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=GCash%3A%2009947246294%20(Steak%20Factory)', is_active: true },
            { id: 'cod', name: 'Cash on Delivery', account_number: 'N/A', account_name: 'Cash Payment', is_active: true },
            { id: 'maya', name: 'PayMaya', account_number: '09947246294', account_name: 'Steak Factory', qr_url: 'https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=PayMaya%3A%2009947246294%20(Steak%20Factory)', is_active: true }
        ];
    });

    const [storeSettings, setStoreSettings] = useState(() => {
        const saved = localStorage.getItem('storeSettings');
        return saved ? { ...STEAK_FACTORY_DEFAULTS, ...JSON.parse(saved) } : { ...STEAK_FACTORY_DEFAULTS };
    });

    // --- FETCH DATA FROM SUPABASE ---
    useEffect(() => {
        const fetchAdminData = async () => {
            try {
                // Clear old localStorage categories if they have string IDs to force reload with UUIDs
                const savedCategories = localStorage.getItem('categories');
                if (savedCategories) {
                    try {
                        const parsed = JSON.parse(savedCategories);
                        if (Array.isArray(parsed) && parsed.length > 0) {
                            // Check if any category has a non-UUID ID
                            const hasStringIds = parsed.some(cat => cat.id && !isUUID(cat.id));
                            if (hasStringIds) {
                                console.log('Found old string-based category IDs, clearing localStorage to reload with UUIDs');
                                localStorage.removeItem('categories');
                                localStorage.removeItem('menuItems'); // Also clear menu items as they reference categories
                            }
                        }
                    } catch (e) {
                        console.warn('Error parsing saved categories, clearing localStorage');
                        localStorage.removeItem('categories');
                    }
                }

                let catData = (await supabase.from('categories').select('*').order('sort_order', { ascending: true })).data;
                if (!catData || catData.length === 0) {
                    // No categories in database, use fallback from MenuData.js with UUIDs
                    console.log('No categories in database, using MenuData.js fallback with UUIDs');
                    catData = initialCategories;
                }

                // The product editor offers only two order types, so make sure those rows exist.
                const missingOrderTypes = [
                    { name: RETAIL_CATEGORY_NAME, sort_order: 1 },
                    { name: WHOLESALE_CATEGORY_NAME, sort_order: 2 },
                ].filter(o => !catData.some(c => c.name === o.name));
                if (missingOrderTypes.length > 0) {
                    const { data: created, error: createErr } = await supabase
                        .from('categories').insert(missingOrderTypes).select();
                    if (createErr) console.warn('Could not create order type categories:', createErr.message);
                    else catData = [...catData, ...created];
                }

                setCategories(catData);
                localStorage.setItem('categories', JSON.stringify(catData));

                const { data: itemData } = await supabase.from('menu_items').select('*').order('sort_order', { ascending: true });
                if (itemData && itemData.length > 0) {
                    setItems(itemData.map(normalizeItem));
                } else {
                    // No items in database, use fallback from MenuData.js with UUID category references
                    console.log('No menu items in database, using MenuData.js fallback with UUID category references');
                    setItems(initialItems.map(normalizeItem));
                    safeSetCache('menuItems', initialItems.map(normalizeItem));
                }

                const { data: payData } = await supabase.from('payment_settings').select('*');
                if (payData && payData.length > 0) {
                    // Deduplicate fetched payment methods by name or id
                    const uniquePay = [];
                    const seen = new Set();
                    for (const p of payData) {
                        const key = (p.name || p.id || '').toLowerCase().trim();
                        if (!seen.has(key)) {
                            seen.add(key);
                            uniquePay.push(p);
                        }
                    }
                    setPaymentSettings(uniquePay);
                    localStorage.setItem('paymentSettings', JSON.stringify(uniquePay));
                }

                const { data: locData } = await supabase.from('delivery_locations').select('*');
                if (locData && locData.length > 0) {
                    const freeRow = locData.find(l => l.id === '__free_shipping__');
                    if (freeRow) {
                        try {
                            const parsed = JSON.parse(freeRow.name);
                            const cfg = { ...DEFAULT_FREE_SHIPPING, ...parsed, minAmount: Number(freeRow.charge ?? parsed.minAmount ?? 0) };
                            setFreeShipping(cfg);
                            localStorage.setItem('freeShippingConfig', JSON.stringify(cfg));
                        } catch { /* ignore malformed config */ }
                    }
                    const regularLocs = locData.filter(l => l.id !== '__free_shipping__');
                    if (regularLocs.length > 0) {
                        setDeliveryLocations(regularLocs);
                        localStorage.setItem('deliveryLocations', JSON.stringify(regularLocs));
                    }
                }

                const { data: typeData } = await supabase.from('order_types').select('*');
                if (typeData && typeData.length > 0) {
                    setOrderTypes(typeData);
                    localStorage.setItem('orderTypes', JSON.stringify(typeData));
                }

                const { data: storeData } = await supabase.from('store_settings').select('*').order('updated_at', { ascending: false }).limit(1).maybeSingle();
                if (storeData) setStoreSettings(prev => {
                    const merged = { ...prev, ...storeData };
                    // Blank/missing columns keep the Steak Factory defaults instead of showing empty fields.
                    Object.keys(prev).forEach(k => { if (merged[k] === '' || merged[k] == null) merged[k] = prev[k]; });
                    return merged;
                });

                const { data: orderData } = await supabase.from('orders').select('*').order('timestamp', { ascending: false });
                if (orderData && orderData.length > 0) {
                    setOrders(orderData);
                    localStorage.setItem('orders', JSON.stringify(orderData));
                }
                // Baseline for the new-order alert: everything currently loaded is already "seen".
                seenOrderIdsRef.current = new Set((orderData || []).map(o => o.id));
            } catch (err) {
                console.error('Error fetching admin data:', err);
            }
        };
        fetchAdminData();
    }, []);

    const showMessage = (msg) => {
        setMessage(msg);
        setTimeout(() => setMessage(''), 3500);
    };

    // New-order alarm: rings repeatedly (every 3.5s) until the admin stops it.
    const ringtoneTimerRef = React.useRef(null);
    const [orderAlarm, setOrderAlarm] = useState(false);
    const stopOrderAlarm = () => {
        if (ringtoneTimerRef.current) {
            clearInterval(ringtoneTimerRef.current);
            ringtoneTimerRef.current = null;
        }
        setOrderAlarm(false);
    };
    const startOrderAlarm = () => {
        playOrderRingtone();
        setOrderAlarm(true);
        if (ringtoneTimerRef.current) clearInterval(ringtoneTimerRef.current);
        ringtoneTimerRef.current = setInterval(playOrderRingtone, 3500);
    };

    // Ring the bell and surface a banner whenever a new order comes in.
    // Realtime push is primary; a light poll covers setups where the "orders"
    // table isn't in the supabase_realtime publication yet.
    useEffect(() => {
        const processIncoming = (rows) => {
            const seen = seenOrderIdsRef.current;
            if (!seen) return; // wait for the initial load to establish the baseline
            const fresh = (rows || []).filter(r => r && r.id && !seen.has(r.id));
            if (fresh.length === 0) return;
            fresh.forEach(r => seen.add(r.id));
            startOrderAlarm();
            showMessage(fresh.length === 1 ? 'New order received!' : `${fresh.length} new orders received!`);
            setOrders(prev => {
                const merged = [...fresh, ...prev.filter(p => !fresh.some(f => f.id === p.id))];
                localStorage.setItem('orders', JSON.stringify(merged));
                return merged;
            });
            // Let the Analytics tab refresh its numbers without a manual tab switch.
            window.dispatchEvent(new Event('orders_updated'));
        };

        // Browsers block audio until the user interacts with the page — unlock on first gesture.
        const unlockAudio = () => {
            try {
                const ctx = getAudioContext();
                if (ctx && ctx.state === 'suspended') ctx.resume();
            } catch { /* ignore */ }
            window.removeEventListener('pointerdown', unlockAudio);
            window.removeEventListener('keydown', unlockAudio);
        };
        window.addEventListener('pointerdown', unlockAudio);
        window.addEventListener('keydown', unlockAudio);

        const channel = supabase
            .channel('admin-orders')
            .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'orders' }, (payload) => processIncoming([payload.new]))
            .subscribe();

        const pollTimer = setInterval(async () => {
            const { data } = await supabase.from('orders').select('*').order('timestamp', { ascending: false }).limit(10);
            processIncoming(data);
        }, 20000);

        return () => {
            clearInterval(pollTimer);
            if (ringtoneTimerRef.current) clearInterval(ringtoneTimerRef.current);
            supabase.removeChannel(channel);
            window.removeEventListener('pointerdown', unlockAudio);
            window.removeEventListener('keydown', unlockAudio);
        };
    }, []);

    // Writes to the single most recent store_settings row (reads pick the newest by updated_at),
    // inserting only when the table is empty. Throws on failure so callers can report it.
    const persistStoreSettings = async (changes) => {
        const payload = { ...changes, updated_at: new Date().toISOString() };
        // Look up the row id fresh: a cached id in localStorage may be stale or from another project.
        const { data: latest, error: lookupError } = await supabase.from('store_settings').select('id').order('updated_at', { ascending: false }).limit(1).maybeSingle();
        if (lookupError) throw lookupError;
        const id = latest?.id;
        const { data, error } = id
            ? await supabase.from('store_settings').update(payload).eq('id', id).select().single()
            : await supabase.from('store_settings').insert([payload]).select().single();
        if (error) throw error;
        setStoreSettings(data);
        safeSetCache('storeSettings', data);
        return data;
    };

    const handleLogout = async () => {
        try {
            localStorage.removeItem('admin_bypass');
            localStorage.removeItem('admin_test_user');
            localStorage.removeItem('admin_test_email');
            await supabase.auth.signOut();
            console.log('Admin logged out successfully');
            navigate('/admin');
        } catch (error) {
            console.error('Logout error:', error);
            // Force redirect even if signOut fails
            navigate('/admin');
        }
    };

    const getItemBoxes = (item) => {
        if (!item) return [];
        const totalStock = parseFloat(item.stock) || 0;
        const isOutOfStock = Boolean(item.out_of_stock || totalStock <= 0);

        if (Array.isArray(item.boxes) && item.boxes.length > 0) {
            return item.boxes.map(b => ({
                ...b,
                disabled: isOutOfStock || Boolean(b.disabled || b.ordered) || (b.weight && b.weight > totalStock)
            }));
        }

        if (Array.isArray(item.variations) && item.variations.length > 0) {
            const hasBoxes = item.variations.some(v => v.weight || (v.name && (v.name.toLowerCase().includes('box') || v.name.toLowerCase().includes('slab') || v.name.toLowerCase().includes('sack') || v.name.toLowerCase().includes('pack'))));
            if (hasBoxes) {
                return item.variations.map((v, idx) => {
                    const wt = v.weight || parseFloat(v.name.replace(/[^0-9.]/g, '')) || 25;
                    return {
                        id: v.id || `box-${idx + 1}`,
                        name: v.name,
                        weight: wt,
                        disabled: isOutOfStock || Boolean(v.disabled || v.ordered) || wt > totalStock
                    };
                });
            }
        }

        if (totalStock > 0 && !isOutOfStock) {
            const unitName = (item.unit || 'kg').toLowerCase();
            const prefix = (unitName === 'slab') ? 'Slab' : (unitName === 'sack') ? 'Sack' : (unitName === 'pack') ? 'Pack' : 'Box';

            if (unitName === 'sack' || unitName === 'pack') {
                // Maximum 6 boxes for sack/pack items
                return Array.from({ length: 6 }, (_, i) => ({
                    id: `box-${i + 1}`,
                    name: `${prefix} ${i + 1}`,
                    weight: 25,
                    disabled: 25 > totalStock
                }));
            }

            // Divide total stock into maximum 6 boxes
            const numBoxes = Math.min(6, Math.ceil(totalStock / 10)); // At least 10kg per box, max 6 boxes
            const boxes = [];
            let remainingStock = totalStock;
            const baseWeight = Number((totalStock / numBoxes).toFixed(3));
            
            for (let i = 0; i < numBoxes; i++) {
                const isLastBox = i === numBoxes - 1;
                // Last box gets all remaining stock to avoid rounding errors
                const weight = isLastBox ? Number(remainingStock.toFixed(3)) : baseWeight;
                
                if (weight > 0) {
                    boxes.push({
                        id: `box-${i + 1}`,
                        name: `${prefix} ${i + 1}`,
                        weight: weight,
                        disabled: weight <= 0 || weight > totalStock
                    });
                    remainingStock = Number((remainingStock - weight).toFixed(3));
                }
            }
            
            return boxes.filter(b => b.weight > 0);
        }
        return [];
    };

    // 
    // COMPONENT 1: MENU MANAGER (PRODUCT CATALOG MANAGEMENT)
    // 
    const MenuManager = () => {
        const [editingItem, setEditingItem] = useState(null);
        const [searchTerm, setSearchTerm] = useState('');
        const [filterOrderType, setFilterOrderType] = useState('all');
        const retailCategoryId = categories.find(c => c.name === RETAIL_CATEGORY_NAME)?.id || '';
        const wholesaleCategoryId = categories.find(c => c.name === WHOLESALE_CATEGORY_NAME)?.id || '';
        const [tempVariations, setTempVariations] = useState([]);
        const [tempFlavors, setTempFlavors] = useState([]);
        const [tempAddons, setTempAddons] = useState([]);
        const [tempBoxes, setTempBoxes] = useState([]);

        useEffect(() => {
            if (editingItem) {
                setTempVariations(editingItem.variations || []);
                setTempFlavors(editingItem.flavors || []);
                setTempAddons(editingItem.addons || []);
                const currentBoxes = editingItem.boxes && editingItem.boxes.length > 0 ? editingItem.boxes : getItemBoxes(editingItem);
                setTempBoxes(currentBoxes);
            }
        }, [editingItem]);

        const handleSubmit = async (e) => {
            e.preventDefault();
            const formData = new FormData(e.target);
            
            // Validation
            const name = formData.get('name')?.trim();
            const orderTypeId = formData.get('orderTypeId');
            const price = Number(formData.get('price'));
            const promoPrice = formData.get('promoPrice') ? Number(formData.get('promoPrice')) : null;
            
            if (!name || name.length === 0) {
                showMessage('Product name is required');
                return;
            }
            
            if (name.length < 3) {
                showMessage('Product name must be at least 3 characters');
                return;
            }
            
            if (!orderTypeId) {
                showMessage('Please select an order type');
                return;
            }
            
            if (!price || price <= 0) {
                showMessage('Price must be a valid positive number');
                return;
            }
            
            if (price > 1000000) {
                showMessage('Price seems too high. Please verify.');
                return;
            }
            
            if (promoPrice !== null && promoPrice <= 0) {
                showMessage('Promo price must be a positive number');
                return;
            }
            
            if (promoPrice !== null && promoPrice >= price) {
                showMessage('Promo price must be less than regular price');
                return;
            }
            
            const itemData = {
                name,
                price,
                promo_price: promoPrice,
                category_id: orderTypeId,
                image: editingItem.image || 'https://images.unsplash.com/photo-1559339352-11d035aa65de?auto=format&fit=crop&w=500&q=80',
                variations: tempVariations,
                flavors: tempFlavors,
                addons: tempAddons,
                out_of_stock: formData.get('outOfStock') === 'on'
            };

            if (editingItem.id === 'new') {
                itemData.unit = 'kg';
                itemData.stock = 0;
                itemData.low_stock_threshold = 5;
                itemData.boxes = [];
            }

            let finalItem;
            if (editingItem.id === 'new') {
                if (!itemData.category_id) {
                    showMessage('Please select an order type first.');
                    return;
                }
                // A change that isn't in the database never reaches the website menu,
                // so a failed save is reported instead of being kept only in this browser.
                try {
                    const { data, error } = await supabase.from('menu_items').insert([itemData]).select().single();
                    if (error) throw error;
                    finalItem = data;
                    showMessage('Product created successfully!');
                } catch (err) {
                    console.error('Supabase product insert error:', err);
                    showMessage(`Product NOT saved to the website: ${describeSaveError(err)}`);
                    return;
                }
                const updated = [...items, finalItem];
                setItems(updated);
                safeSetCache('menuItems', updated);
            } else {
                try {
                    let res;
                    if (isUUID(editingItem.id)) {
                        res = await supabase.from('menu_items').update(itemData).eq('id', editingItem.id).select().single();
                    } else {
                        res = await supabase.from('menu_items').update(itemData).eq('name', editingItem.name).select().single();
                    }
                    if (res.error) throw res.error;
                    finalItem = res.data;
                    showMessage('Product updated successfully!');
                } catch (err) {
                    console.error('Supabase product update error:', err);
                    showMessage(`Changes NOT saved to the website: ${describeSaveError(err)}`);
                    return;
                }
                const updated = items.map(i => i.id === editingItem.id || i.name === editingItem.name ? { ...i, ...finalItem } : i);
                setItems(updated);
                safeSetCache('menuItems', updated);
            }

            window.dispatchEvent(new Event('store_data_updated'));
            setEditingItem(null);
        };

        const deleteItem = async (id) => {
            if (window.confirm('Are you sure you want to delete this product?')) {
                const target = items.find(i => i.id === id);
                try {
                    const query = supabase.from('menu_items').delete();
                    const { data, error } = await (isUUID(id) ? query.eq('id', id) : query.eq('name', target?.name)).select('id');
                    if (error) throw error;
                    // A delete blocked by row-level security returns no error, just zero rows.
                    if (!data || data.length === 0) throw new Error('the database did not delete the product (not signed in as a real admin account?)');
                    showMessage('Product deleted successfully!');
                } catch (err) {
                    console.error('Delete error:', err);
                    showMessage(`Product NOT deleted from the website: ${describeSaveError(err)}`);
                    return;
                }

                const updated = items.filter(i => i.id !== id);
                setItems(updated);
                safeSetCache('menuItems', updated);
                
                // Dispatch event with small delay to ensure listener is ready
                setTimeout(() => {
                    window.dispatchEvent(new Event('store_data_updated'));
                }, 100);
            }
        };

        const deleteAllItems = async () => {
            if (!window.confirm(`Are you sure you want to DELETE ALL ${items.length} products? This action cannot be undone!`)) return;
            
            try {
                // Delete from Supabase
                const result = await supabase.from('menu_items').delete().neq('id', '00000000-0000-0000-0000-000000000000').select('id');
                if (result.error) throw result.error;
                if (items.length > 0 && (!result.data || result.data.length === 0)) {
                    throw new Error('the database did not delete any products (not signed in as a real admin account?)');
                }
                showMessage('All products deleted successfully!');
            } catch (err) {
                console.error('Error deleting all items:', err);
                showMessage(`Products NOT deleted from the website: ${describeSaveError(err)}`);
                return;
            }
            
            setItems([]);
            safeSetCache('menuItems', []);
            
            // Dispatch event with small delay
            setTimeout(() => {
                window.dispatchEvent(new Event('store_data_updated'));
            }, 100);
        };

        const filteredItems = items.filter(item => {
            const matchesSearch = (item.name || '').toLowerCase().includes(searchTerm.toLowerCase());
            const matchesOrderType = filterOrderType === 'all' || item.category_id === filterOrderType;
            return matchesSearch && matchesOrderType;
        });

        if (!editingItem) return (
            <div style={{ background: 'white', padding: '28px', borderRadius: '20px', border: '1px solid #e2e8f0', boxShadow: '0 4px 20px rgba(0,0,0,0.03)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px', flexWrap: 'wrap', gap: '16px' }}>
                    <div>
                        <h2 style={{ margin: 0, fontSize: '1.4rem', fontWeight: 800, color: '#1C0505', fontFamily: 'Outfit, sans-serif' }}> Product Catalog & Menu Editor</h2>
                        <p style={{ margin: '4px 0 0', fontSize: '0.85rem', color: '#64748b' }}>Create, update pricing, images, and order type.</p>
                    </div>

                    <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                        <input
                            type="text"
                            placeholder="Search catalog..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            style={{ ...inputStyle, width: '220px', padding: '8px 14px', fontSize: '0.85rem' }}
                        />
                        <select
                            value={filterOrderType}
                            onChange={(e) => setFilterOrderType(e.target.value)}
                            style={{ ...inputStyle, width: '180px', padding: '8px 14px', fontSize: '0.85rem' }}
                        >
                            <option value="all">All Order Types</option>
                            <option value={retailCategoryId}>Order Retail</option>
                            <option value={wholesaleCategoryId}>Order Wholesale</option>
                        </select>
                        <button onClick={() => setEditingItem({ id: 'new', category_id: wholesaleCategoryId, stock: 20, low_stock_threshold: 5, unit: 'kg' })} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 18px', borderRadius: '12px', background: 'linear-gradient(135deg,#DC2626 0%,#B91C1C 100%)', color: 'white', border: 'none', fontWeight: 800, cursor: 'pointer' }}>
                            <Plus size={18} /> Add New Product
                        </button>
                        <button 
                            onClick={deleteAllItems} 
                            style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 18px', borderRadius: '12px', background: '#fee2e2', color: '#dc2626', border: '1px solid #fecaca', fontWeight: 800, cursor: 'pointer' }}
                            title="Delete all products"
                        >
                            <Trash2 size={18} /> Delete All
                        </button>
                    </div>
                </div>

                <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: '0 8px' }}>
                        <thead>
                            <tr style={{ textAlign: 'left', color: '#64748b', fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                                <th style={{ padding: '12px', whiteSpace: 'nowrap' }}>Product</th>
                                <th style={{ padding: '12px', whiteSpace: 'nowrap' }}>Order Type</th>
                                <th style={{ padding: '12px', whiteSpace: 'nowrap' }}>Price / Unit</th>
                                <th style={{ padding: '12px', whiteSpace: 'nowrap' }}>Variations & Add-ons</th>
                                <th style={{ padding: '12px', whiteSpace: 'nowrap' }}>Min Order Tag</th>
                                <th style={{ padding: '12px', textAlign: 'right', whiteSpace: 'nowrap' }}>Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filteredItems.length === 0 ? (
                                <tr><td colSpan="6" style={{ textAlign: 'center', padding: '40px', color: '#94a3b8' }}>No products found in catalog.</td></tr>
                            ) : filteredItems.map(item => (
                                <tr key={item.id} style={{ background: '#f8fafc' }}>
                                    <td style={{ padding: '12px 15px', borderTopLeftRadius: '12px', borderBottomLeftRadius: '12px' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                            <img src={item.image} style={{ width: '45px', height: '45px', borderRadius: '10px', objectFit: 'cover' }} alt="" onError={(e) => { e.currentTarget.src = 'https://images.unsplash.com/photo-1559339352-11d035aa65de?auto=format&fit=crop&w=500&q=80'; }} />
                                            <div>
                                                <div style={{ fontWeight: 800, fontSize: '0.92rem', color: '#0f172a' }}>{item.name}</div>
                                            </div>
                                        </div>
                                    </td>
                                    <td style={{ padding: '12px' }}>
                                        <span style={{ padding: '4px 10px', background: '#e2e8f0', borderRadius: '16px', fontSize: '0.78rem', fontWeight: 600, color: '#334155' }}>
                                            {item.category_id === retailCategoryId ? 'Order Retail' : 'Order Wholesale'}
                                        </span>
                                    </td>
                                    <td style={{ padding: '12px' }}>
                                        {item.promo_price ? (
                                            <div style={{ whiteSpace: 'nowrap' }}>
                                                <span style={{ textDecoration: 'line-through', color: '#94a3b8', fontSize: '0.75rem', marginRight: '4px' }}>{item.price}</span>
                                                <span style={{ color: '#dc2626', fontWeight: 800, fontSize: '0.92rem' }}>{item.promo_price} {formatUnit(item.unit)}</span>
                                            </div>
                                        ) : (
                                            <span style={{ fontWeight: 800, fontSize: '0.92rem', color: '#0f172a', whiteSpace: 'nowrap' }}>{item.price} {formatUnit(item.unit)}</span>
                                        )}
                                    </td>
                                    <td style={{ padding: '12px' }}>
                                        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                                            {item.variations && item.variations.length > 0 && (
                                                <span style={{ background: '#dbeafe', color: '#1e40af', padding: '2px 6px', borderRadius: '10px', fontSize: '0.7rem', fontWeight: 600 }}>
                                                    {item.variations.length} Variation{item.variations.length !== 1 ? 's' : ''}
                                                </span>
                                            )}
                                            {item.flavors && item.flavors.length > 0 && (
                                                <span style={{ background: '#fef3c7', color: '#92400e', padding: '2px 6px', borderRadius: '10px', fontSize: '0.7rem', fontWeight: 600 }}>
                                                    {item.flavors.length} Flavor{item.flavors.length !== 1 ? 's' : ''}
                                                </span>
                                            )}
                                            {item.addons && item.addons.length > 0 && (
                                                <span style={{ background: 'rgba(185,28,28,0.08)', color: '#B91C1C', padding: '2px 6px', borderRadius: '10px', fontSize: '0.7rem', fontWeight: 600 }}>
                                                    {item.addons.length} Add-on{item.addons.length !== 1 ? 's' : ''}
                                                </span>
                                            )}
                                            {(!item.variations || item.variations.length === 0) && 
                                             (!item.flavors || item.flavors.length === 0) && 
                                             (!item.addons || item.addons.length === 0) && (
                                                <span style={{ color: '#94a3b8', fontSize: '0.75rem' }}>None</span>
                                            )}
                                        </div>
                                    </td>
                                    <td style={{ padding: '12px' }}>
                                        {item.min_order_note ? (
                                            <span style={{ background: '#dbeafe', color: '#1e40af', padding: '3px 8px', borderRadius: '12px', fontSize: '0.72rem', fontWeight: 800, whiteSpace: 'nowrap' }}>
                                                {item.min_order_note}
                                            </span>
                                        ) : <span style={{ color: '#94a3b8', fontSize: '0.75rem' }}>-</span>}
                                    </td>
                                    <td style={{ padding: '12px 15px', borderTopRightRadius: '12px', borderBottomRightRadius: '12px', textAlign: 'right' }}>
                                        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                        <button onClick={() => setEditingItem(item)} style={{ padding: '6px 12px', borderRadius: '8px', background: '#f9f0ed', color: '#B91C1C', border: 'none', fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                <Edit2 size={15} /> Edit
                                            </button>
                                            <button onClick={() => deleteItem(item.id)} style={{ padding: '6px 10px', borderRadius: '8px', background: '#fee2e2', color: '#ef4444', border: 'none', cursor: 'pointer' }} title="Delete">
                                                <Trash2 size={15} />
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>
        );

        // Edit/Add Form
        return (
            <div style={{ background: 'white', padding: '30px', borderRadius: '20px', border: '1px solid #e2e8f0', boxShadow: '0 4px 20px rgba(0,0,0,0.03)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px', borderBottom: '1px solid #e2e8f0', paddingBottom: '16px' }}>
                    <h3 style={{ margin: 0, fontSize: '1.3rem', fontWeight: 900, color: '#1C0505' }}>{editingItem.id === 'new' ? 'Create New Product' : `Edit Product: ${editingItem.name}`}</h3>
                    <button onClick={() => setEditingItem(null)} style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#64748b' }}><X size={24} /></button>
                </div>
                <form onSubmit={handleSubmit}>
                    <div style={{ display: 'grid', gap: '18px', marginBottom: '24px' }}>
                        <div>
                            <label style={{ display: 'block', fontSize: '0.88rem', fontWeight: 700, marginBottom: '6px', color: '#334155' }}>Product Name</label>
                            <input name="name" defaultValue={editingItem.name} placeholder="e.g. Beef Shortloin St. Helens" required style={inputStyle} />
                        </div>

                        <div>
                            <label style={{ display: 'block', fontSize: '0.88rem', fontWeight: 700, marginBottom: '6px', color: '#334155' }}>Order Type</label>
                            <select
                                name="orderTypeId"
                                defaultValue={editingItem.category_id === retailCategoryId ? retailCategoryId : wholesaleCategoryId}
                                style={inputStyle}
                                required
                            >
                                <option value={retailCategoryId}>Order Retail</option>
                                <option value={wholesaleCategoryId}>Order Wholesale</option>
                            </select>
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '15px' }}>
                            <div>
                                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 700, marginBottom: '6px', color: '#334155' }}>Price (₱)</label>
                                <input name="price" type="number" step="0.01" defaultValue={editingItem.price} placeholder="1850" required style={inputStyle} />
                            </div>
                            <div>
                                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 700, marginBottom: '6px', color: '#334155' }}>Promo Price (₱ - Optional)</label>
                                <input name="promoPrice" type="number" step="0.01" defaultValue={editingItem.promo_price || ''} placeholder="Discount price" style={inputStyle} />
                            </div>
                        </div>

                        {/* Add-ons Section */}
                        <div style={{ background: '#f8fafc', padding: '20px', borderRadius: '16px', border: '1px solid #e2e8f0' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                                <label style={{ fontSize: '0.9rem', fontWeight: 800, color: '#334155' }}>Product Add-ons</label>
                                <button
                                    type="button"
                                    onClick={() => setTempAddons([...tempAddons, { name: '', price: 0, disabled: false }])}
                                    style={{ background: '#B91C1C', color: 'white', border: 'none', padding: '6px 12px', borderRadius: '8px', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                                >
                                    <Plus size={14} /> Add Add-on
                                </button>
                            </div>
                            {tempAddons.map((addon, index) => (
                                <div key={index} style={{ display: 'flex', gap: '10px', alignItems: 'center', marginBottom: '12px' }}>
                                    <input
                                        type="text"
                                        placeholder="e.g. Extra Sauce, Gift Wrap"
                                        value={addon.name}
                                        onChange={(e) => {
                                            const updated = [...tempAddons];
                                            updated[index].name = e.target.value;
                                            setTempAddons(updated);
                                        }}
                                        style={{ ...inputStyle, flex: 1, fontSize: '0.85rem' }}
                                    />
                                    <input
                                        type="number"
                                        step="0.01"
                                        placeholder="Price"
                                        value={addon.price}
                                        onChange={(e) => {
                                            const updated = [...tempAddons];
                                            updated[index].price = Number(e.target.value);
                                            setTempAddons(updated);
                                        }}
                                        style={{ ...inputStyle, width: '100px', fontSize: '0.85rem' }}
                                    />
                                    <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.8rem', cursor: 'pointer' }}>
                                        <input
                                            type="checkbox"
                                            checked={addon.disabled}
                                            onChange={(e) => {
                                                const updated = [...tempAddons];
                                                updated[index].disabled = e.target.checked;
                                                setTempAddons(updated);
                                            }}
                                        />
                                        Disabled
                                    </label>
                                    <button
                                        type="button"
                                        onClick={() => setTempAddons(tempAddons.filter((_, i) => i !== index))}
                                        style={{ background: '#fee2e2', color: '#ef4444', border: 'none', padding: '6px', borderRadius: '6px', cursor: 'pointer' }}
                                    >
                                        <Trash2 size={14} />
                                    </button>
                                </div>
                            ))}
                            {tempAddons.length === 0 && (
                                <p style={{ color: '#64748b', fontSize: '0.85rem', fontStyle: 'italic', textAlign: 'center', margin: 0 }}>
                                    No add-ons created. Add optional extras customers can purchase with this product.
                                </p>
                            )}
                        </div>


                        <div>
                            <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 700, marginBottom: '6px', color: '#334155' }}>Product Image</label>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
                                {editingItem.image && <img src={editingItem.image} style={{ width: '70px', height: '70px', borderRadius: '10px', objectFit: 'cover' }} alt="" />}
                                <input type="file" accept="image/*" onChange={async (e) => {
                                    const file = e.target.files[0];
                                    if (!file) return;
                                    try {
                                        const url = await uploadImage(file, 'products');
                                        setEditingItem(prev => ({ ...prev, image: url }));
                                    } catch (err) {
                                        console.error(err);
                                        showMessage('Image upload failed (check the "products" storage bucket exists and is public)');
                                    }
                                }} style={inputStyle} />
                            </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', background: '#f8fafc', padding: '12px', borderRadius: '10px' }}>
                            <input name="outOfStock" type="checkbox" defaultChecked={editingItem.out_of_stock} style={{ width: '18px', height: '18px', cursor: 'pointer' }} />
                            <label style={{ fontWeight: 700, fontSize: '0.9rem', color: '#334155', cursor: 'pointer' }}>Mark product as Out of Stock</label>
                        </div>
                    </div>

                    <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
                        <button type="button" onClick={() => setEditingItem(null)} style={{ padding: '12px 20px', borderRadius: '10px', border: '1px solid #cbd5e1', background: 'white', fontWeight: 700, cursor: 'pointer' }}>Cancel</button>
                        <button type="submit" style={{ padding: '12px 28px', borderRadius: '10px', background: 'linear-gradient(135deg,#DC2626 0%,#B91C1C 100%)', color: 'white', border: 'none', fontWeight: 800, cursor: 'pointer', boxShadow: '0 4px 12px rgba(185,28,28,0.3)' }}>
                            Save Product Details
                        </button>
                    </div>
                </form>
            </div>
        );
    };

    // 
    // OTHER EXISTING SUB-COMPONENTS (ORDERS, SETTINGS)
    // 
    const OrderHistory = () => {
        const updateOrderStatus = async (orderId, status) => {
            const { error } = await supabase.from('orders').update({ status }).eq('id', orderId);
            if (error) { showMessage(`Error: ${error.message}`); return; }
            setOrders(orders.map(o => o.id === orderId ? { ...o, status } : o));
            showMessage(`Order status changed to "${status}"`);
        };

        const deleteOrder = async (orderId, orderNumber) => {
            if (!window.confirm(`Delete Order #${orderNumber}? This cannot be undone.`)) return;
            const { error } = await supabase.from('orders').delete().eq('id', orderId);
            if (error) { showMessage(`Error: ${error.message}`); return; }
            const updated = orders.filter(o => o.id !== orderId);
            setOrders(updated);
            localStorage.setItem('orders', JSON.stringify(updated));
            showMessage(` Order #${orderNumber} deleted.`);
        };

        const exportOrdersCSV = () => {
            if (orders.length === 0) { showMessage('No orders to export.'); return; }

            const headers = ['Order #', 'Date', 'Customer Name', 'Phone', 'Order Type', 'Payment Method', 'Delivery Location', 'Address', 'Items', 'Subtotal', 'Delivery Charge', 'Total', 'Status'];

            const rows = orders.map(o => {
                const cd = o.customer_details || {};
                const items = Array.isArray(o.items) ? o.items.join(' | ') : (o.items || '');
                const deliveryCharge = o.total_amount && o.subtotal ? (o.total_amount - o.subtotal) : '';
                return [
                    o.order_number || o.id?.slice(0, 8) || '',
                    o.timestamp ? new Date(o.timestamp).toLocaleString() : '',
                    cd.name || '',
                    cd.phone || '',
                    o.order_type || '',
                    o.payment_method || '',
                    cd.delivery_location || '',
                    cd.address || '',
                    `"${items.replace(/"/g, '""')}"`,
                    o.subtotal || '',
                    deliveryCharge,
                    o.total_amount || '',
                    o.status || ''
                ];
            });

            const csvContent = [headers, ...rows]
                .map(row => row.join(','))
                .join('\n');

            const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = `orders_${new Date().toISOString().slice(0, 10)}.csv`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            URL.revokeObjectURL(url);
            showMessage(` Exported ${orders.length} orders to CSV!`);
        };

        return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                <div style={{ background: 'white', padding: '28px', borderRadius: '20px', border: '1px solid #e2e8f0', boxShadow: '0 4px 20px rgba(0,0,0,0.03)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px', flexWrap: 'wrap', gap: '12px' }}>
                    <h2 style={{ margin: 0, fontSize: '1.4rem', fontWeight: 800, color: '#1C0505', fontFamily: 'Outfit, sans-serif' }}> Customer Orders History</h2>
                    <button
                        onClick={exportOrdersCSV}
                        disabled={orders.length === 0}
                        style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 20px', borderRadius: '12px', border: 'none', background: orders.length === 0 ? '#e2e8f0' : 'linear-gradient(135deg, #DC2626 0%, #B91C1C 100%)', color: orders.length === 0 ? '#94a3b8' : '#F59E0B', fontWeight: 800, fontSize: '0.88rem', cursor: orders.length === 0 ? 'not-allowed' : 'pointer', boxShadow: orders.length === 0 ? 'none' : '0 4px 12px rgba(185,28,28,0.25)', fontFamily: 'Outfit, sans-serif' }}
                    >
                        <FileText size={16} /> Export CSV ({orders.length})
                    </button>
                </div>
                {orders.length === 0 ? (
                    <p style={{ color: '#64748b', textAlign: 'center', padding: '40px' }}>No orders placed yet.</p>
                ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                        {orders.map(order => (
                            <div key={order.id} style={{ border: '1px solid #e2e8f0', borderRadius: '16px', padding: '20px', background: '#f8fafc' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '10px' }}>
                                    <div>
                                        <span style={{ fontWeight: 900, fontSize: '1.1rem', color: 'var(--primary)' }}>Order #{order.order_number || order.id.slice(0, 8)}</span>
                                        <span style={{ fontSize: '0.8rem', color: '#64748b', marginLeft: '12px' }}>{new Date(order.timestamp).toLocaleString()}</span>
                                    </div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                        <select
                                            value={order.status || 'Pending'}
                                            onChange={(e) => updateOrderStatus(order.id, e.target.value)}
                                            style={{ padding: '6px 12px', borderRadius: '10px', fontWeight: 800, fontSize: '0.85rem', cursor: 'pointer', border: '1px solid #cbd5e1' }}
                                        >
                                            <option value="Pending"> Pending</option>
                                            <option value="Preparing"> Preparing</option>
                                            <option value="Ready"> Ready</option>
                                            <option value="Completed"> Completed</option>
                                            <option value="Cancelled"> Cancelled</option>
                                        </select>
                                        <button
                                            onClick={() => deleteOrder(order.id, order.order_number || order.id.slice(0, 8))}
                                            title="Delete order"
                                            style={{ display: 'flex', alignItems: 'center', gap: '5px', padding: '6px 12px', borderRadius: '10px', border: 'none', background: '#fee2e2', color: '#ef4444', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer' }}
                                        >
                                            <Trash2 size={14} /> Delete
                                        </button>
                                    </div>
                                </div>
                                <div style={{ fontSize: '0.88rem', color: '#334155', marginBottom: '10px' }}>
                                    <strong>Customer:</strong> {order.customer_details?.name || 'Guest'} ({order.customer_details?.phone || 'N/A'})  <strong>Type:</strong> {order.order_type}  <strong>Payment:</strong> {order.payment_method}
                                </div>
                                <div style={{ fontWeight: 800, color: 'var(--primary-dark)', fontSize: '1rem' }}>
                                    Total: {order.total_amount}
                                </div>
                            </div>
                        ))}
                    </div>
                )}
                </div>
            </div>
        );
    };

    const OrderTypeManager = () => {
        const [isLocModalOpen, setIsLocModalOpen] = useState(false);
        const [editingLoc, setEditingLoc] = useState(null);
        const [locForm, setLocForm] = useState({ id: '', name: '', charge: 35 });
        const [searchLoc, setSearchLoc] = useState('');

        // Free shipping delivery settings (moved here from Orders History)
        const [fsEnabled, setFsEnabled] = useState(freeShipping.enabled);
        const [fsNote, setFsNote] = useState(freeShipping.note);
        const [fsMinAmount, setFsMinAmount] = useState(String(freeShipping.minAmount ?? 0));
        const [savingFs, setSavingFs] = useState(false);

        const handleSaveFreeShipping = async (e) => {
            e.preventDefault();
            setSavingFs(true);
            const minAmt = Math.max(0, Number(fsMinAmount) || 0);
            const updated = {
                enabled: Boolean(fsEnabled),
                note: fsNote.trim() || 'FREE DELIVERY around Metro Manila',
                minAmount: minAmt
            };
            try {
                const { error } = await supabase
                    .from('delivery_locations')
                    .upsert([{
                        id: '__free_shipping__',
                        name: JSON.stringify(updated),
                        charge: Math.round(minAmt)
                    }], { onConflict: 'id' });
                if (error) throw error;
                setFreeShipping(updated);
                localStorage.setItem('freeShippingConfig', JSON.stringify(updated));
                showMessage('Free shipping delivery settings saved!');
            } catch (err) {
                showMessage(`Could not save free shipping settings: ${err.message}`);
            } finally {
                setSavingFs(false);
            }
        };

        const handleSaveLocation = async (e) => {
            e.preventDefault();
            if (!locForm.name.trim()) return;

            const newLoc = {
                id: locForm.id || 'loc_' + Date.now(),
                name: locForm.name.trim(),
                charge: Number(locForm.charge) || 0
            };

            let updatedList = [];
            if (editingLoc) {
                updatedList = deliveryLocations.map(l => l.id === newLoc.id || l.name === newLoc.name ? newLoc : l);
            } else {
                updatedList = [...deliveryLocations, newLoc];
            }

            setDeliveryLocations(updatedList);
            localStorage.setItem('deliveryLocations', JSON.stringify(updatedList));

            const { error } = await supabase.from('delivery_locations').upsert([newLoc]);
            if (error) {
                showMessage(` Saved on this device only, not to the database: ${error.message}`);
                setIsLocModalOpen(false);
                return;
            }

            showMessage(editingLoc ? ` Delivery charge for ${newLoc.name} updated!` : ` Added delivery location ${newLoc.name}!`);
            setIsLocModalOpen(false);
        };

        const handleDeleteLocation = async (id, name) => {
            if (!window.confirm(`Delete delivery location "${name}"?`)) return;
            const updated = deliveryLocations.filter(l => (l.id ? l.id !== id : l.name !== name));
            setDeliveryLocations(updated);
            localStorage.setItem('deliveryLocations', JSON.stringify(updated));

            const { error } = id
                ? await supabase.from('delivery_locations').delete().eq('id', id)
                : await supabase.from('delivery_locations').delete().eq('name', name);
            if (error) {
                showMessage(` Removed on this device only, not from the database: ${error.message}`);
                return;
            }

            showMessage(` Delivery location "${name}" removed.`);
        };

        const filteredLocations = deliveryLocations.filter(l =>
            l.name.toLowerCase().includes(searchLoc.toLowerCase())
        );

        return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
                {/* Fulfillment Summary Cards */}
                <div style={{ background: 'white', padding: '24px', borderRadius: '20px', border: '1px solid #e2e8f0' }}>
                    <h2 style={{ margin: '0 0 8px', fontSize: '1.4rem', fontWeight: 800, color: '#1C0505', fontFamily: 'Outfit, sans-serif' }}>
                         Fulfillment Methods
                    </h2>
                    <p style={{ color: '#64748b', fontSize: '0.88rem', margin: '0 0 20px' }}>
                        Supported checkout order types for store customers.
                    </p>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' }}>
                        <div style={{ padding: '18px', background: '#FFF8F0', borderRadius: '16px', border: '1.5px solid #bbf7d0', display: 'flex', alignItems: 'center', gap: '14px' }}>
                            <div style={{ background: '#B91C1C', color: 'white', borderRadius: '50%', padding: '10px', display: 'flex' }}><ShoppingBag size={22} /></div>
                            <div>
                                <h4 style={{ margin: '0 0 2px', fontSize: '1.05rem', color: '#B91C1C', fontWeight: 900 }}>Pickup</h4>
                                <span style={{ fontSize: '0.78rem', color: '#B91C1C', fontWeight: 700 }}> Active (Free / Store Claim)</span>
                            </div>
                        </div>
                        <div style={{ padding: '18px', background: '#FFF8F0', borderRadius: '16px', border: '1.5px solid #bbf7d0', display: 'flex', alignItems: 'center', gap: '14px' }}>
                            <div style={{ background: '#B91C1C', color: 'white', borderRadius: '50%', padding: '10px', display: 'flex' }}><Truck size={22} /></div>
                            <div>
                                <h4 style={{ margin: '0 0 2px', fontSize: '1.05rem', color: '#B91C1C', fontWeight: 900 }}>Delivery</h4>
                                <span style={{ fontSize: '0.78rem', color: '#B91C1C', fontWeight: 700 }}> Active ({deliveryLocations.length} Barangay Rates)</span>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Free Shipping Delivery Settings */}
                <form
                    onSubmit={handleSaveFreeShipping}
                    style={{
                        background: 'white',
                        padding: '22px 26px',
                        borderRadius: '20px',
                        border: '1px solid #e2e8f0',
                        boxShadow: '0 4px 20px rgba(0,0,0,0.03)'
                    }}
                >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap', gap: '12px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <Truck size={20} color="#B91C1C" />
                            <div>
                                <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800, color: '#1C0505', fontFamily: 'Outfit, sans-serif' }}>
                                    Free Shipping Delivery
                                </h3>
                                <p style={{ margin: 0, fontSize: '0.8rem', color: '#64748b' }}>
                                    Edit free delivery availability, label, and minimum order amount shown to customers.
                                </p>
                            </div>
                        </div>

                        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontWeight: 700, fontSize: '0.88rem', color: fsEnabled ? '#059669' : '#64748b' }}>
                            <input
                                type="checkbox"
                                checked={fsEnabled}
                                onChange={(e) => setFsEnabled(e.target.checked)}
                                style={{ width: '17px', height: '17px', accentColor: '#B91C1C' }}
                            />
                            {fsEnabled ? 'Enabled' : 'Disabled'}
                        </label>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px', alignItems: 'end' }}>
                        <div>
                            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: '6px', color: '#334155' }}>
                                Free Shipping Note / Area
                            </label>
                            <input
                                type="text"
                                value={fsNote}
                                onChange={(e) => setFsNote(e.target.value)}
                                placeholder="e.g. FREE DELIVERY around Metro Manila"
                                disabled={!fsEnabled}
                                style={{ ...inputStyle, opacity: fsEnabled ? 1 : 0.6 }}
                            />
                        </div>
                        <div>
                            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: '6px', color: '#334155' }}>
                                Minimum Order Amount (₱, 0 = no minimum)
                            </label>
                            <input
                                type="number"
                                min="0"
                                step="1"
                                value={fsMinAmount}
                                onChange={(e) => setFsMinAmount(e.target.value)}
                                disabled={!fsEnabled}
                                style={{ ...inputStyle, opacity: fsEnabled ? 1 : 0.6 }}
                            />
                        </div>
                        <div>
                            <button
                                type="submit"
                                disabled={savingFs}
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '8px',
                                    padding: '11px 20px',
                                    borderRadius: '12px',
                                    border: 'none',
                                    background: '#1C0505',
                                    color: '#F59E0B',
                                    fontWeight: 800,
                                    fontSize: '0.88rem',
                                    cursor: savingFs ? 'not-allowed' : 'pointer'
                                }}
                            >
                                <Save size={16} /> {savingFs ? 'Saving...' : 'Save Free Shipping'}
                            </button>
                        </div>
                    </div>
                </form>

                {/* Delivery Location Rates Manager */}
                <div style={{ background: 'white', padding: '28px', borderRadius: '20px', border: '1px solid #e2e8f0', boxShadow: '0 4px 20px rgba(0,0,0,0.03)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '14px' }}>
                        <div>
                            <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800, color: '#1C0505', fontFamily: 'Outfit, sans-serif' }}>
                                 Barangay Delivery Rates
                            </h3>
                            <p style={{ margin: '4px 0 0', color: '#64748b', fontSize: '0.85rem' }}>
                                Customize delivery charges per location/barangay
                            </p>
                        </div>

                        <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
                            <input
                                type="text"
                                placeholder="Search barangay..."
                                value={searchLoc}
                                onChange={(e) => setSearchLoc(e.target.value)}
                                style={{ ...inputStyle, width: '200px', padding: '8px 14px' }}
                            />
                            <button
                                onClick={() => {
                                    setEditingLoc(null);
                                    setLocForm({ id: 'loc_' + Date.now(), name: '', charge: 35 });
                                    setIsLocModalOpen(true);
                                }}
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '8px',
                                    background: '#1C0505',
                                    color: '#F59E0B',
                                    border: 'none',
                                    padding: '10px 18px',
                                    borderRadius: '12px',
                                    fontWeight: 800,
                                    fontSize: '0.85rem',
                                    cursor: 'pointer'
                                }}
                            >
                                <Plus size={16} /> Add Barangay Location
                            </button>
                        </div>
                    </div>

                    {/* Table of Locations */}
                    <div style={{ overflowX: 'auto' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                            <thead>
                                <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0' }}>
                                    <th style={{ padding: '14px 16px', fontWeight: 800, fontSize: '0.85rem', color: '#475569' }}>BARANGAY / LOCATION</th>
                                    <th style={{ padding: '14px 16px', fontWeight: 800, fontSize: '0.85rem', color: '#475569' }}>DELIVERY FEE ()</th>
                                    <th style={{ padding: '14px 16px', fontWeight: 800, fontSize: '0.85rem', color: '#475569', textAlign: 'right' }}>ACTIONS</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filteredLocations.map((loc, idx) => (
                                    <tr key={loc.id || loc.name || idx} style={{ borderBottom: '1px solid #f1f5f9', background: idx % 2 === 0 ? 'white' : '#fafafa' }}>
                                        <td style={{ padding: '14px 16px', fontWeight: 700, color: '#1C0505', fontSize: '0.95rem' }}>
                                             {loc.name}
                                        </td>
                                        <td style={{ padding: '14px 16px' }}>
                                            <span style={{ background: 'rgba(185,28,28,0.08)', color: '#B91C1C', padding: '6px 14px', borderRadius: '20px', fontWeight: 800, fontSize: '0.9rem' }}>
                                                {loc.charge}
                                            </span>
                                        </td>
                                        <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                                            <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                                                <button
                                                    onClick={() => {
                                                        setEditingLoc(loc);
                                                        setLocForm({ id: loc.id || 'loc_' + Date.now(), name: loc.name, charge: loc.charge });
                                                        setIsLocModalOpen(true);
                                                    }}
                                                    style={{ border: '1px solid #cbd5e1', background: 'white', padding: '6px 12px', borderRadius: '8px', cursor: 'pointer', fontWeight: 700, fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '4px' }}
                                                >
                                                    <Edit2 size={14} /> Edit Fee
                                                </button>
                                                <button
                                                    onClick={() => handleDeleteLocation(loc.id, loc.name)}
                                                    style={{ border: 'none', background: '#fee2e2', padding: '6px 10px', borderRadius: '8px', cursor: 'pointer' }}
                                                    title="Delete Location"
                                                >
                                                    <Trash2 size={14} color="#ef4444" />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>

                {/* MODAL FOR ADD/EDIT LOCATION */}
                {isLocModalOpen && (
                    <div style={{
                        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                        background: 'rgba(0, 0, 0, 0.65)', backdropFilter: 'blur(4px)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '20px'
                    }}>
                        <div style={{
                            background: 'white', borderRadius: '24px', maxWidth: '420px', width: '100%',
                            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)', overflow: 'hidden'
                        }}>
                            <div style={{
                                background: 'linear-gradient(160deg, #C41010 0%, #B50E0E 40%, #9B0C0C 100%)',
                                color: 'white', padding: '20px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center'
                            }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                    <Truck color="#F59E0B" size={22} />
                                    <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 900, color: 'white' }}>
                                        {editingLoc ? `Edit Delivery Fee: ${editingLoc.name}` : 'Add New Delivery Barangay'}
                                    </h3>
                                </div>
                                <button onClick={() => setIsLocModalOpen(false)} style={{ background: 'rgba(255,255,255,0.1)', border: 'none', color: 'white', padding: '6px', borderRadius: '50%', cursor: 'pointer', display: 'flex' }}><X size={18} /></button>
                            </div>

                            <form onSubmit={handleSaveLocation} style={{ padding: '24px' }}>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                                    <div>
                                        <label style={{ display: 'block', fontWeight: 800, fontSize: '0.82rem', marginBottom: '6px', color: '#334155' }}>
                                            Barangay / Location Name *
                                        </label>
                                        <input
                                            type="text"
                                            placeholder="e.g. Poblacion, San Antonio"
                                            value={locForm.name}
                                            onChange={(e) => setLocForm({ ...locForm, name: e.target.value })}
                                            required
                                            style={inputStyle}
                                        />
                                    </div>
                                    <div>
                                        <label style={{ display: 'block', fontWeight: 800, fontSize: '0.82rem', marginBottom: '6px', color: '#334155' }}>
                                            Delivery Charge Fee () *
                                        </label>
                                        <input
                                            type="number"
                                            min="0"
                                            step="1"
                                            placeholder="e.g. 35"
                                            value={locForm.charge}
                                            onChange={(e) => setLocForm({ ...locForm, charge: e.target.value })}
                                            required
                                            style={inputStyle}
                                        />
                                    </div>
                                </div>

                                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '24px', paddingTop: '16px', borderTop: '1px solid #e2e8f0' }}>
                                    <button type="button" onClick={() => setIsLocModalOpen(false)} style={{ padding: '10px 18px', borderRadius: '10px', border: '1px solid #cbd5e1', background: 'white', fontWeight: 700, cursor: 'pointer' }}>Cancel</button>
                                    <button type="submit" style={{ padding: '10px 22px', borderRadius: '10px', border: 'none', background: '#1C0505', color: '#F59E0B', fontWeight: 900, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px' }}><Save size={16} /> Save Rate</button>
                                </div>
                            </form>
                        </div>
                    </div>
                )}
            </div>
        );
    };

    const PaymentSettings = () => {
        const [isModalOpen, setIsModalOpen] = useState(false);
        const [editingMethod, setEditingMethod] = useState(null);
        const [isUploadingQR, setIsUploadingQR] = useState(false);
        const [uploadStatus, setUploadStatus] = useState(''); // local  avoids parent re-render
        const [formData, setFormData] = useState({
            id: '',
            name: '',
            account_number: '',
            account_name: '',
            instructions: '',
            qr_url: '',
            is_active: true
        });

        // Ref always mirrors latest formData  safe to read in async handlers
        const formDataRef = React.useRef(formData);
        React.useEffect(() => { formDataRef.current = formData; }, [formData]);

        const isCashMethod = (name) => {
            if (!name) return false;
            const lower = (name || '').toLowerCase().trim();
            if (lower.includes('gcash') || lower.includes('maya') || lower.includes('paymaya')) return false;
            return lower.includes('cash') || lower.includes('cod');
        };

        const resetModal = () => {
            setIsModalOpen(false);
            setEditingMethod(null);
            setUploadStatus('');
            setFormData({ id: '', name: '', account_number: '', account_name: '', instructions: '', qr_url: '', is_active: true });
        };

        const openAddModal = () => {
            setEditingMethod(null);
            setUploadStatus('');
            setFormData({ id: '', name: '', account_number: '', account_name: '', instructions: '', qr_url: '', is_active: true });
            setIsModalOpen(true);
        };

        const openEditModal = (method) => {
            setEditingMethod(method);
            setUploadStatus('');
            setFormData({
                id: method.id || '',
                name: method.name || '',
                account_number: method.account_number || method.accountNumber || '',
                account_name: method.account_name || method.accountName || '',
                instructions: method.instructions || '',
                qr_url: method.qr_url || '',
                is_active: method.is_active !== undefined ? method.is_active : true
            });
            setIsModalOpen(true);
        };

        const handleQRUpload = async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;

            // Validate file type and size
            if (!file.type.startsWith('image/')) {
                setUploadStatus(' Please select an image file.');
                return;
            }
            if (file.size > 5 * 1024 * 1024) {
                setUploadStatus(' Image must be under 5MB.');
                return;
            }

            setIsUploadingQR(true);
            setUploadStatus('Reading image');

            try {
                const url = await uploadImage(file, 'qr-codes', { maxSize: 700, quality: 0.9 });
                setFormData(prev => ({ ...prev, qr_url: url }));
                setUploadStatus('QR uploaded to cloud storage!');
            } catch (err) {
                console.error(err);
                setUploadStatus('Upload failed. Check the "products" storage bucket exists and is public.');
            } finally {
                setIsUploadingQR(false);
            }
        };

        const handleSaveMethod = async (e) => {
            e.preventDefault();
            // Use ref to get the absolute latest values regardless of React batching
            const current = formDataRef.current;

            if (!current.name.trim()) {
                showMessage('Please enter a payment method name');
                return;
            }

            const isCash = isCashMethod(current.name);
            const methodPayload = {
                name: current.name.trim(),
                account_number: (current.account_number || '').trim() || 'N/A',
                account_name: (current.account_name || '').trim() || 'N/A',
                instructions: (current.instructions || '').trim(),
                qr_url: isCash ? null : (current.qr_url || null),
                is_active: current.is_active
            };

            const isEditing = editingMethod && editingMethod.id;
            const isRealUUID = isEditing && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(editingMethod.id);

            try {
                let saved;
                if (isEditing) {
                    if (isRealUUID) {
                        const { data, error } = await supabase
                            .from('payment_settings')
                            .update(methodPayload)
                            .eq('id', editingMethod.id)
                            .select()
                            .single();
                        if (error) throw error;
                        saved = data;
                    } else {
                        // Fallback: match by name for non-UUID legacy IDs
                        const { data, error } = await supabase
                            .from('payment_settings')
                            .update(methodPayload)
                            .eq('name', editingMethod.name)
                            .select()
                            .single();
                        if (error) throw error;
                        saved = data;
                    }
                    const updatedList = paymentSettings.map(p =>
                        p.id === editingMethod.id ? (saved || { ...methodPayload, id: editingMethod.id }) : p
                    );
                    setPaymentSettings(updatedList);
                    localStorage.setItem('paymentSettings', JSON.stringify(updatedList));
                } else {
                    const { data, error } = await supabase
                        .from('payment_settings')
                        .insert([methodPayload])
                        .select()
                        .single();
                    if (error) throw error;
                    saved = data;
                    const updatedList = [...paymentSettings, saved || { ...methodPayload, id: 'pay_' + Date.now() }];
                    setPaymentSettings(updatedList);
                    localStorage.setItem('paymentSettings', JSON.stringify(updatedList));
                }
            } catch (err) {
                console.warn('Supabase payment sync, using local fallback:', err.message);
                // Offline/error fallback  save locally so the UI reflects the change
                const fallbackId = isEditing ? editingMethod.id : 'pay_' + Date.now();
                const fallback = { ...methodPayload, id: fallbackId };
                const updatedList = isEditing
                    ? paymentSettings.map(p => p.id === editingMethod.id ? fallback : p)
                    : [...paymentSettings, fallback];
                setPaymentSettings(updatedList);
                localStorage.setItem('paymentSettings', JSON.stringify(updatedList));
            }

            showMessage(isEditing ? ' Payment method updated!' : ' New payment method added!');
            resetModal();
        };

        const handleDeleteMethod = async (id, name) => {
            if (paymentSettings.length <= 1) {
                showMessage(' You must keep at least one payment method active!');
                return;
            }
            if (!window.confirm(`Delete "${name}"? This cannot be undone.`)) return;

            const updatedList = paymentSettings.filter(p => p.id !== id);
            setPaymentSettings(updatedList);
            localStorage.setItem('paymentSettings', JSON.stringify(updatedList));

            // Match by name: the table can hold duplicate rows per method, and checkout lists every active one.
            const { error } = await supabase.from('payment_settings').delete().eq('name', name);
            if (error) {
                showMessage(` Could not delete "${name}" from the database: ${error.message}`);
                return;
            }

            showMessage(` "${name}" deleted.`);
        };

        const toggleActiveStatus = async (method) => {
            const updated = { ...method, is_active: !method.is_active };
            const updatedList = paymentSettings.map(p => p.id === method.id ? updated : p);
            setPaymentSettings(updatedList);
            localStorage.setItem('paymentSettings', JSON.stringify(updatedList));

            // Match by name so duplicate rows for the same method are all switched together.
            const { error } = await supabase.from('payment_settings').update({ is_active: updated.is_active }).eq('name', method.name);
            if (error) {
                showMessage(` Could not update ${method.name} in the database: ${error.message}`);
                return;
            }

            showMessage(`${method.name} is now ${updated.is_active ? ' Active' : ' Inactive'}`);
        };

        return (
            <div style={{ background: 'white', padding: '28px', borderRadius: '20px', border: '1px solid #e2e8f0', boxShadow: '0 4px 20px rgba(0,0,0,0.03)' }}>
                {/* Header */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px', flexWrap: 'wrap', gap: '14px' }}>
                    <div>
                        <h2 style={{ margin: 0, fontSize: '1.4rem', fontWeight: 800, color: '#1C0505', fontFamily: 'Outfit, sans-serif' }}>
                             Payment Methods Manager
                        </h2>
                        <p style={{ margin: '4px 0 0', color: '#64748b', fontSize: '0.88rem' }}>
                            Manage customer payment channels (GCash, Maya, Bank Transfer, COD, etc.)
                        </p>
                    </div>
                    <button onClick={openAddModal} style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#1C0505', color: '#F59E0B', border: 'none', padding: '10px 20px', borderRadius: '12px', fontWeight: 800, fontSize: '0.9rem', cursor: 'pointer', boxShadow: '0 4px 14px rgba(185,28,28,0.25)' }}>
                        <Plus size={18} /> Add Payment Method
                    </button>
                </div>

                {/* Payment Method Cards */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '18px' }}>
                    {paymentSettings.map(p => {
                        const accNo = p.account_number || p.accountNumber || 'N/A';
                        const accName = p.account_name || p.accountName || 'N/A';
                        const isActive = p.is_active !== undefined ? p.is_active : true;

                        return (
                            <div key={p.id} style={{ padding: '22px', background: isActive ? '#fff' : '#f8fafc', borderRadius: '16px', border: isActive ? '1.5px solid #cbd5e1' : '1px dashed #cbd5e1', boxShadow: isActive ? '0 4px 15px rgba(0,0,0,0.04)' : 'none', opacity: isActive ? 1 : 0.7, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                                <div>
                                    {/* Title row */}
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                            <div style={{ background: isActive ? '#FFF8F0' : '#f1f5f9', color: isActive ? '#B91C1C' : '#64748b', padding: '8px', borderRadius: '10px' }}>
                                                <CreditCard size={20} />
                                            </div>
                                            <div>
                                                <h4 style={{ margin: 0, fontSize: '1.1rem', color: '#1C0505', fontWeight: 900 }}>{p.name}</h4>
                                                <span style={{ fontSize: '0.7rem', color: '#94a3b8' }}>ID: {p.id}</span>
                                            </div>
                                        </div>
                                        <button onClick={() => toggleActiveStatus(p)} style={{ padding: '4px 10px', borderRadius: '20px', border: 'none', fontSize: '0.75rem', fontWeight: 800, cursor: 'pointer', background: isActive ? 'rgba(185,28,28,0.08)' : '#fee2e2', color: isActive ? '#B91C1C' : '#991b1b' }}>
                                            {isActive ? ' Active' : ' Inactive'}
                                        </button>
                                    </div>

                                    {/* Account details */}
                                    <div style={{ background: '#f8fafc', padding: '12px 14px', borderRadius: '10px', marginBottom: '12px', border: '1px solid #f1f5f9' }}>
                                        <div style={{ fontSize: '0.85rem', color: '#334155', marginBottom: '4px' }}>
                                            <span style={{ color: '#64748b', fontWeight: 600 }}>Number/Phone:</span> <strong style={{ color: '#1C0505' }}>{accNo}</strong>
                                        </div>
                                        <div style={{ fontSize: '0.85rem', color: '#334155' }}>
                                            <span style={{ color: '#64748b', fontWeight: 600 }}>Account Name:</span> <strong style={{ color: '#1C0505' }}>{accName}</strong>
                                        </div>
                                        {p.instructions && (
                                            <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: '8px', fontStyle: 'italic', borderTop: '1px solid #e2e8f0', paddingTop: '6px' }}>
                                                "{p.instructions}"
                                            </div>
                                        )}
                                    </div>

                                    {/* QR thumbnail */}
                                    {p.qr_url && !isCashMethod(p.name) && (
                                        <div style={{ textAlign: 'center', marginBottom: '12px' }}>
                                            <img src={p.qr_url} alt={`${p.name} QR`} style={{ width: '90px', height: '90px', objectFit: 'contain', borderRadius: '10px', border: '1px solid #e2e8f0', background: 'white', padding: '4px' }} onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                                            <div style={{ fontSize: '0.7rem', color: '#94a3b8', marginTop: '4px' }}>QR Code</div>
                                        </div>
                                    )}
                                </div>

                                {/* Actions */}
                                <div style={{ display: 'flex', gap: '8px', paddingTop: '8px', borderTop: '1px solid #f1f5f9' }}>
                                    <button onClick={() => openEditModal(p)} style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', padding: '8px', borderRadius: '8px', border: '1px solid #cbd5e1', background: 'white', color: '#1C0505', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer' }}>
                                        <Edit2 size={14} /> Edit
                                    </button>
                                    <button onClick={() => handleDeleteMethod(p.id, p.name)} style={{ padding: '8px 12px', borderRadius: '8px', border: 'none', background: '#fee2e2', color: '#ef4444', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer' }} title="Delete">
                                        <Trash2 size={14} />
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </div>

                {/* ADD / EDIT MODAL */}
                {isModalOpen && (
                    <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '20px' }} onClick={resetModal}>
                        <div style={{ background: 'white', borderRadius: '24px', maxWidth: '500px', width: '100%', maxHeight: '90vh', display: 'flex', flexDirection: 'column', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.35)', overflow: 'hidden' }} onClick={e => e.stopPropagation()}>

                            {/* Modal Header */}
                            <div style={{ background: 'linear-gradient(160deg, #C41010 0%, #B50E0E 40%, #9B0C0C 100%)', color: 'white', padding: '20px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                    <CreditCard color="#F59E0B" size={22} />
                                    <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 900, color: 'white' }}>
                                        {editingMethod ? `Edit: ${editingMethod.name}` : 'Add New Payment Method'}
                                    </h3>
                                </div>
                                <button onClick={resetModal} style={{ background: 'rgba(255,255,255,0.1)', border: 'none', color: 'white', padding: '6px', borderRadius: '50%', cursor: 'pointer', display: 'flex' }}>
                                    <X size={18} />
                                </button>
                            </div>

                            {/* Scrollable form body */}
                            <div style={{ overflowY: 'auto', flex: 1 }}>
                                <form onSubmit={handleSaveMethod} id="payment-method-form">
                                    <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>

                                        <div>
                                            <label style={{ display: 'block', fontWeight: 800, fontSize: '0.82rem', marginBottom: '6px', color: '#334155' }}>Payment Method Name *</label>
                                            <input type="text" placeholder="e.g. GCash, Maya, Bank Transfer, COD" value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} required style={inputStyle} />
                                        </div>

                                        <div>
                                            <label style={{ display: 'block', fontWeight: 800, fontSize: '0.82rem', marginBottom: '6px', color: '#334155' }}>Account / Phone Number</label>
                                            <input type="text" placeholder="e.g. 09947246294 or Account No." value={formData.account_number} onChange={(e) => setFormData({ ...formData, account_number: e.target.value })} style={inputStyle} />
                                        </div>

                                        <div>
                                            <label style={{ display: 'block', fontWeight: 800, fontSize: '0.82rem', marginBottom: '6px', color: '#334155' }}>Account Name / Holder</label>
                                            <input type="text" placeholder="e.g. Steak Factory" value={formData.account_name} onChange={(e) => setFormData({ ...formData, account_name: e.target.value })} style={inputStyle} />
                                        </div>

                                        <div>
                                            <label style={{ display: 'block', fontWeight: 800, fontSize: '0.82rem', marginBottom: '6px', color: '#334155' }}>Instructions for Customer (Optional)</label>
                                            <textarea placeholder="e.g. Send screenshot of payment upon checkout." value={formData.instructions} onChange={(e) => setFormData({ ...formData, instructions: e.target.value })} rows={3} style={{ ...inputStyle, resize: 'vertical' }} />
                                        </div>

                                        {/* QR Upload  hidden for Cash/COD */}
                                        {!isCashMethod(formData.name) && (
                                            <div style={{ background: '#f8fafc', padding: '16px', borderRadius: '14px', border: '1.5px dashed #cbd5e1' }}>
                                                <label style={{ display: 'block', fontWeight: 800, fontSize: '0.82rem', marginBottom: '10px', color: '#334155' }}> QR Code Image</label>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                                                    {/* Preview box */}
                                                    <div style={{ width: '80px', height: '80px', borderRadius: '12px', background: '#e2e8f0', overflow: 'hidden', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid #cbd5e1' }}>
                                                        {formData.qr_url ? (
                                                            <img src={formData.qr_url} style={{ width: '100%', height: '100%', objectFit: 'contain' }} alt="QR Preview" onError={(e) => { e.currentTarget.style.display='none'; }} />
                                                        ) : (
                                                            <ImageIcon size={28} color="#94a3b8" />
                                                        )}
                                                    </div>
                                                    <div style={{ flex: 1 }}>
                                                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', padding: '8px 16px', borderRadius: '10px', background: isUploadingQR ? '#e2e8f0' : '#1C0505', color: isUploadingQR ? '#64748b' : '#F59E0B', fontWeight: 800, fontSize: '0.82rem', cursor: isUploadingQR ? 'not-allowed' : 'pointer' }}>
                                                            <Camera size={15} />
                                                            {isUploadingQR ? 'Processing' : 'Upload QR Code'}
                                                            <input type="file" accept="image/*" onChange={handleQRUpload} disabled={isUploadingQR} style={{ display: 'none' }} />
                                                        </label>
                                                        {formData.qr_url && !isUploadingQR && (
                                                            <button type="button" onClick={() => { setFormData(prev => ({ ...prev, qr_url: '' })); setUploadStatus(''); }} style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', marginLeft: '8px', padding: '8px 12px', borderRadius: '10px', border: 'none', background: '#fee2e2', color: '#ef4444', fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer' }}>
                                                                <X size={13} /> Remove
                                                            </button>
                                                        )}
                                                        {uploadStatus && (
                                                            <p style={{ margin: '6px 0 0', fontSize: '0.75rem', color: uploadStatus.startsWith('') ? '#ef4444' : '#B91C1C', fontWeight: 600 }}>{uploadStatus}</p>
                                                        )}
                                                        {!uploadStatus && (
                                                            <p style={{ margin: '6px 0 0', fontSize: '0.72rem', color: '#94a3b8' }}>PNG or JPG. Shown to customers during checkout.</p>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        )}

                                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                            <input type="checkbox" id="is_active_chk" checked={formData.is_active} onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })} style={{ width: '18px', height: '18px', accentColor: '#1C0505', cursor: 'pointer' }} />
                                            <label htmlFor="is_active_chk" style={{ fontWeight: 700, fontSize: '0.9rem', color: '#1C0505', cursor: 'pointer' }}>Enable this payment method for checkout</label>
                                        </div>
                                    </div>

                                    {/* Footer */}
                                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', padding: '16px 24px', borderTop: '1px solid #e2e8f0', background: 'white' }}>
                                        <button type="button" onClick={resetModal} style={{ padding: '10px 18px', borderRadius: '10px', border: '1px solid #cbd5e1', background: 'white', fontWeight: 700, cursor: 'pointer', fontFamily: 'Outfit, sans-serif' }}>Cancel</button>
                                        <button type="submit" disabled={isUploadingQR} style={{ padding: '10px 22px', borderRadius: '10px', border: 'none', background: isUploadingQR ? '#94a3b8' : '#1C0505', color: '#F59E0B', fontWeight: 900, cursor: isUploadingQR ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', gap: '8px', fontFamily: 'Outfit, sans-serif' }}>
                                            <Save size={16} /> {isUploadingQR ? 'Wait' : 'Save Method'}
                                        </button>
                                    </div>
                                </form>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        );
    };
    const StoreGeneralSettings = () => {
        const MAX_HERO_SLIDES = 4;
        const heroSlides = Array.isArray(storeSettings.banner_images) ? storeSettings.banner_images : [];
        const [heroUploading, setHeroUploading] = useState(false);
        const [logoUploading, setLogoUploading] = useState(false);

        const handleSave = async (e) => {
            e.preventDefault();
            const formData = new FormData(e.target);
            const settingsObj = {
                store_name: formData.get('storeName'),
                address: formData.get('address'),
                contact: formData.get('contact'),
                manual_status: formData.get('manualStatus'),
                open_time: formData.get('openTime'),
                close_time: formData.get('closeTime'),
                logo_url: storeSettings.logo_url || '/logo.png'
            };

            try {
                await persistStoreSettings(settingsObj);
                showMessage(' Store general settings updated successfully!');
            } catch (err) {
                showMessage(` Could not save settings: ${err.message}`);
            }
        };

        // Hero slides live in store_settings.banner_images and are capped at 4.
        const handleHeroUpload = async (fileList) => {
            const files = Array.from(fileList || []);
            if (files.length === 0) return;
            const room = MAX_HERO_SLIDES - heroSlides.length;
            if (room <= 0) {
                showMessage(`Maximum of ${MAX_HERO_SLIDES} hero slides. Remove one before adding another.`);
                return;
            }
            const toAdd = files.slice(0, room);
            if (files.length > room) {
                showMessage(`Only ${room} more hero slide(s) allowed (max ${MAX_HERO_SLIDES}).`);
            }
            setHeroUploading(true);
            try {
                const urls = [];
                for (const file of toAdd) {
                    urls.push(await uploadImage(file, 'hero-slides', { maxSize: 1400, quality: 0.85 }));
                }
                await persistStoreSettings({ banner_images: [...heroSlides, ...urls].slice(0, MAX_HERO_SLIDES) });
                showMessage('Hero slides updated!');
            } catch (err) {
                console.error(err);
                showMessage(`Hero slide upload failed: ${err.message}`);
            } finally {
                setHeroUploading(false);
            }
        };

        const handleHeroRemove = async (index) => {
            try {
                await persistStoreSettings({ banner_images: heroSlides.filter((_, i) => i !== index) });
                showMessage('Hero slide removed.');
            } catch (err) {
                showMessage(`Could not remove slide: ${err.message}`);
            }
        };

        // Replacement store logo: written straight to store_settings.logo_url so the public
        // header/footer pick it up on the next load.
        const handleLogoUpload = async (file) => {
            if (!file) return;
            setLogoUploading(true);
            try {
                const url = await uploadImage(file, 'logos', { maxSize: 512, quality: 0.9 });
                await persistStoreSettings({ logo_url: url });
                showMessage('Store logo updated!');
            } catch (err) {
                console.error(err);
                showMessage(`Logo upload failed: ${err.message}`);
            } finally {
                setLogoUploading(false);
            }
        };

        return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
                {/* General Settings Form */}
                <div style={{ background: 'white', padding: '28px', borderRadius: '20px', border: '1px solid #e2e8f0', boxShadow: '0 4px 20px rgba(0,0,0,0.03)' }}>
                    <h2 style={{ margin: '0 0 24px', fontSize: '1.4rem', fontWeight: 800, color: '#1C0505', fontFamily: 'Outfit, sans-serif' }}>
                         General Store Settings
                    </h2>
                    <form key={storeSettings.updated_at || storeSettings.id || 'init'} onSubmit={handleSave}>
                        {/* Store Logo */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '20px', flexWrap: 'wrap', paddingBottom: '24px', marginBottom: '24px', borderBottom: '1px solid #e2e8f0' }}>
                            <img
                                src={storeSettings.logo_url || '/logo.png'}
                                alt="Store logo"
                                style={{ height: '88px', width: '88px', borderRadius: '14px', border: '2px solid #F59E0B', background: 'white', objectFit: 'cover' }}
                                onError={(e) => { e.currentTarget.src = '/logo.png'; }}
                            />
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                <span style={{ fontWeight: 700, fontSize: '0.85rem' }}>Store Logo</span>
                                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '10px 18px', borderRadius: '12px', background: '#1C0505', color: '#F59E0B', fontWeight: 800, fontSize: '0.85rem', cursor: logoUploading ? 'wait' : 'pointer' }}>
                                        <input
                                            type="file"
                                            accept="image/*"
                                            disabled={logoUploading}
                                            onChange={(e) => { handleLogoUpload(e.target.files?.[0]); e.target.value = ''; }}
                                            style={{ display: 'none' }}
                                        />
                                        <Camera size={16} /> {logoUploading ? 'Uploading...' : 'Upload Logo'}
                                    </label>
                                    {storeSettings.logo_url && storeSettings.logo_url !== '/logo.png' && (
                                        <button
                                            type="button"
                                            onClick={() => persistStoreSettings({ logo_url: '/logo.png' })}
                                            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '10px 18px', borderRadius: '12px', background: 'white', color: '#dc2626', border: '1px solid #fecaca', fontWeight: 800, fontSize: '0.85rem', cursor: 'pointer' }}
                                        >
                                            Reset
                                        </button>
                                    )}
                                </div>
                                <span style={{ fontSize: '0.75rem', color: '#64748b' }}>Square image works best (PNG or JPG).</span>
                            </div>
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '20px' }}>
                            <div>
                                <label style={{ display: 'block', fontWeight: 700, fontSize: '0.85rem', marginBottom: '6px' }}>Store Name</label>
                                <input name="storeName" defaultValue={storeSettings.store_name} style={inputStyle} />
                            </div>
                            <div>
                                <label style={{ display: 'block', fontWeight: 700, fontSize: '0.85rem', marginBottom: '6px' }}>Address</label>
                                <input name="address" defaultValue={storeSettings.address} style={inputStyle} />
                            </div>
                            <div>
                                <label style={{ display: 'block', fontWeight: 700, fontSize: '0.85rem', marginBottom: '6px' }}>Contact Hotline</label>
                                <input name="contact" defaultValue={storeSettings.contact} style={inputStyle} />
                            </div>
                            <div>
                                <label style={{ display: 'block', fontWeight: 700, fontSize: '0.85rem', marginBottom: '6px' }}>Opening Time</label>
                                <input name="openTime" type="time" defaultValue={storeSettings.open_time} style={inputStyle} />
                            </div>
                            <div>
                                <label style={{ display: 'block', fontWeight: 700, fontSize: '0.85rem', marginBottom: '6px' }}>Closing Time</label>
                                <input name="closeTime" type="time" defaultValue={storeSettings.close_time} style={inputStyle} />
                            </div>
                            <div>
                                <label style={{ display: 'block', fontWeight: 700, fontSize: '0.85rem', marginBottom: '6px' }}>Manual Status</label>
                                <select name="manualStatus" defaultValue={storeSettings.manual_status} style={inputStyle}>
                                    <option value="auto">Auto (Hours Schedule)</option>
                                    <option value="open">Always Open</option>
                                    <option value="closed">Always Closed</option>
                                </select>
                            </div>
                        </div>

                        {/* Save Button */}
                        <button
                            type="submit"
                            style={{
                                marginTop: '32px',
                                padding: '14px 32px',
                                borderRadius: '14px',
                                background: '#1C0505',
                                color: '#F59E0B',
                                border: 'none',
                                fontWeight: 900,
                                fontSize: '1rem',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '10px',
                                boxShadow: '0 4px 15px rgba(185,28,28,0.25)'
                            }}
                        >
                            <Save size={18} /> Save Store Settings
                        </button>
                    </form>
                </div>

                {/* Hero Slides — landing page slideshow (max 4) */}
                <div style={{ background: 'white', padding: '28px', borderRadius: '20px', border: '1px solid #e2e8f0', boxShadow: '0 4px 20px rgba(0,0,0,0.03)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '16px', flexWrap: 'wrap' }}>
                        <div>
                            <h2 style={{ margin: 0, fontSize: '1.4rem', fontWeight: 800, color: '#1C0505', fontFamily: 'Outfit, sans-serif' }}> Hero Slides</h2>
                            <p style={{ margin: '4px 0 0', fontSize: '0.85rem', color: '#64748b' }}>Images shown on the landing page slideshow. Maximum of {MAX_HERO_SLIDES} images.</p>
                        </div>
                        <span style={{ fontWeight: 800, fontSize: '0.85rem', color: heroSlides.length >= MAX_HERO_SLIDES ? '#dc2626' : '#64748b', paddingTop: '6px' }}>
                            {heroSlides.length} / {MAX_HERO_SLIDES}
                        </span>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: '14px', marginTop: '20px' }}>
                        {heroSlides.map((url, idx) => (
                            <div key={`${url}-${idx}`} style={{ position: 'relative', borderRadius: '14px', overflow: 'hidden', border: '1px solid #e2e8f0', background: '#f8fafc', aspectRatio: '16 / 10' }}>
                                <img
                                    src={url}
                                    alt={`Hero slide ${idx + 1}`}
                                    style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                                    onError={(e) => { e.currentTarget.style.opacity = 0.25; }}
                                />
                                <span style={{ position: 'absolute', top: '8px', left: '8px', background: 'rgba(0,0,0,0.6)', color: 'white', fontSize: '0.7rem', fontWeight: 800, padding: '2px 8px', borderRadius: '999px' }}>{idx + 1}</span>
                                <button
                                    type="button"
                                    onClick={() => handleHeroRemove(idx)}
                                    title="Remove slide"
                                    style={{ position: 'absolute', top: '8px', right: '8px', width: '28px', height: '28px', borderRadius: '50%', border: 'none', background: '#dc2626', color: 'white', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 2px 8px rgba(0,0,0,0.25)' }}
                                >
                                    <X size={15} />
                                </button>
                            </div>
                        ))}

                        {heroSlides.length < MAX_HERO_SLIDES && (
                            <label
                                style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '8px', borderRadius: '14px', border: '2px dashed #cbd5e1', background: '#f8fafc', cursor: heroUploading ? 'wait' : 'pointer', aspectRatio: '16 / 10', color: '#64748b', fontWeight: 700, fontSize: '0.85rem' }}
                            >
                                <input
                                    type="file"
                                    accept="image/*"
                                    multiple
                                    disabled={heroUploading}
                                    onChange={(e) => { handleHeroUpload(e.target.files); e.target.value = ''; }}
                                    style={{ display: 'none' }}
                                />
                                <ImageIcon size={26} />
                                {heroUploading ? 'Uploading...' : 'Add Images'}
                            </label>
                        )}
                    </div>
                </div>
            </div>
        );
    };

    // 
    // MAIN LAYOUT RENDER - STEAK FACTORY BRAND THEME
    // 
    return (
        <div className="admin-shell" style={{ display: 'flex', minHeight: '100vh', background: '#FFF8F0', fontFamily: 'Outfit, sans-serif' }}>
            {/* Sidebar Navigation */}
            <aside className="admin-sidebar" style={{
                width: '260px',
                background: 'linear-gradient(160deg, #C41010 0%, #B50E0E 40%, #9B0C0C 100%)',
                color: 'white',
                padding: '28px 18px',
                position: 'fixed',
                height: '100vh',
                boxShadow: '4px 0 20px rgba(0,0,0,0.25)',
                zIndex: 100,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between'
            }}>
                <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '36px', paddingLeft: '6px' }}>
                        <img src={storeSettings.logo_url || "/logo.png"} alt="Logo" style={{ height: '42px', width: '42px', borderRadius: '8px', border: '2px solid #F59E0B', background: 'white', objectFit: 'cover' }} onError={(e) => { e.currentTarget.src = '/logo.png'; }} />
                        <div>
                            <div style={{ fontSize: '1.02rem', fontWeight: 900, color: '#F59E0B', lineHeight: 1.1 }}>Steak Factory</div>
                            <span style={{ fontSize: '0.68rem', color: 'rgba(255,255,255,0.65)', textTransform: 'uppercase', letterSpacing: '0.8px', fontWeight: 600 }}>Admin Portal</span>
                        </div>
                    </div>

                    <nav style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        <SidebarItem
                            icon={<Utensils size={18} />}
                            label="Menu Management"
                            active={activeTab === 'menu'}
                            onClick={() => switchTab('menu')}
                        />
                        <SidebarItem
                            icon={<ShoppingBag size={18} />}
                            label="Orders History"
                            active={activeTab === 'orders'}
                            onClick={() => switchTab('orders')}
                            badge={orders.filter(o => o.status === 'Pending').length}
                        />
                        <SidebarItem
                            icon={<BarChart2 size={18} />}
                            label="Sales Analytics"
                            active={activeTab === 'analytics'}
                            onClick={() => switchTab('analytics')}
                        />
                        <SidebarItem
                            icon={<Truck size={18} />}
                            label="Order Types"
                            active={activeTab === 'orderTypes'}
                            onClick={() => switchTab('orderTypes')}
                        />
                        <SidebarItem
                            icon={<CreditCard size={18} />}
                            label="Payment Methods"
                            active={activeTab === 'payment'}
                            onClick={() => switchTab('payment')}
                        />
                        <SidebarItem
                            icon={<Settings size={18} />}
                            label="General Settings"
                            active={activeTab === 'settings'}
                            onClick={() => switchTab('settings')}
                        />
                    </nav>
                </div>

                <button
                    onClick={handleLogout}
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                        background: 'rgba(255, 255, 255, 0.08)',
                        border: '1px solid rgba(255, 255, 255, 0.15)',
                        color: 'white',
                        padding: '12px 16px',
                        borderRadius: '12px',
                        cursor: 'pointer',
                        fontWeight: 700,
                        fontSize: '0.9rem',
                        transition: 'all 0.2s'
                    }}
                >
                    <LogOut size={18} /> Sign Out Admin
                </button>
            </aside>

            {/* Main Workspace Area */}
            <main className="admin-main" style={{ marginLeft: '260px', flex: 1, padding: '32px 40px', maxWidth: '1280px' }}>
                {/* New-order alarm — keeps ringing until stopped */}
                {orderAlarm && (
                    <div style={{
                        position: 'fixed',
                        top: '20px',
                        left: '58%',
                        transform: 'translateX(-50%)',
                        background: '#DC2626',
                        color: 'white',
                        padding: '12px 18px',
                        borderRadius: '14px',
                        zIndex: 6000,
                        fontWeight: 800,
                        boxShadow: '0 12px 30px rgba(0,0,0,0.25)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '12px'
                    }}>
                        <Bell size={18} />
                        <span>New order received!</span>
                        <button
                            type="button"
                            onClick={stopOrderAlarm}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: 'white', color: '#DC2626', border: 'none', borderRadius: '10px', padding: '6px 14px', fontWeight: 900, fontSize: '0.82rem', cursor: 'pointer' }}
                        >
                            <X size={14} /> Stop
                        </button>
                    </div>
                )}

                {/* Notification Banner */}
                {message && (
                    <div style={{
                        position: 'fixed',
                        top: orderAlarm ? '86px' : '20px',
                        left: '58%',
                        transform: 'translateX(-50%)',
                        background: /error|could not|not saved|not to the database|not from the database/i.test(message) ? '#ef4444' : '#B91C1C',
                        color: 'white',
                        padding: '12px 24px',
                        borderRadius: '14px',
                        zIndex: 5000,
                        fontWeight: 800,
                        boxShadow: '0 12px 30px rgba(0,0,0,0.2)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px'
                    }}>
                        {message}
                    </div>
                )}

                {/* Top Header Bar */}
                <header style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: '28px',
                    background: 'white',
                    padding: '16px 28px',
                    borderRadius: '18px',
                    border: '1px solid #F0E8E4',
                    boxShadow: '0 4px 15px rgba(185,28,28,0.05)'
                }}>
                    <div>
                        <h1 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 900, color: '#1C0505', fontFamily: 'Outfit, sans-serif' }}>
                            {activeTab === 'menu' && 'Product Catalog Editor'}
                            {activeTab === 'orders' && 'Customer Orders'}
                            {activeTab === 'analytics' && 'Sales Analytics'}
                            {activeTab === 'orderTypes' && 'Order & Fulfillment Methods'}
                            {activeTab === 'payment' && 'Payment Methods'}
                            {activeTab === 'settings' && 'Store General Settings'}
                        </h1>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                        <span style={{
                            padding: '6px 14px', borderRadius: '20px', fontSize: '0.78rem', fontWeight: 800,
                            background: 'rgba(185,28,28,0.08)', color: '#B91C1C'
                        }}>
                            Steak Factory
                        </span>
                        <a href="/" target="_blank" rel="noreferrer" style={{ display: 'flex', alignItems: 'center', gap: '6px', background: 'linear-gradient(135deg,#DC2626 0%,#B91C1C 100%)', color: '#fff', textDecoration: 'none', padding: '8px 16px', borderRadius: '12px', fontSize: '0.82rem', fontWeight: 800 }}>
                            <span>View Live Store</span> <ExternalLink size={14} />
                        </a>
                    </div>
                </header>

                {/* Tab Views */}
                {activeTab === 'menu' && <MenuManager />}
                {activeTab === 'orders' && <OrderHistory />}
                {activeTab === 'analytics' && <SalesAnalytics />}
                {activeTab === 'orderTypes' && <OrderTypeManager />}
                {activeTab === 'payment' && <PaymentSettings />}
                {activeTab === 'settings' && <StoreGeneralSettings />}
            </main>
        </div>
    );
};

const SidebarItem = ({ icon, label, active, onClick, badge }) => (
    <button onClick={onClick} style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '11px 16px',
        background: active ? '#F59E0B' : 'transparent',
        color: active ? '#1C0505' : 'rgba(255,255,255,0.85)',
        border: 'none', borderRadius: '12px', cursor: 'pointer', fontSize: '0.9rem', fontWeight: active ? 800 : 600,
        textAlign: 'left', width: '100%', transition: 'all 0.2s ease',
        boxShadow: active ? '0 4px 15px rgba(245,158,11,0.4)' : 'none'
    }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            {icon} <span>{label}</span>
        </div>
        {badge > 0 && (
            <span style={{
                background: active ? '#1C0505' : '#ef4444',
                color: active ? '#F59E0B' : 'white',
                padding: '2px 8px', borderRadius: '10px', fontSize: '0.72rem', fontWeight: 800
            }}>
                {badge}
            </span>
        )}
    </button>
);

const inputStyle = { width: '100%', padding: '10px 14px', borderRadius: '10px', border: '1.5px solid #E7E0DC', outline: 'none', fontSize: '0.92rem', fontFamily: 'Inter, sans-serif', color: '#1C1917', background: '#fff' };

// ========== SALES ANALYTICS COMPONENT ==========
const SalesAnalytics = () => {
    const [orders, setOrders] = useState([]);
    const [items, setItems] = useState([]);
    const [dateRange, setDateRange] = useState('30');

    useEffect(() => {
        const reload = () => {
            const savedOrders = localStorage.getItem('orders');
            const savedItems = localStorage.getItem('menuItems');
            if (savedOrders) setOrders(JSON.parse(savedOrders));
            if (savedItems) setItems(JSON.parse(savedItems));
        };
        reload();
        window.addEventListener('orders_updated', reload);
        window.addEventListener('store_data_updated', reload);
        return () => {
            window.removeEventListener('orders_updated', reload);
            window.removeEventListener('store_data_updated', reload);
        };
    }, []);

    // Store visits (one per browser per day), recorded by the storefront
    const [visits, setVisits] = useState([]);
    const [visitsError, setVisitsError] = useState('');
    useEffect(() => {
        const fetchVisits = async () => {
            const since = new Date();
            since.setDate(since.getDate() - parseInt(dateRange) + 1);
            const { data, error } = await supabase
                .from('store_visits')
                .select('visit_date, ordered')
                .gte('visit_date', since.toLocaleDateString('en-CA'))
                .limit(100000);
            if (error) {
                setVisitsError(error.message);
                return;
            }
            setVisitsError('');
            setVisits(data || []);
        };
        fetchVisits();
    }, [dateRange]);

    const totalVisits = visits.length;
    const orderedVisits = visits.filter(v => v.ordered).length;
    const browsedOnlyVisits = totalVisits - orderedVisits;
    const conversionRate = totalVisits > 0 ? (orderedVisits / totalVisits) * 100 : 0;

    // Orders store total_amount / timestamp; older local copies may use total / created_at
    const orderTotal = (o) => Number(o.total_amount ?? o.total) || 0;
    const orderDate = (o) => o.timestamp || o.created_at;

    // Filter orders by date range
    const now = new Date();
    const rangeMs = parseInt(dateRange) * 24 * 60 * 60 * 1000;
    const filteredOrders = orders.filter(o => {
        if (!orderDate(o)) return true;
        return (now - new Date(orderDate(o))) <= rangeMs;
    });

    // Stats computation
    const completedOrders = filteredOrders.filter(o => o.status === 'Completed' || o.status === 'Confirmed');
    const pendingOrders = filteredOrders.filter(o => o.status === 'Pending');
    const cancelledOrders = filteredOrders.filter(o => o.status === 'Cancelled');

    const totalRevenue = completedOrders.reduce((sum, o) => sum + orderTotal(o), 0);
    const avgOrderValue = completedOrders.length > 0 ? totalRevenue / completedOrders.length : 0;
    const totalItems = completedOrders.reduce((sum, o) => sum + (o.items ? o.items.length : 0), 0);

    // Daily sales for chart
    const dailySales = {};
    const daysToShow = Math.min(parseInt(dateRange), 30);
    for (let i = daysToShow - 1; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(d.getDate() - i);
        const key = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
        dailySales[key] = 0;
    }
    completedOrders.forEach(o => {
        if (!orderDate(o)) return;
        const d = new Date(orderDate(o));
        const key = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
        if (dailySales[key] !== undefined) {
            dailySales[key] += orderTotal(o);
        }
    });
    const maxDailySale = Math.max(...Object.values(dailySales), 1);

    // Top products
    const productCount = {};
    completedOrders.forEach(o => {
        if (!o.items) return;
        o.items.forEach(item => {
            // Items are saved as text like "Chicken Breast (x2) - Box A (...)"
            const match = typeof item === 'string' ? item.match(/^(.*?) (x(d+))/) : null;
            const name = match ? match[1] : (item.name || (typeof item === 'string' ? item : 'Unknown'));
            const qty = match ? Number(match[2]) : (item.quantity || 1);
            productCount[name] = (productCount[name] || 0) + qty;
        });
    });
    const topProducts = Object.entries(productCount)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8);
    const maxProductCount = topProducts.length > 0 ? topProducts[0][1] : 1;

    // Order type breakdown
    const orderTypeCount = {};
    filteredOrders.forEach(o => {
        const type = o.order_type || o.orderType || 'Unknown';
        orderTypeCount[type] = (orderTypeCount[type] || 0) + 1;
    });

    const statCardStyle = (gradient) => ({
        background: gradient,
        borderRadius: '20px',
        padding: '22px 24px',
        color: 'white',
        boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
        position: 'relative',
        overflow: 'hidden'
    });

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
            {/* Date Range Filter */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', background: 'white', padding: '14px 20px', borderRadius: '16px', border: '1px solid #e2e8f0' }}>
                <span style={{ fontWeight: 800, fontSize: '0.88rem', color: '#475569' }}>Date Range:</span>
                {['7', '14', '30', '90'].map(d => (
                    <button
                        key={d}
                        onClick={() => setDateRange(d)}
                        style={{
                            padding: '8px 18px',
                            borderRadius: '12px',
                            border: dateRange === d ? '2px solid #0c250d' : '1px solid #cbd5e1',
                            background: dateRange === d ? '#1C0505' : 'white',
                            color: dateRange === d ? '#F59E0B' : '#475569',
                            fontWeight: 800,
                            fontSize: '0.82rem',
                            cursor: 'pointer',
                            transition: 'all 0.2s ease'
                        }}
                    >
                        {d} Days
                    </button>
                ))}
            </div>

            {/* Stats Cards */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '16px' }}>
                <div style={statCardStyle('linear-gradient(135deg, #059669 0%, #10b981 100%)')}>
                    <div style={{ opacity: 0.12, position: 'absolute', right: -8, top: -8 }}><DollarSign size={80} /></div>
                    <div style={{ fontSize: '0.78rem', fontWeight: 700, opacity: 0.85, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Total Revenue</div>
                    <div style={{ fontSize: '1.6rem', fontWeight: 900, marginTop: '6px' }}>₱{totalRevenue.toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
                    <div style={{ fontSize: '0.75rem', marginTop: '4px', opacity: 0.8 }}>{completedOrders.length} completed orders</div>
                </div>
                <div style={statCardStyle('linear-gradient(135deg, #0284c7 0%, #38bdf8 100%)')}>
                    <div style={{ opacity: 0.12, position: 'absolute', right: -8, top: -8 }}><ShoppingBag size={80} /></div>
                    <div style={{ fontSize: '0.78rem', fontWeight: 700, opacity: 0.85, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Total Orders</div>
                    <div style={{ fontSize: '1.6rem', fontWeight: 900, marginTop: '6px' }}>{filteredOrders.length}</div>
                    <div style={{ fontSize: '0.75rem', marginTop: '4px', opacity: 0.8 }}>{pendingOrders.length} pending</div>
                </div>
                <div style={statCardStyle('linear-gradient(135deg, #7c3aed 0%, #a78bfa 100%)')}>
                    <div style={{ opacity: 0.12, position: 'absolute', right: -8, top: -8 }}><TrendingUp size={80} /></div>
                    <div style={{ fontSize: '0.78rem', fontWeight: 700, opacity: 0.85, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Avg Order Value</div>
                    <div style={{ fontSize: '1.6rem', fontWeight: 900, marginTop: '6px' }}>₱{avgOrderValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                    <div style={{ fontSize: '0.75rem', marginTop: '4px', opacity: 0.8 }}>{totalItems} items sold</div>
                </div>
                <div style={statCardStyle('linear-gradient(135deg, #dc2626 0%, #f87171 100%)')}>
                    <div style={{ opacity: 0.12, position: 'absolute', right: -8, top: -8 }}><Activity size={80} /></div>
                    <div style={{ fontSize: '0.78rem', fontWeight: 700, opacity: 0.85, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Cancelled</div>
                    <div style={{ fontSize: '1.6rem', fontWeight: 900, marginTop: '6px' }}>{cancelledOrders.length}</div>
                    <div style={{ fontSize: '0.75rem', marginTop: '4px', opacity: 0.8 }}>
                        {filteredOrders.length > 0 ? ((cancelledOrders.length / filteredOrders.length) * 100).toFixed(1) : 0}% rate
                    </div>
                </div>
            </div>

            {/* Store Visits: ordered vs. browsed only */}
            <div style={{ background: 'white', borderRadius: '20px', padding: '24px', border: '1px solid #e2e8f0', boxShadow: '0 4px 15px rgba(0,0,0,0.04)' }}>
                <h3 style={{ margin: '0 0 4px', fontSize: '1rem', fontWeight: 900, color: '#1C0505', fontFamily: 'Outfit, sans-serif' }}>
                    Store Visits (last {dateRange} days)
                </h3>
                <p style={{ margin: '0 0 18px', fontSize: '0.78rem', color: '#64748b' }}>
                    Each visitor is counted once per day. A visit counts as "ordered" when that visitor sent an order.
                </p>
                {visitsError ? (
                    <div style={{ fontSize: '0.85rem', color: '#dc2626', fontWeight: 700 }}>Could not load store visits: {visitsError}</div>
                ) : (
                    <>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '14px', marginBottom: '18px' }}>
                            {[
                                { label: 'Total Visits', value: totalVisits, sub: 'store visitors', color: '#1C0505', bg: '#f1f5f9', icon: <Users size={18} /> },
                                { label: 'Visited & Ordered', value: orderedVisits, sub: 'sent an order', color: '#B91C1C', bg: '#ecfdf5', icon: <ShoppingBag size={18} /> },
                                { label: 'Visited Only', value: browsedOnlyVisits, sub: 'browsed, no order', color: '#d97706', bg: '#fffbeb', icon: <Eye size={18} /> },
                                { label: 'Conversion Rate', value: `${conversionRate.toFixed(1)}%`, sub: 'visitors who ordered', color: '#7c3aed', bg: '#f5f3ff', icon: <TrendingUp size={18} /> }
                            ].map(s => (
                                <div key={s.label} style={{ background: s.bg, borderRadius: '14px', padding: '14px 16px' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: s.color, fontSize: '0.75rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                                        {s.icon} {s.label}
                                    </div>
                                    <div style={{ fontSize: '1.6rem', fontWeight: 900, color: s.color, marginTop: '6px' }}>{s.value}</div>
                                    <div style={{ fontSize: '0.75rem', color: '#64748b' }}>{s.sub}</div>
                                </div>
                            ))}
                        </div>
                        {/* Ordered vs. visited-only split */}
                        <div style={{ display: 'flex', height: '14px', borderRadius: '8px', overflow: 'hidden', background: '#e2e8f0' }}>
                            {totalVisits > 0 && (
                                <>
                                    <div title={`Ordered: ${orderedVisits}`} style={{ width: `${(orderedVisits / totalVisits) * 100}%`, background: '#B91C1C' }} />
                                    <div title={`Visited only: ${browsedOnlyVisits}`} style={{ width: `${(browsedOnlyVisits / totalVisits) * 100}%`, background: '#f59e0b' }} />
                                </>
                            )}
                        </div>
                        <div style={{ display: 'flex', gap: '16px', marginTop: '8px', fontSize: '0.75rem', color: '#475569', fontWeight: 700, flexWrap: 'wrap' }}>
                            <span><span style={{ display: 'inline-block', width: '10px', height: '10px', borderRadius: '3px', background: '#B91C1C', marginRight: '6px' }} />Ordered</span>
                            <span><span style={{ display: 'inline-block', width: '10px', height: '10px', borderRadius: '3px', background: '#f59e0b', marginRight: '6px' }} />Visited only</span>
                            {totalVisits === 0 && <span style={{ color: '#94a3b8' }}>No visits recorded yet in this period.</span>}
                        </div>
                    </>
                )}
            </div>

            {/* Charts Row */}
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '20px' }}>
                {/* Daily Sales Bar Chart */}
                <div style={{ background: 'white', borderRadius: '20px', padding: '24px', border: '1px solid #e2e8f0', boxShadow: '0 4px 15px rgba(0,0,0,0.04)' }}>
                    <h3 style={{ margin: '0 0 20px', fontSize: '1rem', fontWeight: 900, color: '#1C0505', fontFamily: 'Outfit, sans-serif' }}>
                        Daily Sales Revenue
                    </h3>
                    <div style={{ display: 'flex', alignItems: 'flex-end', gap: '3px', height: '200px', padding: '0 4px' }}>
                        {Object.entries(dailySales).map(([day, amount]) => (
                            <div key={day} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', height: '100%', justifyContent: 'flex-end' }}>
                                <div
                                    style={{
                                        width: '100%',
                                        maxWidth: '32px',
                                        height: `${Math.max((amount / maxDailySale) * 100, 2)}%`,
                                        background: amount > 0 
                                            ? 'linear-gradient(180deg, #059669 0%, #10b981 100%)' 
                                            : '#e2e8f0',
                                        borderRadius: '6px 6px 2px 2px',
                                        transition: 'height 0.5s ease',
                                        minHeight: '4px',
                                        position: 'relative'
                                    }}
                                    title={`${day}: ₱${amount.toLocaleString()}`}
                                />
                                <span style={{ fontSize: '0.55rem', color: '#94a3b8', fontWeight: 700, transform: 'rotate(-45deg)', transformOrigin: 'center', whiteSpace: 'nowrap' }}>
                                    {day}
                                </span>
                            </div>
                        ))}
                    </div>
                </div>

                {/* Order Status Distribution */}
                <div style={{ background: 'white', borderRadius: '20px', padding: '24px', border: '1px solid #e2e8f0', boxShadow: '0 4px 15px rgba(0,0,0,0.04)' }}>
                    <h3 style={{ margin: '0 0 20px', fontSize: '1rem', fontWeight: 900, color: '#1C0505', fontFamily: 'Outfit, sans-serif' }}>
                        Order Status
                    </h3>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                        {[
                            { label: 'Completed', count: completedOrders.length, color: '#B91C1C', bg: '#ecfdf5' },
                            { label: 'Pending', count: pendingOrders.length, color: '#d97706', bg: '#fffbeb' },
                            { label: 'Cancelled', count: cancelledOrders.length, color: '#dc2626', bg: '#fef2f2' }
                        ].map(s => (
                            <div key={s.label}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                                    <span style={{ fontSize: '0.82rem', fontWeight: 700, color: s.color }}>{s.label}</span>
                                    <span style={{ fontSize: '0.82rem', fontWeight: 900, color: s.color }}>{s.count}</span>
                                </div>
                                <div style={{ height: '10px', background: '#f1f5f9', borderRadius: '999px', overflow: 'hidden' }}>
                                    <div style={{
                                        height: '100%',
                                        width: `${filteredOrders.length > 0 ? (s.count / filteredOrders.length) * 100 : 0}%`,
                                        background: s.color,
                                        borderRadius: '999px',
                                        transition: 'width 0.6s ease'
                                    }} />
                                </div>
                            </div>
                        ))}
                    </div>

                    {/* Order Type Breakdown */}
                    <h4 style={{ margin: '24px 0 12px', fontSize: '0.88rem', fontWeight: 800, color: '#475569' }}>By Order Type</h4>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        {Object.entries(orderTypeCount).map(([type, count]) => (
                            <div key={type} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', background: '#f8fafc', borderRadius: '10px' }}>
                                <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#334155', textTransform: 'capitalize' }}>{type}</span>
                                <span style={{ background: '#1C0505', color: '#F59E0B', padding: '2px 10px', borderRadius: '8px', fontSize: '0.75rem', fontWeight: 900 }}>{count}</span>
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            {/* Top Products */}
            <div style={{ background: 'white', borderRadius: '20px', padding: '24px', border: '1px solid #e2e8f0', boxShadow: '0 4px 15px rgba(0,0,0,0.04)' }}>
                <h3 style={{ margin: '0 0 20px', fontSize: '1rem', fontWeight: 900, color: '#1C0505', fontFamily: 'Outfit, sans-serif' }}>
                    Top Selling Products
                </h3>
                {topProducts.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '40px 20px', color: '#94a3b8', fontSize: '0.9rem' }}>
                        No sales data available for this period
                    </div>
                ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        {topProducts.map(([name, count], idx) => (
                            <div key={name} style={{ display: 'flex', alignItems: 'center', gap: '14px', padding: '12px 16px', background: idx === 0 ? 'linear-gradient(135deg, rgba(249,183,0,0.08) 0%, rgba(249,183,0,0.02) 100%)' : '#f8fafc', borderRadius: '14px', border: idx === 0 ? '1.5px solid rgba(249,183,0,0.3)' : '1px solid #e2e8f0' }}>
                                <div style={{
                                    width: '32px',
                                    height: '32px',
                                    borderRadius: '10px',
                                    background: idx === 0 ? '#F59E0B' : idx === 1 ? '#94a3b8' : idx === 2 ? '#cd7f32' : '#e2e8f0',
                                    color: idx < 3 ? 'white' : '#64748b',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    fontWeight: 900,
                                    fontSize: '0.85rem',
                                    flexShrink: 0
                                }}>
                                    {idx + 1}
                                </div>
                                <div style={{ flex: 1, minWidth: 0 }}>
                                    <div style={{ fontWeight: 800, fontSize: '0.9rem', color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</div>
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                    <div style={{ width: '120px', height: '8px', background: '#e2e8f0', borderRadius: '999px', overflow: 'hidden' }}>
                                        <div style={{
                                            height: '100%',
                                            width: `${(count / maxProductCount) * 100}%`,
                                            background: idx === 0 ? '#F59E0B' : 'linear-gradient(90deg, #059669, #10b981)',
                                            borderRadius: '999px',
                                            transition: 'width 0.5s ease'
                                        }} />
                                    </div>
                                    <span style={{ fontWeight: 900, fontSize: '0.88rem', color: '#B91C1C', minWidth: '40px', textAlign: 'right' }}>{count} sold</span>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
};

export default AdminDashboard;



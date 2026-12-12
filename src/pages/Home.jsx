import React, { useState, useEffect, useRef } from 'react';
import {
  ShoppingBag, Plus, Minus, X, MessageSquare,
  MapPin, Phone, ChevronLeft, ChevronRight, Truck, Store,
  CheckCircle, Copy, ArrowLeft, Package, Users,
  Info, Flame, Clock, CreditCard, Wallet, ZoomIn
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { supabase } from '../supabaseClient';
import { recordStoreVisit, markVisitOrdered } from '../visitTracking';
import { loadDeliveryConfig, regionFee, DELIVERY_REGIONS, FREE_DELIVERY_REGION_ID } from '../deliveryDistance';

/* ─── Messenger Page ID ───────────────────────────────────── */
const MESSENGER_PAGE_ID = 'SteakSupplier';

const DEFAULT_HERO_SLIDES = [
  '/hero.jpg',
  '/hero-banner.png',
  'https://images.unsplash.com/photo-1603048588665-791ca8aea617?auto=format&fit=crop&w=1000&q=80',
  'https://images.unsplash.com/photo-1544025162-d76694265947?auto=format&fit=crop&w=1000&q=80',
];

/* ─── Retail menu (shown in the Order Retail section) ─────── */
const RETAIL_ITEMS = [
  { id: 'retail-marbled-flatiron', name: 'Marbled Flatiron', description: '5 cuts (approx. 50g per cut)', price: 1450, unit: '/kilo', image: '', out_of_stock: false },
  { id: 'retail-angus-ribeye', name: 'Angus Ribeye', description: '500g per pack only (approx. 1 cut)', price: 1950, unit: '/500g', image: '', out_of_stock: false },
  { id: 'retail-butteraged-tbone', name: 'Butteraged T-Bone', description: '4 cuts', price: 1499, unit: '/kilo', image: '', out_of_stock: false },
  { id: 'retail-rounded-ribeye', name: 'Rounded Ribeye', description: '4 cuts (approx. 50g per cut)', price: 2499, unit: '/kilo', image: '', out_of_stock: false },
  { id: 'retail-wagyu-cubes', name: 'Wagyu Cubes', description: '1 kilo per pack (50–70 pcs per pack)', price: 1399, unit: '/kilo', image: '', out_of_stock: false },
  { id: 'retail-marbled-striploin', name: 'Marbled Striploin', description: '2 cuts / 3 cuts / 4 cuts', price: 1600, unit: '/kilo', image: '', out_of_stock: false },
];

/* ─── Statics ─────────────────────────────────────────────── */
const STEPS = { LANDING: 'landing', ORDER_TYPE: 'orderType', CATALOG: 'catalog', RECEIPT: 'receipt' };
const ORDER_MODES = {
  retail: {
    label: 'ORDER RETAIL',
    desc: 'Perfect for personal use. Fresh premium steaks delivered to your door.',
    note: 'FREE DELIVERY around Metro Manila',
    icon: <Store size={28} />,
  },
  wholesale: {
    label: 'ORDER WHOLESALE',
    desc: 'Supply-grade cuts for restaurants, hotels and meat shops.',
    note: 'Minimum order: 20 kg',
    icon: <Truck size={28} />,
  },
};

/* Products uploaded in Admin are tagged with one of these order-type categories. */
const RETAIL_CATEGORY_NAME = 'Order Retail';
const WHOLESALE_CATEGORY_NAME = 'Order Wholesale';

/* ─── Helpers ─────────────────────────────────────────────── */
const fmt = (n) => `₱${Number(n).toLocaleString('en-PH', { minimumFractionDigits: 0 })}`;

// Cash methods (Cash on Delivery) don't require a payment reference number.
// Note: exclude e-wallets whose names contain "cash" (e.g. GCash).
const isCashPaymentName = (name) => {
  const lower = (name || '').toLowerCase().trim();
  if (lower.includes('gcash') || lower.includes('maya')) return false;
  return lower.includes('cash') || lower.includes('cod');
};

// Fallback QR image for e-wallet payments that have no uploaded QR code.
const paymentQrSrc = (pay) => {
  if (pay?.qr_url) return pay.qr_url;
  const data = `${pay?.name || 'Payment'}: ${pay?.account_number || ''}${pay?.account_name ? ` (${pay.account_name})` : ''}`;
  return `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(data)}`;
};

const startCopy = (text) => {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:absolute;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    if (ok) return Promise.resolve(true);
  } catch {}
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text).then(() => true, () => false);
  return Promise.resolve(false);
};

/* ═══════════════════════════════════════════════════════════
   HOME COMPONENT
═══════════════════════════════════════════════════════════ */
export default function Home() {
  /* ── App state ─────────────────────────────────────────── */
  const [step, setStep] = useState(STEPS.LANDING);
  const [orderMode, setOrderMode] = useState(null); // 'retail' | 'wholesale'

  /* ── Data ──────────────────────────────────────────────── */
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  /* ── Cart ──────────────────────────────────────────────── */
  const [cart, setCart] = useState([]);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState(null);

  /* ── Checkout ──────────────────────────────────────────── */
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [orderType, setOrderType] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [paymentSettings, setPaymentSettings] = useState([]);
  const [customer, setCustomer] = useState({
    name: '', phone: '', address: '', region: '', landmark: '', pickup_time: '', reference: '',
  });

  /* ── Checkout wizard (1: order type, 2: details, 3: payment, 4: reference) ── */
  const [checkoutStep, setCheckoutStep] = useState(1);
  const [qrZoom, setQrZoom] = useState(false);
  const [copiedField, setCopiedField] = useState('');

  /* ── Receipt ───────────────────────────────────────────── */
  const [sentOrder, setSentOrder] = useState(null);
  const [receiptCopied, setReceiptCopied] = useState(false);

  /* ── Hero Slideshow (desktop) ──────────────────────────── */
  const [heroSlides, setHeroSlides] = useState(DEFAULT_HERO_SLIDES);
  const [activeSlide, setActiveSlide] = useState(0);

  /* ── Store logo (editable in Admin) ────────────────────── */
  const [logoUrl, setLogoUrl] = useState('/logo.png');

  /* ── Store details from General Settings (editable in Admin) ── */
  const [storeInfo, setStoreInfo] = useState({
    store_name: 'Steak Factory',
    address: 'Caltex Road, Banaba South, Batangas City',
    contact: '09947246294 / 09949314800',
    open_time: '08:00',
    close_time: '23:00',
    manual_status: 'auto',
  });

  /* ── Free Shipping Delivery (editable in Admin Orders) ─── */
  const [freeShipping, setFreeShipping] = useState({
    enabled: true,
    note: 'FREE DELIVERY around Metro Manila',
    minAmount: 0,
  });

  /* ── Region-based delivery (editable in Admin) ── */
  const [deliveryConfig, setDeliveryConfig] = useState(null);

  const catalogRef = useRef(null);

  /* ── Draggable Messenger FAB ───────────────────────────── */
  const messengerRef = useRef(null);
  const messengerDragRef = useRef({ active: false, moved: false, startX: 0, startY: 0, origLeft: 0, origTop: 0 });
  const [messengerPos, setMessengerPos] = useState(() => {
    try {
      const saved = localStorage.getItem('messengerFabPos');
      return saved ? JSON.parse(saved) : null;
    } catch { return null; }
  });
  const messengerPosRef = useRef(messengerPos);

  const handleMessengerDown = (e) => {
    const el = messengerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    messengerDragRef.current = {
      active: true, moved: false,
      startX: e.clientX, startY: e.clientY,
      origLeft: rect.left, origTop: rect.top,
    };
    try { el.setPointerCapture(e.pointerId); } catch {}
  };

  const handleMessengerMove = (e) => {
    const d = messengerDragRef.current;
    if (!d.active) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) d.moved = true;
    const el = messengerRef.current;
    const w = el?.offsetWidth || 0;
    const h = el?.offsetHeight || 0;
    const left = Math.min(Math.max(d.origLeft + dx, 6), window.innerWidth - w - 6);
    const top = Math.min(Math.max(d.origTop + dy, 6), window.innerHeight - h - 6);
    const pos = { left, top };
    messengerPosRef.current = pos;
    setMessengerPos(pos);
  };

  const handleMessengerUp = (e) => {
    const el = messengerRef.current;
    messengerDragRef.current.active = false;
    try { el?.releasePointerCapture(e.pointerId); } catch {}
    if (messengerDragRef.current.moved && messengerPosRef.current) {
      try { localStorage.setItem('messengerFabPos', JSON.stringify(messengerPosRef.current)); } catch {}
    }
  };

  const handleMessengerClick = (e) => {
    if (messengerDragRef.current.moved) {
      e.preventDefault();
      messengerDragRef.current.moved = false;
    }
  };

  /* ── Track visit ───────────────────────────────────────── */
  useEffect(() => { recordStoreVisit(); }, []);

  /* ── Auto-advance hero slideshow ───────────────────────── */
  useEffect(() => {
    if (step !== STEPS.LANDING || heroSlides.length <= 1) return;
    const timer = setInterval(() => {
      setActiveSlide(prev => (prev + 1) % heroSlides.length);
    }, 4500);
    return () => clearInterval(timer);
  }, [step, heroSlides.length]);

  /* ── Load products & store data ────────────────────────── */
  useEffect(() => {
    const load = async () => {
      setIsLoading(true);
      try {
        const [{ data: items }, { data: pays }, { data: settings }, { data: freeRow }, { data: cats }, { data: payRow }] = await Promise.all([
          supabase.from('menu_items').select('*').order('sort_order', { ascending: true }),
          supabase.from('payment_settings').select('*').eq('is_active', true),
          supabase.from('store_settings').select('banner_images, logo_url, store_name, address, contact, open_time, close_time, manual_status').order('updated_at', { ascending: false }).limit(1).maybeSingle(),
          supabase.from('delivery_locations').select('*').eq('id', '__free_shipping__').maybeSingle(),
          supabase.from('categories').select('id, name'),
          supabase.from('delivery_locations').select('name').eq('id', '__payments__').maybeSingle(),
        ]);
        if (items) setProducts(items);
        if (cats) setCategories(cats);
        if (Array.isArray(settings?.banner_images) && settings.banner_images.length > 0) {
          setHeroSlides(settings.banner_images);
        }
        if (settings?.logo_url) setLogoUrl(settings.logo_url);
        if (settings) setStoreInfo(prev => ({
          store_name: (settings.store_name || prev.store_name).trim(),
          address: (settings.address || prev.address).trim(),
          contact: (settings.contact || prev.contact).trim(),
          // Postgres TIME is returned as "08:00:00" — show only "08:00".
          open_time: settings.open_time ? String(settings.open_time).slice(0, 5) : prev.open_time,
          close_time: settings.close_time ? String(settings.close_time).slice(0, 5) : prev.close_time,
          manual_status: settings.manual_status || prev.manual_status,
        }));
        if (freeRow) {
          try {
            const parsed = JSON.parse(freeRow.name);
            setFreeShipping({
              enabled: Boolean(parsed.enabled),
              note: parsed.note || 'FREE DELIVERY around Metro Manila',
              minAmount: Number(freeRow.charge ?? parsed.minAmount ?? 0),
            });
          } catch { /* ignore malformed config */ }
        }
        // Prefer the public payment mirror (holds uploaded QR codes), then the
        // payment_settings table, then the built-in defaults.
        let publicPays = null;
        if (payRow?.name) {
          try {
            const parsed = JSON.parse(payRow.name);
            if (Array.isArray(parsed)) {
              const active = parsed.filter(p => p.is_active !== false);
              if (active.length) publicPays = active;
            }
          } catch { /* ignore malformed config */ }
        }
        if (publicPays) setPaymentSettings(publicPays);
        else if (pays && pays.length) setPaymentSettings(pays);
        else setPaymentSettings([
          { id: 'gcash', name: 'GCash', account_number: '', account_name: '' },
          { id: 'cod',   name: 'Cash on Delivery', account_number: '', account_name: '' },
        ]);
        setDeliveryConfig(await loadDeliveryConfig());
      } finally {
        setIsLoading(false);
      }
    };
    load();

    // Realtime
    const ch = supabase.channel('sf-public')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'menu_items' }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'delivery_locations' }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'store_settings' }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payment_settings' }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'categories' }, load)
      .subscribe();
    return () => supabase.removeChannel(ch);
  }, []);

  /* ── Computed ──────────────────────────────────────────── */
  const cartCount = cart.reduce((s, i) => s + i.qty, 0);
  const cartSubtotal = cart.reduce((s, i) => s + i.price * i.qty, 0);

  // Products uploaded in Admin carry an "Order Retail" / "Order Wholesale" category.
  // Show only the ones matching the chosen order mode; keep the built-in list as a fallback.
  const modeCategoryIds = categories
    .filter(c => c.name === (orderMode === 'retail' ? RETAIL_CATEGORY_NAME : WHOLESALE_CATEGORY_NAME))
    .map(c => c.id);
  const sourceProducts = modeCategoryIds.length
    ? products.filter(p => modeCategoryIds.includes(p.category_id))
    : (orderMode === 'retail' ? RETAIL_ITEMS : products);
  const filteredProducts = sourceProducts.filter(p => {
    if (p.out_of_stock) return false;
    if (searchTerm && !p.name.toLowerCase().includes(searchTerm.toLowerCase())) return false;
    return true;
  });

  /* ── Checkout payments (always include a Cash on Delivery option) ── */
  const checkoutPayments = paymentSettings.some(p => isCashPaymentName(p.name))
    ? paymentSettings
    : [...paymentSettings, { id: 'cod', name: 'Cash on Delivery', account_number: 'N/A', account_name: 'Cash Payment' }];
  const selectedPayment = checkoutPayments.find(p => p.id === paymentMethod) || null;
  const needsReference = Boolean(selectedPayment) && !isCashPaymentName(selectedPayment.name);

  // Default to the first e-wallet so the QR code shows as soon as the customer
  // reaches the payment step (no need to tap a method first).
  useEffect(() => {
    if (paymentMethod) return;
    const pick = checkoutPayments.find(p => !isCashPaymentName(p.name)) || checkoutPayments[0];
    if (pick) setPaymentMethod(pick.id);
  }, [paymentSettings, paymentMethod]);

  // Copy a value (e.g. the GCash number) and briefly show a "Copied!" state.
  const copyToClipboard = async (text, field) => {
    const ok = await startCopy(String(text || ''));
    if (!ok) return;
    setCopiedField(field);
    setTimeout(() => setCopiedField(''), 2000);
  };

  /* ── Region-based delivery fee (only when enabled & a region is chosen) ── */
  const deliveryActive = orderType === 'delivery' && Boolean(deliveryConfig?.enabled);
  const isMetroManila = customer.region === FREE_DELIVERY_REGION_ID;
  const deliveryFee = deliveryActive ? regionFee(customer.region, deliveryConfig) : 0;
  /* Outside Metro Manila with no fee set yet → the store will advise the fee. */
  const deliveryFeeAdvised = deliveryActive && Boolean(customer.region) && !isMetroManila && deliveryFee <= 0;
  const orderTotal = cartSubtotal + deliveryFee;

  /* ── Store open/closed status (from General Settings) ──── */
  const toMinutes = (t) => {
    const [h, m] = String(t || '0:0').split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  };
  const nowMinutes = new Date().getHours() * 60 + new Date().getMinutes();
  const isStoreOpen = storeInfo.manual_status === 'open'
    || (storeInfo.manual_status === 'auto'
        && nowMinutes >= toMinutes(storeInfo.open_time)
        && nowMinutes < toMinutes(storeInfo.close_time));

  /* ── Cart helpers ──────────────────────────────────────── */
  const addToCart = (product) => {
    setCart(prev => {
      const ex = prev.find(i => i.id === product.id);
      if (ex) return prev.map(i => i.id === product.id ? { ...i, qty: i.qty + 1 } : i);
      return [...prev, {
        id: product.id,
        name: product.name,
        price: Number(product.promo_price || product.price),
        image_url: product.image,
        unit: product.unit || '/kg',
        qty: 1,
      }];
    });
  };

  const changeQty = (id, delta) => {
    setCart(prev =>
      prev.map(i => i.id === id ? { ...i, qty: Math.max(1, i.qty + delta) } : i)
    );
  };

  const removeItem = (id) => setCart(prev => prev.filter(i => i.id !== id));

  /* ── Navigation ────────────────────────────────────────── */
  const handleViewCatalog = () => {
    setStep(STEPS.ORDER_TYPE);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleChooseMode = (mode) => {
    setOrderMode(mode);
    setStep(STEPS.CATALOG);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleBackToOrderType = () => {
    setStep(STEPS.ORDER_TYPE);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  /* ── Checkout ──────────────────────────────────────────── */
  const buildMessage = () => {
    const lines = cart.map((i, idx) => `${idx + 1}. ${i.name} x${i.qty} = ${fmt(i.price * i.qty)}`);
    const payName = selectedPayment?.name || paymentMethod;
    const referenceLine = customer.reference?.trim() ? `\nReference No.: ${customer.reference.trim()}` : '';
    let details = `Name: ${customer.name}\nPhone: ${customer.phone}`;
    if (orderType === 'delivery') {
      details += `\nAddress: ${customer.address}`;
      if (customer.region) {
        const r = DELIVERY_REGIONS.find(x => x.id === customer.region);
        if (r) details += `\nRegion: ${r.label}`;
      }
      if (customer.landmark) details += `\nLandmark: ${customer.landmark}`;
    } else {
      details += `\nPickup Time: ${customer.pickup_time}`;
    }
    const deliveryLine = deliveryActive
      ? (isMetroManila
        ? '\nDelivery: FREE (Metro Manila)'
        : deliveryFee > 0
          ? `\nDelivery Fee: ${fmt(deliveryFee)}`
          : '\nDelivery Fee: to be advised')
      : '';
    return `Hello! I would like to place an order 🥩

Order Type: ${orderMode?.toUpperCase()} — ${orderType.toUpperCase()}
Payment: ${payName}${referenceLine}

Customer:
${details}

Items:
${lines.join('\n')}

${'─'.repeat(32)}
Subtotal: ${fmt(cartSubtotal)}${deliveryLine}
TOTAL: ${fmt(orderTotal)}

Thank you!`;
  };

  const handleCheckoutNext = () => {
    if (checkoutStep === 1 && !orderType) { alert('Please select Pickup or Delivery.'); return; }
    if (checkoutStep === 2) {
      if (!customer.name || !customer.phone) { alert('Please fill in your Name and Phone.'); return; }
      if (orderType === 'delivery' && !customer.address) { alert('Please enter your delivery address.'); return; }
      if (orderType === 'delivery' && deliveryActive && !customer.region) { alert('Please select your delivery region.'); return; }
      if (orderType === 'pickup' && !customer.pickup_time) { alert('Please enter your preferred pickup time.'); return; }
    }
    if (checkoutStep === 3) {
      if (!paymentMethod) { alert('Please select a payment method.'); return; }
      if (needsReference && !customer.reference.trim()) { alert('Please enter your payment reference number.'); return; }
    }
    setCheckoutStep(s => Math.min(4, s + 1));
  };

  const handlePlaceOrder = async () => {
    if (!orderType) { alert('Please select Pickup or Delivery.'); return; }
    if (!customer.name || !customer.phone) { alert('Please fill in your Name and Phone.'); return; }
    if (orderType === 'delivery' && !customer.address) { alert('Please enter your delivery address.'); return; }
    if (orderType === 'pickup' && !customer.pickup_time) { alert('Please enter your preferred pickup time.'); return; }
    if (!paymentMethod) { alert('Please select a payment method.'); return; }
    if (needsReference && !customer.reference.trim()) { alert('Please enter your payment reference number.'); return; }
    if (deliveryActive && !customer.region) { alert('Please select your delivery region.'); return; }

    const message = buildMessage();
    const copied = await startCopy(message);

    // Save order
    supabase.from('orders').insert([{
      order_type: `${orderMode}-${orderType}`,
      payment_method: selectedPayment?.name || paymentMethod,
      customer_details: { ...customer, delivery_fee: deliveryFee },
      items: cart.map(i => `${i.name} x${i.qty}`),
      total_amount: orderTotal,
      status: 'Pending',
    }]).then(({ error }) => { if (error) console.warn('order save:', error.message); });

    markVisitOrdered();
    setIsCheckoutOpen(false);
    setSentOrder(message);
    setReceiptCopied(copied);
    setStep(STEPS.RECEIPT);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setTimeout(() => {
      setCart([]);
      setCustomer({ name: '', phone: '', address: '', landmark: '', pickup_time: '', reference: '' });
      setOrderType('');
      setPaymentMethod('');
      setCheckoutStep(1);
    }, 500);
  };

  const handleSendMessenger = () => {
    if (sentOrder) {
      startCopy(sentOrder).then(ok => setReceiptCopied(ok));
      const url = `https://m.me/${MESSENGER_PAGE_ID}?text=${encodeURIComponent(sentOrder)}`;
      const w = window.open(url, '_blank');
      if (!w) window.location.href = url;
    }
  };

  const handleNewOrder = () => {
    setSentOrder(null);
    setReceiptCopied(false);
    setStep(STEPS.LANDING);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  /* ══════════════════════════════════════════════════════════
     RENDER
  ══════════════════════════════════════════════════════════ */
  return (
    <div style={step === STEPS.LANDING ? { background: '#C41010', minHeight: '100dvh', overflowX: 'hidden' } : undefined}>
      {/* ── Floating Messenger Chat Button ────────────────── */}
      <a
        ref={messengerRef}
        href={`https://m.me/${MESSENGER_PAGE_ID}`}
        target="_blank"
        rel="noreferrer"
        className={`messenger-fab${cartCount > 0 && step === STEPS.CATALOG ? ' above-cart-bar' : ''}`}
        title="Chat with us on Messenger (drag to move)"
        onPointerDown={handleMessengerDown}
        onPointerMove={handleMessengerMove}
        onPointerUp={handleMessengerUp}
        onPointerCancel={handleMessengerUp}
        onClick={handleMessengerClick}
        style={messengerPos
          ? { left: messengerPos.left, top: messengerPos.top, right: 'auto', bottom: 'auto', touchAction: 'none', cursor: 'grab' }
          : { touchAction: 'none', cursor: 'grab' }}
      >
        {/* Official Messenger gradient logo */}
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="28" height="28">
          <radialGradient id="msgGrad" cx="11.087" cy="7.022" r="47.612" gradientTransform="matrix(1 0 0 -1 0 50)" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#1292ff"/>
            <stop offset=".079" stopColor="#2982fe"/>
            <stop offset=".23" stopColor="#4e69fc"/>
            <stop offset=".351" stopColor="#6559fa"/>
            <stop offset=".435" stopColor="#6d53f9"/>
            <stop offset=".573" stopColor="#834af1"/>
            <stop offset=".737" stopColor="#a43ce6"/>
            <stop offset=".917" stopColor="#cf2ad6"/>
            <stop offset="1" stopColor="#e321cf"/>
          </radialGradient>
          <path fill="url(#msgGrad)" d="M24,4C13,4,4,12.6,4,23.3c0,5.4,2.2,10.3,5.9,13.9l.1,7.8,7.5-4.1c2,0.6,4.2,0.9,6.5,0.9 c11,0,20-8.6,20-19.3S35,4,24,4z"/>
          <path fill="#fff" d="M26.4,30.3l-5-5.4l-9.8,5.4l10.8-11.5l5.1,5.4l9.7-5.4L26.4,30.3z"/>
        </svg>
        <span className="messenger-fab-label">Customer Service</span>
      </a>
      {/* ── Global Header ─────────────────────────────────── */}
      {step !== STEPS.RECEIPT && step !== STEPS.ORDER_TYPE && (
        <header className="app-header">
          {/* Wholesale minimum announcement bar */}
          {orderMode === 'wholesale' && (
            <div className="header-announcement">
              <Info size={16} />
              <span>
                Wholesale orders require a minimum of <strong>20 kg</strong> per order.
              </span>
            </div>
          )}
          {/* Free delivery announcement bar (retail) */}
          {orderMode === 'retail' && (
            <div className="header-announcement">
              <Truck size={16} />
              <span>
                Free delivery within <strong>Metro Manila</strong>
              </span>
            </div>
          )}
          <div className="container header-inner">
            <button className="brand" onClick={() => { setStep(STEPS.LANDING); window.scrollTo({ top: 0 }); }} style={{ background: 'none', border: 'none', cursor: 'pointer' }}>
              <img src={logoUrl} alt="Steak Factory" className="brand-logo" onError={e => { e.target.style.display = 'none'; }} />
            </button>
            <div className="header-right">
              {step === STEPS.CATALOG && (
                <button className="btn-cart-icon" onClick={() => setIsCartOpen(true)}>
                  <ShoppingBag size={22} />
                  {cartCount > 0 && <span className="cart-badge">{cartCount}</span>}
                </button>
              )}
            </div>
          </div>
          {/* Search bar */}
          {step === STEPS.CATALOG && (
            <div className="header-search-bar">
              <div className="container">
                <div className="header-search-wrap">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: '#78716C', flexShrink: 0 }}><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                  <input
                    type="text"
                    placeholder="Search products…"
                    value={searchTerm}
                    onChange={e => setSearchTerm(e.target.value)}
                    className="header-search-input"
                  />
                  {searchTerm && (
                    <button onClick={() => setSearchTerm('')} className="header-search-clear">✕</button>
                  )}
                </div>
              </div>
            </div>
          )}
        </header>
      )}

      {/* ══════════════════════════════════════════════════════
          STEP 1 — LANDING
      ══════════════════════════════════════════════════════ */}
      {step === STEPS.LANDING && (
        <section className="landing-hero">
          <div className="landing-inner">
            <div className="landing-left">

              <div className="landing-eyebrow">
                <span className="landing-eyebrow-line" />
                Welcome to
                <span className="landing-eyebrow-line" />
              </div>

              <h1 className="landing-title">
                STEAK<br />FACTORY
              </h1>

              <p className="landing-byline">by Jonaz Virtucio</p>

              <div className="landing-divider" />

              <div className="landing-ships">
                <span className="landing-ships-label">Ships to</span>
                {['Luzon', 'Visayas', 'Mindanao'].map(r => (
                  <span key={r} className="ships-pill">
                    <Truck size={10} style={{ display: 'inline', marginRight: 3 }} />{r}
                  </span>
                ))}
              </div>

              <p className="landing-trusted">
                Trusted by <strong>1,000+ restaurants, hotels &amp; meat shops</strong> across the Philippines
              </p>

              <button className="btn-view-catalog" onClick={handleViewCatalog}>
                CLICK TO ORDER
                <ChevronRight size={20} />
              </button>

            </div>

            <div className="landing-right">
              <div className="hero-slideshow">
                {heroSlides.map((src, idx) => (
                  <img
                    key={`${src}-${idx}`}
                    src={src}
                    alt={`Steak Factory highlight ${idx + 1}`}
                    className={`hero-slide-img${idx === activeSlide ? ' active' : ''}`}
                    onError={e => { e.currentTarget.style.display = 'none'; }}
                  />
                ))}
                {heroSlides.length > 1 && (
                  <>
                    <button
                      type="button"
                      className="hero-slide-nav prev"
                      aria-label="Previous slide"
                      onClick={() => setActiveSlide(prev => (prev - 1 + heroSlides.length) % heroSlides.length)}
                    >
                      <ChevronLeft size={20} />
                    </button>
                    <button
                      type="button"
                      className="hero-slide-nav next"
                      aria-label="Next slide"
                      onClick={() => setActiveSlide(prev => (prev + 1) % heroSlides.length)}
                    >
                      <ChevronRight size={20} />
                    </button>
                    <div className="hero-slide-dots">
                      {heroSlides.map((_, idx) => (
                        <button
                          key={idx}
                          type="button"
                          aria-label={`Go to slide ${idx + 1}`}
                          className={`hero-slide-dot${idx === activeSlide ? ' active' : ''}`}
                          onClick={() => setActiveSlide(idx)}
                        />
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ══════════════════════════════════════════════════════
          STEP 2 — ORDER TYPE
      ══════════════════════════════════════════════════════ */}
      {step === STEPS.ORDER_TYPE && (
        <section className="order-type-section">
          <h2>How would you like to order?</h2>
          <p className="sub">Choose your order type and browse our premium catalog.</p>

          <div className="order-type-cards">
            {Object.entries(ORDER_MODES).map(([key, mode]) => (
              <div className="order-type-card" key={key} onClick={() => handleChooseMode(key)}>
                <div className="icon-wrap">{mode.icon}</div>
                <h3>{mode.label}</h3>
                <p>{mode.desc}</p>
                <span className="note">
                  {key === 'retail'
                    ? (freeShipping.enabled
                        ? (freeShipping.minAmount > 0 ? `${freeShipping.note} (Min. ${fmt(freeShipping.minAmount)})` : freeShipping.note)
                        : 'Standard delivery rates apply')
                    : mode.note}
                </span>
                <button className="btn-choose">Choose →</button>
              </div>
            ))}
          </div>

          <button className="btn-back-top" onClick={() => { setStep(STEPS.LANDING); window.scrollTo({ top: 0 }); }}>
            <ArrowLeft size={14} /> Back to Home
          </button>
        </section>
      )}

      {/* ══════════════════════════════════════════════════════
          STEP 3 — CATALOG
      ══════════════════════════════════════════════════════ */}
      {step === STEPS.CATALOG && (
        <section className="catalog-section" ref={catalogRef}>
          <div className="container">
            {/* Change Order Type (top) */}
            <div style={{ marginBottom: 18 }}>
              <button className="btn-back-top" onClick={handleBackToOrderType} style={{ marginTop: 0 }} aria-label="Change Order Type" title="Change Order Type">
                <X size={20} />
              </button>
            </div>

            {/* Header */}
            <div className="catalog-header">
              <span className="order-mode-pill">
                {orderMode === 'retail' ? <Store size={13} /> : <Truck size={13} />}
                {ORDER_MODES[orderMode]?.label}
              </span>
            </div>

            {/* Loading */}
            {isLoading && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px,1fr))', gap: 20 }}>
                {[...Array(6)].map((_, i) => (
                  <div key={i} style={{ borderRadius: 'var(--radius-lg)', overflow: 'hidden', background: '#fff', border: '1.5px solid #F0E8E4' }}>
                    <div className="skeleton" style={{ height: 180 }} />
                    <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div className="skeleton" style={{ height: 16, width: '70%' }} />
                      <div className="skeleton" style={{ height: 12, width: '90%' }} />
                      <div className="skeleton" style={{ height: 12, width: '60%' }} />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Product Grid */}
            {!isLoading && filteredProducts.length === 0 && (
              <div style={{ textAlign: 'center', padding: '80px 0', color: 'var(--text-muted)' }}>
                <Package size={48} style={{ margin: '0 auto 16px', opacity: 0.4 }} />
                <p style={{ fontSize: '1rem', fontWeight: 600 }}>No products available yet.</p>
                <p style={{ fontSize: '0.85rem', marginTop: 6 }}>Check back soon or contact us via Messenger.</p>
              </div>
            )}

            {!isLoading && filteredProducts.length > 0 && (
              <div className="product-grid">
                {filteredProducts.map(product => {
                  const price = Number(product.promo_price || product.price || 0);
                  const inCart = cart.find(i => i.id === product.id);
                  return (
                    <div className="product-card" key={product.id} onClick={() => setSelectedProduct(product)}>
                      <div className="product-img-wrap">
                        {product.image ? (
                          <img src={product.image} alt={product.name} className="product-img" loading="lazy" />
                        ) : (
                          <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f9f0ed' }}>
                            <Flame size={40} style={{ color: '#B91C1C', opacity: 0.3 }} />
                          </div>
                        )}
                        {product.promo_price && <span className="product-badge">SALE</span>}
                      </div>
                      <div className="product-info">
                        <p className="product-name">{product.name}</p>
                        {product.description && (
                          <p className="product-desc">{product.description}</p>
                        )}
                        <div className="product-footer">
                          <div>
                            <span className="product-price">{fmt(price)}</span>
                            {product.unit && (
                              <span className="product-unit"> {product.unit}</span>
                            )}
                          </div>
                          {product.out_of_stock ? (
                            <span className="out-of-stock-label">Out of Stock</span>
                          ) : (
                            <button
                              className="btn-add"
                              onClick={(e) => { e.stopPropagation(); addToCart(product); }}
                            >
                              <Plus size={14} />
                              {inCart ? `Add (${inCart.qty})` : 'Add'}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Sticky cart bar */}
          {cartCount > 0 && (
            <div className="sticky-cart-bar" onClick={() => setIsCartOpen(true)}>
              <ShoppingBag size={18} />
              <span className="sticky-cart-count">
                <span className="cart-count-full">{cartCount} item{cartCount !== 1 ? 's' : ''} in cart</span>
                <span className="cart-count-short">{cartCount} item{cartCount !== 1 ? 's' : ''}</span>
              </span>
              <span className="sticky-cart-total">{fmt(cartSubtotal)}</span>
              <span>CHECKOUT →</span>
            </div>
          )}
        </section>
      )}

      {/* ══════════════════════════════════════════════════════
          STEP 4 / RECEIPT
      ══════════════════════════════════════════════════════ */}
      {step === STEPS.RECEIPT && sentOrder && (
        <section className="receipt-panel">
          <div className="receipt-box animate-fade-up">
            <div className="receipt-icon">
              <CheckCircle size={32} />
            </div>
            <h3 className="receipt-title">Order Ready!</h3>
            <p className="receipt-sub">
              Your order details are copied. Send them to us on Messenger to confirm.
            </p>

            <div className="receipt-message">{sentOrder}</div>

            <div className="receipt-actions">
              <button className="btn-messenger" onClick={handleSendMessenger}>
                <MessageSquare size={18} />
                Send via Messenger
              </button>
              <button className="btn-copy-receipt" onClick={async () => {
                const ok = await startCopy(sentOrder);
                setReceiptCopied(ok);
                if (!ok) alert('Could not copy. Please select the text above and copy manually.');
              }}>
                <Copy size={16} />
                {receiptCopied ? '✓ Copied!' : 'Copy Order Details'}
              </button>
              <button className="btn-new-order" onClick={handleNewOrder}>
                Place Another Order
              </button>
            </div>
          </div>
        </section>
      )}

      {/* ══════════════════════════════════════════════════════
          FOOTER (catalog & order-type)
      ══════════════════════════════════════════════════════ */}
      {step === STEPS.CATALOG && (
        <footer className="app-footer">
          <div className="container">
            <div className="footer-grid">
              <div>
                <div className="footer-logo-row">
                  <img src={logoUrl} alt={storeInfo.store_name} className="footer-logo-img" onError={e => { e.target.src = '/logo.jpg'; }} />
                  <div>
                    <p className="footer-brand-name">{storeInfo.store_name}</p>
                  </div>
                </div>
              </div>
              <div>
                <p className="footer-col-title">Contact Us</p>
                <ul className="footer-links">
                  <li><MapPin size={14} />{storeInfo.address}</li>
                  <li><Phone size={14} />{storeInfo.contact}</li>
                </ul>
              </div>
              <div>
                <p className="footer-col-title">Store Hours</p>
                <ul className="footer-links">
                  <li><Clock size={14} />{storeInfo.open_time} – {storeInfo.close_time}</li>
                  <li style={{ color: isStoreOpen ? '#4ade80' : '#f87171', fontWeight: 600 }}>
                    {isStoreOpen ? 'Open now' : 'Closed now'}
                  </li>
                </ul>
              </div>
            </div>
            <div className="footer-bottom">
              © {new Date().getFullYear()} {storeInfo.store_name}. All rights reserved.
            </div>
          </div>
        </footer>
      )}

      {/* ══════════════════════════════════════════════════════
          PRODUCT DETAIL MODAL
      ══════════════════════════════════════════════════════ */}
      {selectedProduct && (
        <div className="modal-overlay" onClick={() => setSelectedProduct(null)}>
          <div className="modal-box pd-box" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setSelectedProduct(null)}>
              <X size={18} />
            </button>
            <div className="pd-img-wrap">
              {selectedProduct.image ? (
                <img src={selectedProduct.image} alt={selectedProduct.name} className="pd-img" />
              ) : (
                <div className="pd-img-fallback"><Flame size={48} /></div>
              )}
              {selectedProduct.promo_price && <span className="product-badge">SALE</span>}
            </div>
            <div className="pd-body">
              <h3 className="pd-title">{selectedProduct.name}</h3>
              {selectedProduct.description && <p className="pd-desc">{selectedProduct.description}</p>}
              <div className="pd-price-row">
                <span className="pd-price">{fmt(Number(selectedProduct.promo_price || selectedProduct.price || 0))}</span>
                {selectedProduct.unit && <span className="pd-unit">{selectedProduct.unit}</span>}
              </div>
              {selectedProduct.out_of_stock ? (
                <span className="out-of-stock-label">Out of Stock</span>
              ) : (
                <button className="btn-add pd-add" onClick={() => { addToCart(selectedProduct); setSelectedProduct(null); }}>
                  <Plus size={16} /> Add to Cart
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════
          CART DRAWER
      ══════════════════════════════════════════════════════ */}
      {isCartOpen && (
        <>
          <div className="cart-drawer-overlay" onClick={() => setIsCartOpen(false)} />
          <div className="cart-drawer">
            <div className="cart-drawer-header">
              <h3><ShoppingBag size={18} style={{ marginRight: 8, verticalAlign: 'middle' }} />Your Cart</h3>
              <button className="modal-close" onClick={() => setIsCartOpen(false)} style={{ position: 'static', background: 'rgba(255,255,255,0.15)', color: '#fff' }}>
                <X size={18} />
              </button>
            </div>

            {cart.length === 0 ? (
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, color: 'var(--text-muted)', padding: 32 }}>
                <ShoppingBag size={40} style={{ opacity: 0.3 }} />
                <p style={{ fontSize: '0.95rem', fontWeight: 600 }}>Your cart is empty</p>
                <button onClick={() => setIsCartOpen(false)} style={{ color: 'var(--red)', background: 'none', border: 'none', fontSize: '0.85rem', cursor: 'pointer', textDecoration: 'underline' }}>
                  Continue Shopping
                </button>
              </div>
            ) : (
              <>
                <div className="cart-drawer-body">
                  {cart.map(item => (
                    <div className="cart-item" key={item.id}>
                      {item.image_url && (
                        <img src={item.image_url} alt={item.name} className="cart-item-img" />
                      )}
                      <div className="cart-item-info">
                        <p className="cart-item-name">{item.name}</p>
                        {item.unit && <p className="cart-item-sub">{item.unit}</p>}
                        <p className="cart-item-price">{fmt(item.price * item.qty)}</p>
                        <div className="cart-qty-row">
                          <button className="btn-qty" onClick={() => changeQty(item.id, -1)}><Minus size={12} /></button>
                          <span className="qty-num">{item.qty}</span>
                          <button className="btn-qty" onClick={() => changeQty(item.id, 1)}><Plus size={12} /></button>
                        </div>
                      </div>
                      <button className="btn-remove" onClick={() => removeItem(item.id)}>
                        <X size={16} />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="cart-drawer-footer">
                  <div className="cart-total-row">
                    <span className="cart-total-label">Subtotal</span>
                    <span className="cart-total-amount">{fmt(cartSubtotal)}</span>
                  </div>
                  <button className="btn-checkout" onClick={() => { setIsCartOpen(false); setCheckoutStep(1); setIsCheckoutOpen(true); }}>
                    Proceed to Checkout →
                  </button>
                </div>
              </>
            )}
          </div>
        </>
      )}

      {/* ══════════════════════════════════════════════════════
          CHECKOUT MODAL (Step 5)
      ══════════════════════════════════════════════════════ */}
      {isCheckoutOpen && (
        <div className="modal-overlay">
          <div className="modal-box checkout-modal">
            <button className="modal-close" onClick={() => { setQrZoom(false); setIsCheckoutOpen(false); }}>
              <X size={18} />
            </button>

            <div className="checkout-header">
              <div className="checkout-header-icon">
                {checkoutStep === 3 ? <CreditCard size={20} /> : <ShoppingBag size={20} />}
              </div>
              <div>
                <h3 className="checkout-title">Checkout</h3>
                <p className="checkout-subtitle">Complete the steps, then send your order on Messenger.</p>
              </div>
            </div>

            {/* Step indicator */}
            <div className="checkout-steps">
              {['Order Type', 'Details', 'Payment', 'Reference'].map((label, i) => {
                const n = i + 1;
                return (
                  <div key={label} className={`checkout-step${checkoutStep === n ? ' active' : ''}${checkoutStep > n ? ' done' : ''}`}>
                    <span className="checkout-step-num">{checkoutStep > n ? <CheckCircle size={13} /> : n}</span>
                    <span className="checkout-step-label">{label}</span>
                  </div>
                );
              })}
            </div>

            {/* STEP 1 — Order Type */}
            {checkoutStep === 1 && (
              <>
                <p className="checkout-section-label">Order Type</p>
                <div className="order-type-pills">
                  {['pickup', 'delivery'].map(t => (
                    <button
                      key={t}
                      className={`order-pill${orderType === t ? ' active' : ''}`}
                      onClick={() => setOrderType(t)}
                    >
                      {t === 'pickup' ? <><Store size={12} style={{ marginRight: 4, verticalAlign: 'middle' }} />Pickup</> : <><Truck size={12} style={{ marginRight: 4, verticalAlign: 'middle' }} />Delivery</>}
                    </button>
                  ))}
                </div>
              </>
            )}

            {/* STEP 2 — Customer Details */}
            {checkoutStep === 2 && (
              <>
                <p className="checkout-section-label">Your Details</p>
                <div className="form-row">
                  <input
                    className="form-input"
                    placeholder="Full Name *"
                    value={customer.name}
                    onChange={e => setCustomer(p => ({ ...p, name: e.target.value }))}
                  />
                  <input
                    className="form-input"
                    placeholder="Phone Number *"
                    value={customer.phone}
                    onChange={e => setCustomer(p => ({ ...p, phone: e.target.value }))}
                  />
                  {orderType === 'delivery' && (
                    <>
                      <input
                        className="form-input"
                        placeholder="Complete Delivery Address *"
                        value={customer.address}
                        onChange={e => setCustomer(p => ({ ...p, address: e.target.value }))}
                      />
                      <input
                        className="form-input"
                        placeholder="Landmark (optional)"
                        value={customer.landmark}
                        onChange={e => setCustomer(p => ({ ...p, landmark: e.target.value }))}
                      />
                      {deliveryActive && (
                        <div>
                          <p className="checkout-section-label" style={{ marginBottom: 8 }}>Delivery Region *</p>
                          <div className="order-type-pills">
                            {DELIVERY_REGIONS.map(r => {
                              const fee = regionFee(r.id, deliveryConfig);
                              const tag = r.id === FREE_DELIVERY_REGION_ID ? ' · FREE' : (fee > 0 ? ` · ${fmt(fee)}` : '');
                              return (
                                <button
                                  key={r.id}
                                  type="button"
                                  className={`order-pill${customer.region === r.id ? ' active' : ''}`}
                                  onClick={() => setCustomer(p => ({ ...p, region: r.id }))}
                                >
                                  {r.label}{tag}
                                </button>
                              );
                            })}
                          </div>
                          <p style={{ marginTop: 8, fontSize: '0.76rem', color: '#64748b' }}>
                            FREE delivery within Metro Manila. For other areas the store will set / advise the fee.
                          </p>
                        </div>
                      )}
                    </>
                  )}
                  {orderType === 'pickup' && (
                    <input
                      className="form-input"
                      placeholder="Preferred Pickup Time *"
                      value={customer.pickup_time}
                      onChange={e => setCustomer(p => ({ ...p, pickup_time: e.target.value }))}
                    />
                  )}
                </div>
              </>
            )}

            {/* STEP 3 — Payment Method */}
            {checkoutStep === 3 && (
              <>
                <p className="checkout-section-label">Payment Method</p>
                <div className="payment-cards">
                  {checkoutPayments.map(pm => {
                    const cash = isCashPaymentName(pm.name);
                    const hasNumber = pm.account_number && pm.account_number !== 'N/A';
                    const selected = paymentMethod === pm.id;
                    return (
                      <button
                        key={pm.id}
                        type="button"
                        className={`payment-card${selected ? ' selected' : ''}`}
                        onClick={() => setPaymentMethod(pm.id)}
                      >
                        <span className="payment-card-icon">
                          {cash ? <Wallet size={22} /> : <CreditCard size={22} />}
                        </span>
                        <span className="payment-card-body">
                          <span className="payment-card-name">{pm.name}</span>
                          <span className="payment-card-sub">
                            {cash ? 'Pay upon delivery / pickup' : (hasNumber ? pm.account_number : 'Scan QR code to pay')}
                          </span>
                        </span>
                        <span className="payment-card-check">
                          {selected && <CheckCircle size={16} />}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {selectedPayment && !isCashPaymentName(selectedPayment.name) && (
                  <div className="qr-card">
                    <div
                      className="qr-frame"
                      onClick={() => setQrZoom(true)}
                      role="button"
                      tabIndex={0}
                      title="Tap to enlarge"
                    >
                      <img
                        className="qr-image"
                        src={paymentQrSrc(selectedPayment)}
                        alt={`${selectedPayment.name} QR code`}
                        onError={e => { e.currentTarget.style.display = 'none'; }}
                      />
                      <span className="qr-zoom-badge"><ZoomIn size={13} /> Tap to enlarge</span>
                    </div>

                    <div className="qr-payee">
                      <p className="qr-method-name">{selectedPayment.name}</p>
                      {selectedPayment.account_number && selectedPayment.account_number !== 'N/A' && (
                        <p className="qr-account-number">{selectedPayment.account_number}</p>
                      )}
                      {selectedPayment.account_name && selectedPayment.account_name !== 'N/A' && (
                        <p className="qr-account-name">{selectedPayment.account_name}</p>
                      )}
                    </div>

                    {selectedPayment.account_number && selectedPayment.account_number !== 'N/A' && (
                      <button
                        type="button"
                        className={`btn-copy-number${copiedField === 'number' ? ' copied' : ''}`}
                        onClick={() => copyToClipboard(selectedPayment.account_number, 'number')}
                      >
                        {copiedField === 'number'
                          ? <><CheckCircle size={15} /> Copied!</>
                          : <><Copy size={15} /> Copy {selectedPayment.name} Number</>}
                      </button>
                    )}

                    <p className="qr-hint">Scan the QR code to pay, then enter your reference number below.</p>
                    {selectedPayment.instructions && (
                      <p className="qr-instructions">{selectedPayment.instructions}</p>
                    )}
                    <input
                      className="form-input"
                      placeholder="Payment Reference Number *"
                      value={customer.reference}
                      onChange={e => setCustomer(p => ({ ...p, reference: e.target.value }))}
                    />
                  </div>
                )}
                {selectedPayment && isCashPaymentName(selectedPayment.name) && (
                  <div className="checkout-note">
                    <Info size={16} />
                    <span>Pay with cash upon {orderType === 'delivery' ? 'delivery' : 'pickup'}. No reference number needed.</span>
                  </div>
                )}
              </>
            )}

            {/* STEP 4 — Order Summary */}
            {checkoutStep === 4 && (
              <>
                <p className="checkout-section-label">
                  {needsReference ? 'Payment Reference Number' : 'Payment'}
                </p>
                {needsReference ? (
                  <p style={{ fontSize: '0.85rem', margin: '0 0 4px' }}>
                    {customer.reference.trim() || '—'}
                  </p>
                ) : (
                  <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                    Cash on Delivery — no reference number needed.
                  </p>
                )}

                <p className="checkout-section-label" style={{ marginTop: 16 }}>Order Summary</p>
                <div className="checkout-summary">
                  {cart.map(item => (
                    <div className="checkout-summary-item" key={item.id}>
                      <span>{item.name} × {item.qty}</span>
                      <span>{fmt(item.price * item.qty)}</span>
                    </div>
                  ))}
                  {deliveryActive && (
                    <div className="checkout-summary-item">
                      <span>
                        Delivery{customer.region ? ` (${DELIVERY_REGIONS.find(r => r.id === customer.region)?.label || ''})` : ''}
                      </span>
                      {isMetroManila ? (
                        <span style={{ color: '#059669', fontWeight: 800 }}>FREE</span>
                      ) : deliveryFee > 0 ? (
                        <span>{fmt(deliveryFee)}</span>
                      ) : (
                        <span style={{ color: '#B45309', fontWeight: 700 }}>To be advised</span>
                      )}
                    </div>
                  )}
                  <div className="checkout-summary-total">
                    <span>Total</span>
                    <span>{fmt(orderTotal)}</span>
                  </div>
                </div>

                {/* Region-based delivery note */}
                {deliveryActive && isMetroManila && (
                  <p style={{ fontSize: '0.78rem', color: '#059669', fontWeight: 700, marginBottom: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Truck size={13} /> FREE DELIVERY within Metro Manila.
                  </p>
                )}
                {deliveryFeeAdvised && (
                  <p style={{ fontSize: '0.78rem', color: '#B45309', fontWeight: 700, marginBottom: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Info size={13} /> Delivery fee for {DELIVERY_REGIONS.find(r => r.id === customer.region)?.label || 'your area'} will be advised by the store via Messenger.
                  </p>
                )}

                {/* Free delivery note (legacy, when region-based is off) */}
                {orderMode === 'retail' && orderType === 'delivery' && !deliveryActive && freeShipping.enabled && (
                  <p style={{ fontSize: '0.78rem', color: '#059669', fontWeight: 700, marginBottom: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Truck size={13} /> {freeShipping.note}{freeShipping.minAmount > 0 ? ` (Min. order ${fmt(freeShipping.minAmount)})` : ''}
                  </p>
                )}
                {orderMode === 'wholesale' && (
                  <p style={{ fontSize: '0.78rem', color: 'var(--red)', fontWeight: 700, marginBottom: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Info size={13} /> Min. 20 kg for wholesale orders.
                  </p>
                )}
              </>
            )}

            {/* Wizard navigation */}
            <div className="checkout-nav">
              {checkoutStep > 1 && (
                <button className="btn-checkout-back" onClick={() => setCheckoutStep(s => Math.max(1, s - 1))}>
                  <ArrowLeft size={15} /> Back
                </button>
              )}
              {checkoutStep < 4 ? (
                <button className="btn-checkout-next" onClick={handleCheckoutNext}>
                  Continue <ChevronRight size={16} />
                </button>
              ) : (
                <button className="btn-place-order" onClick={handlePlaceOrder}>
                  <MessageSquare size={18} />
                  Place Order via Messenger
                </button>
              )}
            </div>
          </div>

          {/* Enlarged QR lightbox */}
          {qrZoom && selectedPayment && !isCashPaymentName(selectedPayment.name) && (
            <div className="qr-zoom-overlay" onClick={() => setQrZoom(false)}>
              <div className="qr-zoom-inner" onClick={e => e.stopPropagation()}>
                <button className="qr-zoom-close" onClick={() => setQrZoom(false)} aria-label="Close">
                  <X size={18} />
                </button>
                <img
                  className="qr-zoom-image"
                  src={paymentQrSrc(selectedPayment)}
                  alt={`${selectedPayment.name} QR code`}
                />
                <p className="qr-zoom-name">{selectedPayment.name}</p>
                {selectedPayment.account_number && selectedPayment.account_number !== 'N/A' && (
                  <p className="qr-zoom-number">{selectedPayment.account_number}</p>
                )}
                {selectedPayment.account_number && selectedPayment.account_number !== 'N/A' && (
                  <button
                    type="button"
                    className="btn-copy-number"
                    onClick={() => copyToClipboard(selectedPayment.account_number, 'number-zoom')}
                  >
                    {copiedField === 'number-zoom'
                      ? <><CheckCircle size={15} /> Copied!</>
                      : <><Copy size={15} /> Copy {selectedPayment.name} Number</>}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

import React, { useState, useEffect, useRef } from 'react';
import {
  ShoppingBag, Plus, Minus, X, MessageSquare,
  MapPin, Phone, ChevronLeft, ChevronRight, Truck, Store,
  CheckCircle, Copy, ArrowLeft, Package, Users, Star,
  Info, Flame
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { supabase } from '../supabaseClient';
import { recordStoreVisit, markVisitOrdered } from '../visitTracking';

/* ─── Messenger Page ID ───────────────────────────────────── */
const MESSENGER_PAGE_ID = 'SteakFactoryByJonazVirtucio';

const DEFAULT_HERO_SLIDES = [
  '/hero.jpg',
  '/hero-banner.png',
  'https://images.unsplash.com/photo-1603048588665-791ca8aea617?auto=format&fit=crop&w=1000&q=80',
  'https://images.unsplash.com/photo-1544025162-d76694265947?auto=format&fit=crop&w=1000&q=80',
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
    note: 'Minimum order: 10 kg',
    icon: <Truck size={28} />,
  },
};

/* ─── Helpers ─────────────────────────────────────────────── */
const fmt = (n) => `₱${Number(n).toLocaleString('en-PH', { minimumFractionDigits: 0 })}`;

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
  const [activeCategory, setActiveCategory] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  /* ── Cart ──────────────────────────────────────────────── */
  const [cart, setCart] = useState([]);
  const [isCartOpen, setIsCartOpen] = useState(false);

  /* ── Checkout ──────────────────────────────────────────── */
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [orderType, setOrderType] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [paymentSettings, setPaymentSettings] = useState([]);
  const [customer, setCustomer] = useState({
    name: '', phone: '', address: '', landmark: '', pickup_time: '',
  });

  /* ── Receipt ───────────────────────────────────────────── */
  const [sentOrder, setSentOrder] = useState(null);
  const [receiptCopied, setReceiptCopied] = useState(false);

  /* ── Hero Slideshow (desktop) ──────────────────────────── */
  const [heroSlides, setHeroSlides] = useState(DEFAULT_HERO_SLIDES);
  const [activeSlide, setActiveSlide] = useState(0);

  const catalogRef = useRef(null);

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

  /* ── Load products & categories ────────────────────────── */
  useEffect(() => {
    const load = async () => {
      setIsLoading(true);
      try {
        const [{ data: cats }, { data: items }, { data: pays }, { data: settings }] = await Promise.all([
          supabase.from('categories').select('*').order('sort_order', { ascending: true }),
          supabase.from('menu_items').select('*').order('sort_order', { ascending: true }),
          supabase.from('payment_settings').select('*').eq('is_active', true),
          supabase.from('store_settings').select('banner_images').limit(1).maybeSingle(),
        ]);
        if (cats) setCategories(cats);
        if (items) setProducts(items);
        if (Array.isArray(settings?.banner_images) && settings.banner_images.length > 0) {
          setHeroSlides(settings.banner_images);
        }
        if (pays && pays.length) setPaymentSettings(pays);
        else setPaymentSettings([
          { id: 'gcash', name: 'GCash', account_number: '', account_name: '' },
          { id: 'cod',   name: 'Cash on Delivery', account_number: '', account_name: '' },
        ]);
      } finally {
        setIsLoading(false);
      }
    };
    load();

    // Realtime
    const ch = supabase.channel('sf-public')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'menu_items' }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'categories' }, load)
      .subscribe();
    return () => supabase.removeChannel(ch);
  }, []);

  /* ── Computed ──────────────────────────────────────────── */
  const cartCount = cart.reduce((s, i) => s + i.qty, 0);
  const cartSubtotal = cart.reduce((s, i) => s + i.price * i.qty, 0);

  const filteredProducts = products.filter(p => {
    if (activeCategory !== 'all' && p.category_id !== activeCategory) return false;
    if (p.out_of_stock) return false;
    if (searchTerm && !p.name.toLowerCase().includes(searchTerm.toLowerCase())) return false;
    return true;
  });

  /* ── Cart helpers ──────────────────────────────────────── */
  const addToCart = (product) => {
    setCart(prev => {
      const ex = prev.find(i => i.id === product.id);
      if (ex) return prev.map(i => i.id === product.id ? { ...i, qty: i.qty + 1 } : i);
      return [...prev, {
        id: product.id,
        name: product.name,
        price: Number(product.promo_price || product.price),
        image_url: product.image_url,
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
    setActiveCategory('all');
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
    const payName = paymentSettings.find(p => p.id === paymentMethod)?.name || paymentMethod;
    let details = `Name: ${customer.name}\nPhone: ${customer.phone}`;
    if (orderType === 'delivery') {
      details += `\nAddress: ${customer.address}`;
      if (customer.landmark) details += `\nLandmark: ${customer.landmark}`;
    } else {
      details += `\nPickup Time: ${customer.pickup_time}`;
    }
    return `Hello! I would like to place an order 🥩

Order Type: ${orderMode?.toUpperCase()} — ${orderType.toUpperCase()}
Payment: ${payName}

Customer:
${details}

Items:
${lines.join('\n')}

${'─'.repeat(32)}
TOTAL: ${fmt(cartSubtotal)}

Thank you!`;
  };

  const handlePlaceOrder = async () => {
    if (!orderType) { alert('Please select Pickup or Delivery.'); return; }
    if (!customer.name || !customer.phone) { alert('Please fill in your Name and Phone.'); return; }
    if (orderType === 'delivery' && !customer.address) { alert('Please enter your delivery address.'); return; }
    if (orderType === 'pickup' && !customer.pickup_time) { alert('Please enter your preferred pickup time.'); return; }
    if (!paymentMethod) { alert('Please select a payment method.'); return; }

    const message = buildMessage();
    const copied = await startCopy(message);

    // Save order
    supabase.from('orders').insert([{
      order_type: `${orderMode}-${orderType}`,
      payment_method: paymentSettings.find(p => p.id === paymentMethod)?.name || paymentMethod,
      customer_details: customer,
      items: cart.map(i => `${i.name} x${i.qty}`),
      total_amount: cartSubtotal,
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
      setCustomer({ name: '', phone: '', address: '', landmark: '', pickup_time: '' });
      setOrderType('');
      setPaymentMethod('');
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
        href={`https://m.me/${MESSENGER_PAGE_ID}`}
        target="_blank"
        rel="noreferrer"
        className="messenger-fab"
        title="Chat with us on Messenger"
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
      {/* ── Global Header (hidden on landing) ─────────────── */}
      {step !== STEPS.LANDING && step !== STEPS.RECEIPT && step !== STEPS.ORDER_TYPE && (
        <header className="app-header">
          <div className="container header-inner">
            <button className="brand" onClick={() => { setStep(STEPS.LANDING); window.scrollTo({ top: 0 }); }} style={{ background: 'none', border: 'none', cursor: 'pointer' }}>
              <img src="/logo.png" alt="Steak Factory" className="brand-logo" onError={e => { e.target.style.display = 'none'; }} />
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
          <p className="step-label">Step 2 of 4</p>
          <h2>How would you like to order?</h2>
          <p className="sub">Choose your order type and browse our premium catalog.</p>

          <div className="order-type-cards">
            {Object.entries(ORDER_MODES).map(([key, mode]) => (
              <div className="order-type-card" key={key} onClick={() => handleChooseMode(key)}>
                <div className="icon-wrap">{mode.icon}</div>
                <h3>{mode.label}</h3>
                <p>{mode.desc}</p>
                <span className="note">{mode.note}</span>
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
            {/* Header */}
            <div className="catalog-header">
              <p className="step-label">Step 3 of 4 — Browse & Add to Cart</p>
              <h2>Our Premium Catalog</h2>
              <span className="order-mode-pill">
                {orderMode === 'retail' ? <Store size={13} /> : <Truck size={13} />}
                {ORDER_MODES[orderMode]?.label}
              </span>
            </div>

            {/* Wholesale minimum bar */}
            {orderMode === 'wholesale' && (
              <div className="wholesale-note-bar">
                <Info size={18} />
                Wholesale orders require a minimum of <strong style={{ marginLeft: 4 }}>10 kg</strong> per order.
              </div>
            )}

            {/* Category tabs */}
            {categories.length > 0 && (
              <div className="category-tabs">
                <button
                  className={`cat-tab${activeCategory === 'all' ? ' active' : ''}`}
                  onClick={() => setActiveCategory('all')}
                >
                  All Products
                </button>
                {categories.map(cat => (
                  <button
                    key={cat.id}
                    className={`cat-tab${activeCategory === cat.id ? ' active' : ''}`}
                    onClick={() => setActiveCategory(cat.id)}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            )}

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
                    <div className="product-card" key={product.id}>
                      <div className="product-img-wrap">
                        {product.image_url ? (
                          <img src={product.image_url} alt={product.name} className="product-img" loading="lazy" />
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
                              onClick={() => { addToCart(product); }}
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

            <div style={{ marginTop: 32, textAlign: 'center' }}>
              <button className="btn-back-top" onClick={handleBackToOrderType}>
                <ArrowLeft size={14} /> Change Order Type
              </button>
            </div>
          </div>

          {/* Sticky cart bar */}
          {cartCount > 0 && (
            <div className="sticky-cart-bar" onClick={() => setIsCartOpen(true)}>
              <ShoppingBag size={18} />
              {cartCount} item{cartCount !== 1 ? 's' : ''} in cart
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
                  <img src="/logo.png" alt="Steak Factory" className="footer-logo-img" onError={e => { e.target.src = '/logo.jpg'; }} />
                  <div>
                    <p className="footer-brand-name">STEAK FACTORY</p>
                    <p className="footer-brand-sub">by Jonaz Virtucio</p>
                  </div>
                </div>
                <p className="footer-desc">
                  Supplying premium quality steaks to 1,000+ restaurants, hotels, and meat shops across the Philippines. We ship to Luzon, Visayas &amp; Mindanao.
                </p>
              </div>
              <div>
                <p className="footer-col-title">Delivery Info</p>
                <ul className="footer-links">
                  <li><Truck size={14} />Ships to Luzon, Visayas &amp; Mindanao</li>
                  <li><Store size={14} />Free delivery in Metro Manila (Retail)</li>
                  <li><Package size={14} />Min. 10 kg for Wholesale orders</li>
                </ul>
              </div>
              <div>
                <p className="footer-col-title">Contact Us</p>
                <ul className="footer-links">
                  <li><MessageSquare size={14} />Message us on Facebook Messenger</li>
                  <li><Star size={14} />Trusted by 1,000+ clients</li>
                </ul>
              </div>
            </div>
            <div className="footer-bottom">
              © {new Date().getFullYear()} Steak Factory by Jonaz Virtucio. All rights reserved.
            </div>
          </div>
        </footer>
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
                  <button className="btn-checkout" onClick={() => { setIsCartOpen(false); setIsCheckoutOpen(true); }}>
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
          <div className="modal-box" style={{ maxWidth: 520 }}>
            <button className="modal-close" onClick={() => setIsCheckoutOpen(false)}>
              <X size={18} />
            </button>

            <h3 style={{ fontSize: '1.3rem', marginBottom: 4 }}>Checkout</h3>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginBottom: 20 }}>
              Fill in your details and we'll confirm your order on Messenger.
            </p>

            {/* Order type */}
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

            {/* Customer details */}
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

            {/* Payment */}
            <p className="checkout-section-label">Payment Method</p>
            <div className="payment-options">
              {paymentSettings.map(pm => (
                <div
                  key={pm.id}
                  className={`payment-option${paymentMethod === pm.id ? ' selected' : ''}`}
                  onClick={() => setPaymentMethod(pm.id)}
                >
                  <span className="payment-option-name">{pm.name}</span>
                  {pm.account_number && pm.account_number !== 'N/A' && (
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{pm.account_number}</span>
                  )}
                  <div className="payment-option-check">
                    {paymentMethod === pm.id && <CheckCircle size={14} />}
                  </div>
                </div>
              ))}
            </div>

            {/* Order summary */}
            <p className="checkout-section-label">Order Summary</p>
            <div className="checkout-summary">
              {cart.map(item => (
                <div className="checkout-summary-item" key={item.id}>
                  <span>{item.name} × {item.qty}</span>
                  <span>{fmt(item.price * item.qty)}</span>
                </div>
              ))}
              <div className="checkout-summary-total">
                <span>Total</span>
                <span>{fmt(cartSubtotal)}</span>
              </div>
            </div>

            {/* Free delivery note */}
            {orderMode === 'retail' && orderType === 'delivery' && (
              <p style={{ fontSize: '0.78rem', color: '#059669', fontWeight: 700, marginBottom: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Truck size={13} /> FREE delivery within Metro Manila!
              </p>
            )}
            {orderMode === 'wholesale' && (
              <p style={{ fontSize: '0.78rem', color: 'var(--red)', fontWeight: 700, marginBottom: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Info size={13} /> Min. 10 kg for wholesale orders.
              </p>
            )}

            <button className="btn-place-order" onClick={handlePlaceOrder}>
              <MessageSquare size={18} />
              Place Order via Messenger
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

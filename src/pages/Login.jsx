import React, { useState } from 'react';
import { supabase } from '../supabaseClient';
import { useNavigate, Link } from 'react-router-dom';
import { User, Lock, LogIn, ArrowLeft, X, Flame } from 'lucide-react';

const Login = () => {
    const [email, setEmail]       = useState(() => localStorage.getItem('rememberEmail') || '');
    const [password, setPassword] = useState('');
    const [error, setError]       = useState('');
    const [loading, setLoading]   = useState(false);
    const [rememberMe, setRememberMe] = useState(!!localStorage.getItem('rememberEmail'));
    const navigate = useNavigate();

    const handleLogin = async (e) => {
        e.preventDefault();
        setError('');
        const trimmedEmail = email.trim();

        if (!trimmedEmail) { setError('Email is required.'); return; }
        if (!password || password.length < 6) { setError('Password must be at least 6 characters.'); return; }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) { setError('Please enter a valid email address.'); return; }

        setLoading(true);
        try {
            const { data, error: loginError } = await supabase.auth.signInWithPassword({ email: trimmedEmail, password });
            if (loginError) {
                setError(loginError.message?.includes('Invalid login credentials')
                    ? 'Invalid email or password.'
                    : loginError.message || 'Login failed. Please try again.');
                return;
            }
            if (data?.user) {
                localStorage.removeItem('admin_test_user');
                if (rememberMe) localStorage.setItem('rememberEmail', trimmedEmail);
                else localStorage.removeItem('rememberEmail');
                navigate('/admin/dashboard');
            }
        } catch {
            setError('An unexpected error occurred. Please try again.');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="sf-login-grid" style={{
            minHeight: '100vh',
            display: 'grid',
            gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)',
            background: '#fff',
            fontFamily: "'Inter', sans-serif",
        }}>
            {/* â”€â”€ Left â€” Brand hero â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
            <div style={{
                position: 'relative',
                background: 'linear-gradient(160deg, #C41010 0%, #B50E0E 40%, #9B0C0C 100%)',
                overflow: 'hidden',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 40,
            }}>
                {/* decorative glow */}
                <div style={{
                    position: 'absolute', inset: 0,
                    background: 'radial-gradient(ellipse at 60% 40%, rgba(220,38,38,0.3) 0%, transparent 65%)',
                    pointerEvents: 'none',
                }} />

                <div style={{ position: 'relative', zIndex: 1, textAlign: 'center', color: '#fff' }}>
                    {/* Logo */}
                    <div style={{
                        background: 'rgba(255,255,255,0.1)',
                        backdropFilter: 'blur(12px)',
                        padding: 24,
                        borderRadius: 36,
                        display: 'inline-block',
                        marginBottom: 32,
                        border: '1px solid rgba(255,255,255,0.2)',
                    }}>
                        <img
                            src="/logo.png"
                            alt="Steak Factory"
                            style={{ height: 110, display: 'block', borderRadius: '16px', border: '3px solid #F59E0B' }}
                            onError={e => { e.target.src = '/logo.jpg'; }}
                        />
                    </div>

                    <h1 style={{
                        fontFamily: "'Outfit', sans-serif",
                        fontSize: 'clamp(2rem,4vw,3rem)',
                        fontWeight: 900,
                        margin: '0 0 6px',
                        letterSpacing: '-1px',
                        color: '#fff',
                    }}>
                        STEAK FACTORY
                    </h1>
                    <p style={{ fontSize: '1rem', color: '#F59E0B', fontWeight: 700, letterSpacing: '2px', textTransform: 'uppercase', margin: '0 0 20px' }}>
                        by Jonaz Virtucio
                    </p>
                    <p style={{ fontSize: '0.88rem', color: 'rgba(255,255,255,0.65)', maxWidth: 280, margin: '0 auto', lineHeight: 1.6 }}>
                        Premium steaks trusted by 1,000+ restaurants, hotels &amp; meat shops across the Philippines.
                    </p>

                    {/* Trust badges */}
                    <div style={{ display: 'flex', gap: 10, justifyContent: 'center', marginTop: 28, flexWrap: 'wrap' }}>
                        {['Luzon','Visayas','Mindanao'].map(r => (
                            <span key={r} style={{
                                background: 'rgba(255,255,255,0.12)',
                                border: '1px solid rgba(255,255,255,0.2)',
                                borderRadius: 999,
                                padding: '4px 14px',
                                fontSize: '0.78rem',
                                fontWeight: 700,
                                color: '#fff',
                            }}>{r}</span>
                        ))}
                    </div>
                </div>
            </div>

            {/* â”€â”€ Right â€” Form â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
            <div style={{
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                padding: '60px 48px',
                background: '#FFF8F0',
            }}>
                <div style={{ maxWidth: 400, width: '100%', margin: '0 auto' }}>
                    {/* Heading */}
                    <div style={{ marginBottom: 36 }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: '#B91C1C', marginBottom: 10 }}>
                            <Lock size={16} />
                            <span style={{ fontWeight: 700, textTransform: 'uppercase', fontSize: '0.78rem', letterSpacing: '1.5px' }}>Admin Portal</span>
                        </div>
                        <h2 style={{
                            fontFamily: "'Outfit', sans-serif",
                            fontSize: '2.2rem',
                            fontWeight: 900,
                            color: '#1C1917',
                            margin: '0 0 6px',
                        }}>Welcome Back</h2>
                        <p style={{ color: '#78716C', fontSize: '0.9rem', margin: 0 }}>Sign in to manage the Steak Factory dashboard.</p>
                    </div>

                    {/* Error */}
                    {error && (
                        <div style={{
                            background: '#FEF2F2',
                            color: '#B91C1C',
                            padding: '14px 16px',
                            borderRadius: 12,
                            marginBottom: 24,
                            display: 'flex',
                            alignItems: 'center',
                            gap: 10,
                            fontSize: '0.88rem',
                            border: '1px solid #FECACA',
                        }}>
                            <X size={15} style={{ flexShrink: 0 }} />
                            {error}
                        </div>
                    )}

                    {/* Form */}
                    <form onSubmit={handleLogin}>
                        {/* Email */}
                        <div style={{ marginBottom: 18 }}>
                            <label style={{ display: 'block', marginBottom: 7, fontWeight: 600, fontSize: '0.88rem', color: '#1C1917' }}>
                                Email Address
                            </label>
                            <div style={{ position: 'relative' }}>
                                <User size={17} style={{ position: 'absolute', left: 15, top: '50%', transform: 'translateY(-50%)', color: '#78716C' }} />
                                <input
                                    type="email"
                                    required
                                    value={email}
                                    onChange={e => setEmail(e.target.value)}
                                    placeholder="admin@steakfactory.com"
                                    style={inputStyle}
                                />
                            </div>
                        </div>

                        {/* Password */}
                        <div style={{ marginBottom: 24 }}>
                            <label style={{ display: 'block', marginBottom: 7, fontWeight: 600, fontSize: '0.88rem', color: '#1C1917' }}>
                                Password
                            </label>
                            <div style={{ position: 'relative' }}>
                                <Lock size={17} style={{ position: 'absolute', left: 15, top: '50%', transform: 'translateY(-50%)', color: '#78716C' }} />
                                <input
                                    type="password"
                                    required
                                    value={password}
                                    onChange={e => setPassword(e.target.value)}
                                    placeholder="â€¢â€¢â€¢â€¢â€¢â€¢â€¢â€¢"
                                    style={inputStyle}
                                />
                            </div>
                        </div>

                        {/* Remember me */}
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 28 }}>
                            <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: '0.88rem', color: '#78716C' }}>
                                <input
                                    type="checkbox"
                                    checked={rememberMe}
                                    onChange={e => setRememberMe(e.target.checked)}
                                    style={{ accentColor: '#B91C1C', width: 15, height: 15 }}
                                />
                                Remember me
                            </label>
                        </div>

                        {/* Submit */}
                        <button
                            type="submit"
                            disabled={loading}
                            style={{
                                width: '100%',
                                padding: '15px',
                                background: loading ? '#D1D5DB' : 'linear-gradient(135deg,#DC2626 0%,#B91C1C 50%,#7F1D1D 100%)',
                                color: '#fff',
                                border: 'none',
                                borderRadius: 14,
                                fontSize: '1rem',
                                fontFamily: "'Outfit', sans-serif",
                                fontWeight: 800,
                                cursor: loading ? 'not-allowed' : 'pointer',
                                display: 'flex',
                                justifyContent: 'center',
                                alignItems: 'center',
                                gap: 10,
                                boxShadow: loading ? 'none' : '0 6px 20px rgba(185,28,28,0.35)',
                                transition: 'all 0.25s',
                            }}
                        >
                            {loading
                                ? <><span style={{ width: 18, height: 18, border: '3px solid rgba(255,255,255,0.3)', borderTopColor: '#fff', borderRadius: '50%', display: 'inline-block', animation: 'spin 0.7s linear infinite' }} /> Signing inâ€¦</>
                                : <><LogIn size={19} /> Sign In to Dashboard</>
                            }
                        </button>
                    </form>

                    <div style={{ marginTop: 36, textAlign: 'center' }}>
                        <Link to="/" style={{ color: '#78716C', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.88rem' }}>
                            <ArrowLeft size={15} /> Back to Website
                        </Link>
                    </div>
                </div>
            </div>

            <style>{`
                @keyframes spin { to { transform: rotate(360deg); } }
                @media (max-width: 860px) {
                    .sf-login-grid { grid-template-columns: 1fr !important; }
                    .sf-login-grid > div:first-child { display: none !important; }
                }
            `}</style>
        </div>
    );
};

const inputStyle = {
    width: '100%',
    padding: '13px 14px 13px 44px',
    borderRadius: 12,
    border: '1.5px solid #E7E0DC',
    fontSize: '0.95rem',
    fontFamily: "'Inter', sans-serif",
    color: '#1C1917',
    outline: 'none',
    background: '#fff',
    transition: 'border-color 0.2s',
};

export default Login;


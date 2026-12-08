import { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { api, waLink } from '../api.js';
import { useTheme } from '../contexts.js';
import { SunIcon, MoonIcon, PhoneIcon, ShieldIcon, CheckIcon, EyeIcon, EyeOffIcon, WhatsAppIcon } from '../ui.jsx';
import { Logo, HeroArt } from '../brand.jsx';

const POINTS_LOGIN = ['Easy setup', 'Save time', 'Stay organized', 'Grow your business'];
const POINTS_SIGNUP = ['We set up your business for you', 'Your login arrives on WhatsApp', 'Set your own password at first login', 'Works for shops, gyms, hostels, tuition and mess'];
// Support's WhatsApp number for "get an account" (VITE_SUPPORT_PHONE in client/.env)
const SUPPORT_PHONE = (import.meta.env.VITE_SUPPORT_PHONE || '').replace(/\D/g, '');

// Sign in (mode "login"). There is no public sign-up: accounts are made by the platform admin,
// so mode "signup" (every "Get started" link) explains how to get one.
export default function Login({ mode = 'login', onLogin }) {
  const { theme, toggleTheme } = useTheme();
  const signup = mode === 'signup';
  const [form, setForm] = useState({ phone: '', password: '' });
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const phone = form.phone.replace(/\D/g, '').slice(-10);
      const { token } = await api('/auth/login', { method: 'POST', body: { phone, password: form.password } });
      onLogin(token);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth2">
      <header className="auth2-top">
        <Link to="/" aria-label="Quivom home"><Logo /></Link>
        <div className="auth2-top-right">
          <span className="auth2-switch">
            {signup ? 'Already have a login?' : 'New to Quivom?'}{' '}
            <Link to={signup ? '/login' : '/signup'}>{signup ? 'Log in' : 'Get an account'}</Link>
          </span>
          <button type="button" className="theme-toggle-btn" onClick={toggleTheme} aria-label="Toggle theme"
            title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}>
            {theme === 'dark' ? <SunIcon size={16} /> : <MoonIcon size={16} />}
          </button>
        </div>
      </header>

      <div className="auth2-body">
        {/* left: the pitch */}
        <aside className="auth2-pitch">
          <HeroArt className="auth2-art" />
          <span className="brand-chip">{signup ? 'Ready in a day' : 'All-in-one management'}</span>
          <h1 className="auth2-headline">
            {signup ? <>Get your <em>account</em></> : <>A calmer way to run your <em>business.</em></>}
          </h1>
          <p className="auth2-lead">
            {signup
              ? 'Our team sets up your business and sends your login, so everything is ready the first time you open it.'
              : 'Manage billing, stock, members, payments and daily operations for shops, PGs, hostels, tuition centres, gyms and mess — all in one simple platform.'}
          </p>
          <ul className={signup ? 'auth2-checks' : 'auth2-points'}>
            {(signup ? POINTS_SIGNUP : POINTS_LOGIN).map((p) => (
              <li key={p}><span aria-hidden="true"><CheckIcon size={14} /></span>{p}</li>
            ))}
          </ul>
        </aside>

        {/* right: sign in, or how to get an account */}
        {signup ? (
          <motion.div className="auth2-card" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}>
            <h2 className="auth2-title">Get your account</h2>
            <p className="auth2-sub">Accounts are created by the Quivom team. Message us with your name, business name and what kind of business it is — we'll set it up and send your login on WhatsApp.</p>
            {SUPPORT_PHONE ? (
              <a className="auth2-submit" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, textDecoration: 'none' }}
                href={waLink(SUPPORT_PHONE, "Hi, I'd like a Quivom account. My name: … Business name: … Type (shop / gym / hostel / tuition / mess): …")}
                target="_blank" rel="noreferrer">
                <WhatsAppIcon size={17} /> Message us on WhatsApp
              </a>
            ) : (
              <p className="auth2-sub"><b>Contact the person who told you about Quivom to get your login.</b></p>
            )}
            <p className="auth2-alt">Already have a login? <Link to="/login">Log in</Link></p>
          </motion.div>
        ) : (
          <motion.form
            className="auth2-card"
            onSubmit={submit}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}>
            <h2 className="auth2-title">Welcome back</h2>
            <p className="auth2-sub">Sign in to manage your business</p>

            <label className="auth2-field">
              <span>Mobile number</span>
              <span className="auth2-input">
                <PhoneIcon size={17} />
                <input type="tel" inputMode="numeric" autoComplete="tel" placeholder="10-digit mobile number" required
                  pattern="[0-9 +\-]{10,14}" title="10-digit mobile number" value={form.phone} onChange={set('phone')} />
              </span>
            </label>

            <label className="auth2-field">
              <span>Password</span>
              <span className="auth2-input"><ShieldIcon size={17} />
                <input type={show ? 'text' : 'password'} autoComplete="current-password" placeholder="Enter your password" required
                  value={form.password} onChange={set('password')} />
                <button type="button" className="auth2-eye" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}>
                  {show ? <EyeOffIcon size={17} /> : <EyeIcon size={17} />}
                </button>
              </span>
            </label>

            {error && <p className="auth2-error" role="alert">{error}</p>}

            <button type="submit" className="auth2-submit" disabled={busy}>{busy ? 'Please wait…' : 'Log in'}</button>

            <p className="auth2-alt">
              Forgot your password? Ask support (or your shop owner, if you're staff) for a new one.
              <br />New to Quivom? <Link to="/signup">Get an account</Link>
            </p>
          </motion.form>
        )}
      </div>
    </div>
  );
}

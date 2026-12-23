import { useState, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useStore } from '../context/store.jsx';
import { config } from '../config.js';
import { Helmet } from 'react-helmet-async';

export default function AuthPage({ defaultMode = 'signin' }) {
  const [searchParams] = useSearchParams();
  const nav = useNavigate();
  const { user, login, signup } = useStore();

  const [mode, setMode] = useState(defaultMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  const redirectPath = searchParams.get('redirect') || '/account';

  useEffect(() => {
    if (user?.roleResolved) nav(redirectPath, { replace: true });
  }, [user, nav, redirectPath]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setFormError('Please enter a valid email address.');
      return;
    }
    if (password.length < 10) {
      setFormError('Password must contain at least 10 characters.');
      return;
    }
    if (mode === 'signup' && !name.trim()) {
      setFormError('Please enter your full name.');
      return;
    }

    setBusy(true);
    try {
      if (mode === 'signin') {
        const result = await login(cleanEmail, password);
        if (!result.success) setFormError(result.error || 'Invalid email or password.');
        else nav(redirectPath, { replace: true });
      } else {
        const result = await signup(name, cleanEmail, password);
        if (!result.success) {
          setFormError(result.error || 'Registration failed.');
        } else if (result.requiresEmailConfirmation) {
          setMode('signin');
          setFormError('Your account has been created. Check your email for the confirmation link before signing in.');
        } else {
          nav(redirectPath, { replace: true });
        }
      }
    } catch (error) {
      setFormError(error.message || 'An unexpected error occurred.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-page-container">
      <Helmet><title>Account Access | Urban Thread</title><meta name="robots" content="noindex,nofollow" /></Helmet>
      <div className="auth-split-wrapper">
        <div className="auth-visual-column">
          <div className="auth-visual-overlay" />
          <img
            src="https://images.unsplash.com/photo-1490481651871-ab68de25d43d?auto=format&fit=crop&w=1200&q=80"
            alt="Collection Showcase"
            className="auth-visual-bg"
          />
          <div className="auth-visual-content">
            <span className="auth-visual-tag">{config.storeName.toUpperCase()}</span>
            <h2>Timeless Essentials for Modern Living</h2>
          </div>
        </div>

        <div className="auth-form-column">
          <div className="auth-form-card">
            <div className="auth-top-bar">
              <Link to="/" className="auth-brand-logo">{config.storeName}</Link>
            </div>

            <div className="auth-header">
              <h1 className="auth-heading">{mode === 'signin' ? 'Sign In' : 'Create Account'}</h1>
            </div>

            <div className="auth-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signin'}
                className={`auth-tab-btn ${mode === 'signin' ? 'active' : ''}`}
                onClick={() => { setMode('signin'); setFormError(''); }}
              >
                Sign In
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signup'}
                className={`auth-tab-btn ${mode === 'signup' ? 'active' : ''}`}
                onClick={() => { setMode('signup'); setFormError(''); }}
              >
                Create Account
              </button>
            </div>

            {formError && <div className="auth-alert-error" role="alert"><span>{formError}</span></div>}

            <form onSubmit={handleSubmit} className="auth-main-form" noValidate>
              {mode === 'signup' && (
                <div className="form-group">
                  <label htmlFor="auth-name">Full Name</label>
                  <input
                    id="auth-name"
                    type="text"
                    placeholder="Your full name"
                    value={name}
                    onChange={event => setName(event.target.value)}
                    required
                    autoComplete="name"
                  />
                </div>
              )}

              <div className="form-group">
                <label htmlFor="auth-email">Email Address</label>
                <input
                  id="auth-email"
                  type="email"
                  placeholder="name@example.com"
                  value={email}
                  onChange={event => setEmail(event.target.value)}
                  required
                  autoComplete="email"
                />
              </div>

              <div className="form-group">
                <label htmlFor="auth-password">Password</label>
                <div className="password-input-wrap">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    placeholder="••••••••"
                    value={password}
                    onChange={event => setPassword(event.target.value)}
                    required
                    autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                  />
                  <button
                    type="button"
                    className="password-toggle-btn"
                    onClick={() => setShowPassword(value => !value)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
              </div>

              <div className="form-row-remember">
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={event => setRememberMe(event.target.checked)}
                  />
                  <span>Remember me</span>
                </label>
              </div>

              <button type="submit" className="btn btn-primary btn-block btn-auth-submit" disabled={busy}>
                {busy ? 'Please wait…' : mode === 'signin' ? 'Sign In' : 'Create Account'}
              </button>
            </form>

            <div className="auth-footer-prompt">
              {mode === 'signin' ? (
                <p>Don't have an account?{' '}
                  <button type="button" className="link-switch" onClick={() => { setMode('signup'); setFormError(''); }}>
                    Create account
                  </button>
                </p>
              ) : (
                <p>Already have an account?{' '}
                  <button type="button" className="link-switch" onClick={() => { setMode('signin'); setFormError(''); }}>
                    Sign in
                  </button>
                </p>
              )}
            </div>

            <div className="auth-back-home"><Link to="/">← Return to Store</Link></div>
          </div>
        </div>
      </div>
    </main>
  );
}

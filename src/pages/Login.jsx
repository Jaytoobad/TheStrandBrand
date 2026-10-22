import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { signIn } from '../services/auth';
import { resolveLoginDestination } from '../lib/safeUrl';
import { useToast } from '../context/ToastContext';
 import usePageMeta from '../hooks/usePageMeta';
import posthog, { canCapturePostHog } from '../lib/posthog';
import PasswordInput from '../components/PasswordInput';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function Login() {
  usePageMeta('Login', 'Log in to your TheStrandBrand account.');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState({});
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  function validate(emailValue, passwordValue) {
    const next = {};
    if (!emailValue) {
      next.email = 'Email is required.';
    } else if (!EMAIL_PATTERN.test(emailValue)) {
      next.email = 'Please enter a valid email address.';
    }
    if (!passwordValue) {
      next.password = 'Password is required.';
    }
    return next;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    // Browser-saved passwords can fill the fields without telling React, so
    // read what's actually in the form.
    const form = new FormData(e.currentTarget);
    const emailValue = String(form.get('email') || email).trim();
    const passwordValue = String(form.get('password') || password);
    const validationErrors = validate(emailValue, passwordValue);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      const firstErrorField = document.querySelector('[aria-invalid="true"]');
      firstErrorField?.focus();
      return;
    }
    setErrors({});
    setLoading(true);
    try {
      const { user } = await signIn({ email: emailValue, password: passwordValue });
      if (canCapturePostHog()) {
        posthog.identify(user.id);
        posthog.capture('user_logged_in', { method: 'password' });
      }
      // Carry the whole original location, not just its pathname: `from` is set
      // from a location object, so dropping search and hash sent a customer
      // bounced off a deep link with a query string to /account instead of
      // back where they were going. A ?next= on the URL wins, so a page can
      // send someone here and have them land back where they started. Both are
      // checked: only a path on this site is followed.
      const destination = resolveLoginDestination(location.search, location.state);
      navigate(destination, { replace: true });
    } catch (err) {
      if (canCapturePostHog()) posthog.captureException(err);
      showToast(friendlyAuthError(err), 'error');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="container section auth-page">
      <form className="auth-form card" onSubmit={handleSubmit} noValidate>
        <h1>Welcome Back</h1>
        <div className="form-group">
          <label htmlFor="login-email">Email</label>
          <input
            id="login-email"
            name="email"
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => { setEmail(e.target.value); if (errors.email) setErrors((p) => ({ ...p, email: undefined })); }}
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? 'login-email-error' : undefined}
          />
          {errors.email && <p id="login-email-error" className="form-error" role="alert">{errors.email}</p>}
        </div>
        <div className="form-group">
          <label htmlFor="login-password">Password</label>
          <PasswordInput
            id="login-password"
            name="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => { setPassword(e.target.value); if (errors.password) setErrors((p) => ({ ...p, password: undefined })); }}
            aria-invalid={Boolean(errors.password)}
            aria-describedby={errors.password ? 'login-password-error' : undefined}
          />
          {errors.password && <p id="login-password-error" className="form-error" role="alert">{errors.password}</p>}
        </div>
        <button className="btn btn-primary btn-block" disabled={loading}>{loading ? 'Signing in…' : 'Login'}</button>
        <div className="auth-links">
          <Link to="/forgot-password">Forgot password?</Link>
          <Link to="/register">Create an account</Link>
        </div>
      </form>
    </div>
  );
}

export function friendlyAuthError(err) {
  const msg = err?.message || '';
  if (msg.includes('Invalid login credentials')) return 'Incorrect email or password.';
  if (msg.includes('Email not confirmed')) return 'Please verify your email before logging in.';
  if (msg.includes('already registered')) return 'An account with this email already exists.';
  if (err?.status === 429 || /rate limit|too many/i.test(msg)) return 'Too many attempts. Please wait a few minutes and try again.';
  if (/fetch|network/i.test(msg)) return 'Could not reach the server. Check your internet connection and try again.';
  return 'Something went wrong. Please try again.';
}
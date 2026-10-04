import { NavLink, Outlet } from 'react-router-dom';
import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { signOut } from '../../services/auth';
import { useToast } from '../../context/ToastContext';
import { useNavigate } from 'react-router-dom';

export default function AccountLayout({ children }) {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const [loggingOut, setLoggingOut] = useState(false);

  // signOut throws when the session could not be ended (offline, token already
  // revoked). The bare await meant the rejection was unhandled, the navigation
  // never ran, and the customer stayed signed in on the account page with no
  // feedback at all.
  async function handleLogout() {
    setLoggingOut(true);
    try {
      await signOut();
      navigate('/');
    } catch {
      showToast('Could not sign you out. Please check your connection and try again.', 'error');
      setLoggingOut(false);
    }
  }

  const links = [
    { to: '/account', label: 'Overview', end: true },
    { to: '/account/orders', label: 'Orders' },
    { to: '/account/wishlist', label: 'Wishlist' },
    { to: '/account/profile', label: 'Profile' },
    { to: '/account/addresses', label: 'Addresses' },
  ];

  return (
    <div className="container section account-layout">
      <aside className="account-sidebar">
        <h3>Hi, {profile?.first_name || 'there'}</h3>
        <nav className="account-nav" aria-label="Account">
          {links.map((l) => (
            <NavLink key={l.to} to={l.to} end={l.end} className={({ isActive }) => (isActive ? 'active' : '')}>
              {l.label}
            </NavLink>
          ))}
          <button onClick={handleLogout} className="account-logout" disabled={loggingOut}>
            {loggingOut ? 'Signing out…' : 'Logout'}
          </button>
        </nav>
      </aside>
      <div className="account-content">{children}</div>
    </div>
  );
}

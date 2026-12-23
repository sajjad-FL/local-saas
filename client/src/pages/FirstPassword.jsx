import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../api.js';
import { toast } from '../toast.jsx';
import { Logo } from '../brand.jsx';
import { ShieldIcon, LogOutIcon } from '../ui.jsx';

// Accounts are made by the platform admin (or the owner, for staff) with a temporary password.
// Until the person picks their own, this is the only screen they see.
export default function FirstPassword({ me, onLogout }) {
  const qc = useQueryClient();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (next !== again) { setError("the two new passwords don't match"); return; }
    setBusy(true); setError('');
    try {
      await api('/me/password', { method: 'POST', body: { currentPassword: current, newPassword: next } });
      toast('Password changed.');
      await qc.invalidateQueries({ queryKey: ['me'] });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth2">
      <header className="auth2-top">
        <Logo />
        <button type="button" className="btn-secondary" onClick={onLogout}><LogOutIcon size={15} /> Sign out</button>
      </header>
      <div className="auth2-body single">
        <form className="auth2-card" onSubmit={submit}>
          <h2 className="auth2-title">Set your own password</h2>
          <p className="auth2-sub">
            Welcome{me?.name ? `, ${me.name.split(' ')[0]}` : ''}! You signed in with a temporary password.
            Choose one only you know before you continue.
          </p>
          <label className="auth2-field">
            <span>Temporary password (the one you were sent)</span>
            <span className="auth2-input"><ShieldIcon size={17} />
              <input type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
            </span>
          </label>
          <label className="auth2-field">
            <span>New password</span>
            <span className="auth2-input"><ShieldIcon size={17} />
              <input type="password" autoComplete="new-password" required minLength={6} placeholder="At least 6 characters" value={next} onChange={(e) => { setNext(e.target.value); setError(''); }} />
            </span>
          </label>
          <label className="auth2-field">
            <span>New password again</span>
            <span className="auth2-input"><ShieldIcon size={17} />
              <input type="password" autoComplete="new-password" required value={again} onChange={(e) => { setAgain(e.target.value); setError(''); }} />
            </span>
          </label>
          {error && <p className="auth2-error" role="alert">{error}</p>}
          <button type="submit" className="auth2-submit" disabled={busy}>{busy ? 'Saving…' : 'Save and continue'}</button>
        </form>
      </div>
    </div>
  );
}

// Purpose: Login screen. Shown whenever there is no valid token; the address stays the same, so
// the shopkeeper returns to the page they were on after logging in again.

import { BookOpenText, Eye, EyeOff, LogIn } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api/client.js';
import { session } from '../api/session.js';
import { Alert, Button, TextField } from '../components/ui.jsx';
import { useApp } from '../context/AppContext.jsx';

export default function Login() {
  const { settings } = useApp();
  const [expired] = useState(session.wasExpired);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError('Enter your username and password.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.login(username.trim(), password);
    } catch (err) {
      setError(err.message);
      setPassword('');
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <form className="card login-card" onSubmit={submit} noValidate>
        <div className="login-brand">
          <span className="brand-mark" aria-hidden>
            <BookOpenText size={24} />
          </span>
          <h1>{settings.shop_name}</h1>
          <p className="muted">Log in to open the till</p>
        </div>
        {expired && !error && (
          <Alert tone="info">
            Your session has ended. Log in again to continue; your cart is still saved.
          </Alert>
        )}
        {error && <Alert tone="danger">{error}</Alert>}
        <TextField
          label="Username"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          autoFocus
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
        <div className="login-password">
          <TextField
            label="Password"
            name="password"
            type={visible ? 'text' : 'password'}
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? 'Hide password' : 'Show password'}
          >
            {visible ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>
        <Button type="submit" block icon={LogIn} loading={busy}>
          Log in
        </Button>
      </form>
    </main>
  );
}

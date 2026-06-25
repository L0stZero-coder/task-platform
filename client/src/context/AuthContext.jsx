import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(Boolean(localStorage.getItem('wye_token')));

  useEffect(() => {
    if (!checking) return;
    api('/auth/me')
      .then((result) => setUser(result.user))
      .catch(() => localStorage.removeItem('wye_token'))
      .finally(() => setChecking(false));
  }, [checking]);

  const value = useMemo(() => ({
    user,
    checking,
    hasPermission(permission) { return user?.role === 'admin' || Boolean(user?.permissions?.[permission]); },
    login(result) { localStorage.setItem('wye_token', result.token); setUser(result.user); },
    logout() { localStorage.removeItem('wye_token'); setUser(null); },
  }), [user, checking]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}

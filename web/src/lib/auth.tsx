import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { AuthResponse, LoginInput, RegisterInput, UserDto } from '@homelink/contracts';
import { api, refreshSession, setSession, setSessionLostHandler } from './api';

/** Set when signing out could not reach the server, so the session cookie is still valid. */
const LOGOUT_PENDING = 'hl_logout_pending';
const logoutPending = {
  get: () => {
    try {
      return localStorage.getItem(LOGOUT_PENDING) === '1';
    } catch {
      return false;
    }
  },
  set: (on: boolean) => {
    try {
      if (on) localStorage.setItem(LOGOUT_PENDING, '1');
      else localStorage.removeItem(LOGOUT_PENDING);
    } catch {
      /* storage unavailable */
    }
  },
};

interface AuthState {
  /** `unreachable`: the server gave no answer, so we do not know yet whether the session is valid. */
  status: 'loading' | 'signed-in' | 'signed-out' | 'unreachable';
  user: UserDto | null;
  /** Signed out by their own choice, as opposed to an expired session or a first visit. */
  leftOnPurpose: boolean;
  /** Tries to restore the session again after "unreachable". */
  retry(): void;
  login(input: LoginInput): Promise<void>;
  register(input: RegisterInput): Promise<void>;
  logout(): Promise<void>;
  logoutEverywhere(): Promise<void>;
  /** Re-reads the profile (after a name change or email verification). */
  refreshUser(): Promise<void>;
  /** Clears local session state without calling the server (e.g. after account deletion). */
  signOutLocally(): void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [user, setUser] = useState<UserDto | null>(null);
  const [status, setStatus] = useState<AuthState['status']>('loading');
  const [leftOnPurpose, setLeftOnPurpose] = useState(false);

  const signedOut = useCallback(() => {
    setSession(null);
    setUser(null);
    setStatus('signed-out');
    qc.clear();
  }, [qc]);

  const leave = useCallback(() => {
    setLeftOnPurpose(true);
    signedOut();
  }, [signedOut]);

  const accept = useCallback((s: AuthResponse) => {
    logoutPending.set(false);
    setLeftOnPurpose(false);
    setSession(s);
    setUser(s.user);
    setStatus('signed-in');
  }, []);

  // Restore a session from the httpOnly refresh cookie, if any.
  const restore = useCallback(async () => {
    setStatus('loading');
    try {
      if (logoutPending.get()) {
        // They signed out while offline: finish that instead of signing them back in.
        await api('/api/v1/auth/logout', { method: 'POST' });
        logoutPending.set(false);
        return signedOut();
      }
      const s = await refreshSession();
      if (s) accept(s);
      else signedOut();
    } catch {
      if (logoutPending.get()) signedOut();
      else setStatus('unreachable');
    }
  }, [accept, signedOut]);

  useEffect(() => {
    if (status !== 'unreachable') return;
    const again = () => void restore();
    window.addEventListener('online', again);
    return () => window.removeEventListener('online', again);
  }, [status, restore]);

  useEffect(() => {
    setSessionLostHandler(() => {
      try {
        sessionStorage.setItem('hl_session_expired', '1');
      } catch {
        /* ignore */
      }
      signedOut();
    });
    void restore();
  }, [signedOut, restore]);

  const value = useMemo<AuthState>(
    () => ({
      status,
      user,
      leftOnPurpose,
      retry: () => void restore(),
      login: async (input) => accept(await api<AuthResponse>('/api/v1/auth/login', { method: 'POST', json: input })),
      register: async (input) => accept(await api<AuthResponse>('/api/v1/auth/register', { method: 'POST', json: input })),
      logout: async () => {
        await api('/api/v1/auth/logout', { method: 'POST' }).catch(() => logoutPending.set(true));
        leave();
      },
      logoutEverywhere: async () => {
        await api('/api/v1/auth/sessions/revoke-all', { method: 'POST' });
        leave();
      },
      refreshUser: async () => {
        const r = await api<{ user: UserDto }>('/api/v1/auth/me');
        setUser(r.user);
      },
      signOutLocally: leave,
    }),
    [status, user, leftOnPurpose, leave, restore, accept],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

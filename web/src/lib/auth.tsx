import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { AuthResponse, LoginInput, RegisterInput, UserDto } from '@homelink/contracts';
import { api, refreshSession, setAccessToken, setSessionLostHandler } from './api';

interface AuthState {
  status: 'loading' | 'signed-in' | 'signed-out';
  user: UserDto | null;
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

  const signedOut = useCallback(() => {
    setAccessToken(null);
    setUser(null);
    setStatus('signed-out');
    qc.clear();
  }, [qc]);

  useEffect(() => {
    setSessionLostHandler(() => {
      try {
        sessionStorage.setItem('hl_session_expired', '1');
      } catch {
        /* ignore */
      }
      signedOut();
    });
    // Restore a session from the httpOnly refresh cookie, if any.
    void refreshSession().then((s) => {
      if (s) {
        setUser(s.user);
        setStatus('signed-in');
      } else signedOut();
    });
  }, [signedOut]);

  const accept = (s: AuthResponse) => {
    setAccessToken(s.accessToken);
    setUser(s.user);
    setStatus('signed-in');
  };

  const value = useMemo<AuthState>(
    () => ({
      status,
      user,
      login: async (input) => accept(await api<AuthResponse>('/api/v1/auth/login', { method: 'POST', json: input })),
      register: async (input) => accept(await api<AuthResponse>('/api/v1/auth/register', { method: 'POST', json: input })),
      logout: async () => {
        await api('/api/v1/auth/logout', { method: 'POST' }).catch(() => undefined);
        signedOut();
      },
      logoutEverywhere: async () => {
        await api('/api/v1/auth/sessions/revoke-all', { method: 'POST' });
        signedOut();
      },
      refreshUser: async () => {
        const r = await api<{ user: UserDto }>('/api/v1/auth/me');
        setUser(r.user);
      },
      signOutLocally: signedOut,
    }),
    [status, user, signedOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

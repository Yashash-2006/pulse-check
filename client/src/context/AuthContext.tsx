import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { ApiError, apiRequest } from '../api';

export interface User {
  id: string;
  email: string;
  name: string | null;
}

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  apiUnreachable: boolean;
  apiErrorMessage: string | null;
  refreshUser: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, name?: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [apiUnreachable, setApiUnreachable] = useState(false);
  const [apiErrorMessage, setApiErrorMessage] = useState<string | null>(null);

  const refreshUser = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest<{ user: User }>('/api/auth/me');
      setUser(data.user);
      setApiUnreachable(false);
      setApiErrorMessage(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setUser(null);
        setApiUnreachable(false);
        setApiErrorMessage(null);
      } else if (err instanceof ApiError && (err.status === 0 || err.status >= 500)) {
        setApiUnreachable(true);
        setApiErrorMessage(err.message);
      } else {
        setUser(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const signIn = useCallback(async (email: string, password: string) => {
    const data = await apiRequest<{ user: User }>('/api/auth/sign-in', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setUser(data.user);
    setApiUnreachable(false);
    setApiErrorMessage(null);
  }, []);

  const register = useCallback(async (email: string, password: string, name?: string) => {
    const data = await apiRequest<{ user: User }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password, name }),
    });
    setUser(data.user);
    setApiUnreachable(false);
    setApiErrorMessage(null);
  }, []);

  const signOut = useCallback(async () => {
    await apiRequest('/api/auth/sign-out', { method: 'POST' }).catch(() => {});
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        apiUnreachable,
        apiErrorMessage,
        refreshUser,
        signIn,
        register,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

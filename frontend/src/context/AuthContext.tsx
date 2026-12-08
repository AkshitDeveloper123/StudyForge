import React, { createContext, useContext, useEffect, useState } from "react";
import { apiRequest, getStoredToken, setStoredToken } from "../api/client";
import type {
  AuthResponse,
  AuthUser,
  UserLearningPreferences,
} from "../types/api";

interface AuthContextValue {
  user: AuthUser | null;
  preferences: UserLearningPreferences | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => void;
  setPreferences: (prefs: UserLearningPreferences) => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [preferences, setPreferences] = useState<UserLearningPreferences | null>(
    null
  );
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setIsLoading(false);
      return;
    }

    apiRequest<{ user: AuthUser; preferences: UserLearningPreferences }>("/auth/me")
      .then((res) => {
        setUser(res.user);
        setPreferences(res.preferences);
      })
      .catch(() => {
        setStoredToken(null);
        setUser(null);
        setPreferences(null);
      })
      .finally(() => setIsLoading(false));
  }, []);

  async function login(email: string, password: string): Promise<void> {
    const res = await apiRequest<AuthResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    setStoredToken(res.token);
    setUser(res.user);
    setPreferences(res.preferences);
  }

  async function register(
    name: string,
    email: string,
    password: string
  ): Promise<void> {
    const res = await apiRequest<AuthResponse>("/auth/register", {
      method: "POST",
      body: JSON.stringify({ name, email, password }),
    });
    setStoredToken(res.token);
    setUser(res.user);
    setPreferences(res.preferences);
  }

  function logout(): void {
    setStoredToken(null);
    setUser(null);
    setPreferences(null);
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        preferences,
        isLoading,
        login,
        register,
        logout,
        setPreferences,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}

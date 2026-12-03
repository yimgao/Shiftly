import { createContext } from 'react';

export type AuthUser = {
  id: string;
  email: string | null;
};

export type AuthState = {
  /** True while the initial session lookup is still running. */
  loading: boolean;
  /** The signed-in Supabase user, if any. */
  user: AuthUser | null;
  /** True when the user explicitly chose Demo Mode. */
  demoMode: boolean;
  /** Supabase is configured and usable. */
  supabaseReady: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  enterDemoMode: () => void;
  leaveDemoMode: () => void;
};

export const AuthContext = createContext<AuthState | null>(null);

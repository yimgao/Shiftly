import { createContext } from 'react';

export type AuthUser = {
  id: string;
  email: string | null;
};

export type SignUpResult = {
  /** Supabase created the account but requires the link in the email first. */
  needsEmailConfirmation: boolean;
  /** Present when Supabase returned a session immediately (confirmation off). */
  userId: string | null;
  /** Some projects return an empty identity list for an existing email. */
  alreadyRegistered: boolean;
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
  sessionError: string | null;
  recoveryMode: boolean;
  requestPasswordReset: (email: string) => Promise<void>;
  resendConfirmation: (email: string, next?: string) => Promise<void>;
  updatePassword: (password: string) => Promise<void>;
  finishRecovery: () => void;
  signUp: (email: string, password: string, next?: string) => Promise<SignUpResult>;
  signOut: () => Promise<void>;
  enterDemoMode: () => void;
  leaveDemoMode: () => void;
};

export const AuthContext = createContext<AuthState | null>(null);

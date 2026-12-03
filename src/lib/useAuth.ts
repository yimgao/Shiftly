import { useContext } from 'react';
import { AuthContext, type AuthState } from '@/lib/auth-context';

/** Access the current auth state. Must be called inside `<AuthProvider>`. */
export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

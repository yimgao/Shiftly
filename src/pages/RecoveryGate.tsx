import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/lib/useAuth';

/** Recovery sessions must not reach dashboard effects before choosing a password. */
export default function RecoveryGate({ children }: { children: React.ReactNode }) {
  const { recoveryMode, loading } = useAuth();
  const { pathname } = useLocation();
  if (loading) return <div role="status" className="min-h-screen bg-ink-950 p-8 text-white">Checking your session…</div>;
  if (recoveryMode && pathname !== '/reset-password') return <Navigate to="/reset-password" replace />;
  return children;
}

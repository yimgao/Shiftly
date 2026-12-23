import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/lib/useAuth';

/** Recovery sessions must not reach dashboard effects before choosing a password. */
export default function RecoveryGate({ children }: { children: React.ReactNode }) {
  const { recoveryMode, loading } = useAuth();
  const { pathname } = useLocation();
  if (loading) return <div role="status" className="min-h-screen bg-bone dark:bg-[#171512] p-8 text-coal dark:text-[#F5F0E6]">Checking your session…</div>;
  if (recoveryMode && pathname !== '/reset-password') return <Navigate to="/reset-password" replace />;
  return children;
}

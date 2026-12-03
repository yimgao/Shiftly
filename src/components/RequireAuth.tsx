import { Navigate, useLocation } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/lib/useAuth';

/**
 * Guards the manager dashboard. Access is allowed when the visitor is signed
 * in to Supabase or has explicitly chosen Demo Mode; anyone else is sent to
 * the login screen.
 */
export default function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, demoMode, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ink-950 text-white">
        <Loader2 className="h-6 w-6 animate-spin text-grape-400" />
        <span className="ml-3 text-sm font-medium text-ink-300">Loading your store…</span>
      </div>
    );
  }

  if (!user && !demoMode) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  return <>{children}</>;
}

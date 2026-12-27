import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '@/lib/auth';
import RequireAuth from '@/components/RequireAuth';
import Landing from '@/pages/Landing';
import Login from '@/pages/Login';
import AuthRecovery from '@/pages/AuthRecovery';
import RecoveryGate from '@/pages/RecoveryGate';
import { StoreProvider } from '@/lib/store-context';
import JoinStore from '@/pages/JoinStore';
import JoinByCode from '@/pages/JoinByCode';
import StoreSettings from '@/pages/StoreSettings';
import Overview from '@/components/dashboard/Overview';
import Profile from '@/pages/Profile';
import StaffPortal from '@/pages/StaffPortal';
import AppLayout from '@/components/dashboard/AppLayout';
import Schedule from '@/components/dashboard/Schedule';
import Team from '@/components/dashboard/Team';
import Checklists from '@/components/dashboard/Checklists';
import Announcements from '@/components/dashboard/Announcements';
import QuickStart from '@/components/dashboard/QuickStart';

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <RecoveryGate>
        <StoreProvider>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Login />} />
          <Route path="/forgot-password" element={<AuthRecovery key="forgot" />} />
          <Route path="/reset-password" element={<AuthRecovery key="reset" />} />
          <Route path="/resend-confirmation" element={<AuthRecovery key="resend" />} />
          <Route path="/join" element={<JoinStore />} />
      <Route path="/join-code" element={<JoinByCode />} />
          <Route path="/staff/:token" element={<StaffPortal />} />
          <Route
            path="/app"
            element={
              <RequireAuth>
                <AppLayout />
              </RequireAuth>
            }
          >
            <Route index element={<Schedule />} />
            <Route path="overview" element={<Overview />} />
            <Route path="schedule" element={<Schedule />} />
            <Route path="team" element={<Team />} />
            <Route path="announcements" element={<Announcements />} />
            <Route path="checklists" element={<Checklists />} />
            <Route path="quick-start" element={<QuickStart />} />
            <Route path="profile" element={<Profile />} />
            <Route path="settings" element={<StoreSettings />} />
          </Route>
        </Routes>
        </StoreProvider>
        </RecoveryGate>
      </AuthProvider>
    </BrowserRouter>
  );
}

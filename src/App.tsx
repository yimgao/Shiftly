import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '@/lib/auth';
import RequireAuth from '@/components/RequireAuth';
import Landing from '@/pages/Landing';
import Login from '@/pages/Login';
import StaffPortal from '@/pages/StaffPortal';
import AppLayout from '@/components/dashboard/AppLayout';
import Schedule from '@/components/dashboard/Schedule';
import Team from '@/components/dashboard/Team';
import Checklists from '@/components/dashboard/Checklists';
import QuickStart from '@/components/dashboard/QuickStart';

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Login />} />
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
            <Route path="schedule" element={<Schedule />} />
            <Route path="team" element={<Team />} />
            <Route path="checklists" element={<Checklists />} />
            <Route path="quick-start" element={<QuickStart />} />
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}

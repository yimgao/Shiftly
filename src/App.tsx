import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import Landing from '@/pages/Landing';
import AppLayout from '@/components/dashboard/AppLayout';
import QuickStart from '@/components/dashboard/QuickStart';
import Schedule from '@/components/dashboard/Schedule';
import Checklists from '@/components/dashboard/Checklists';
import Team from '@/components/dashboard/Team';

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/app" element={<AppLayout />}>
          <Route index element={<Navigate to="/app/schedule" replace />} />
          <Route path="quick-start" element={<QuickStart />} />
          <Route path="schedule" element={<Schedule />} />
          <Route path="checklists" element={<Checklists />} />
          <Route path="team" element={<Team />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

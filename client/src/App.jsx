import { BrowserRouter, Routes, Route, Navigate, useSearchParams } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { AuthProvider } from './context/AuthContext';
import { SocketProvider } from './context/SocketContext';
import { NotificationProvider } from './context/NotificationContext';
import { SavedProfessionalsProvider } from './context/SavedProfessionalsContext';
import ProtectedRoute from './components/ProtectedRoute';
import LandingPage from './pages/LandingPage';
import Login from './pages/Login';
import Register from './pages/Register';
import CustomerDashboard from './pages/CustomerDashboard';
import ProviderDashboard from './pages/ProviderDashboard';
import ServicesDashboard from './pages/ServicesDashboard';
import PublicLayout from './layouts/PublicLayout';
import { CustomerDashboardLayout, ProviderDashboardLayout } from './layouts/DashboardLayouts';

function CustomerDashboardRoute() {
  const [searchParams] = useSearchParams();
  return searchParams.get('section') === 'services' ? <ServicesDashboard/> : <CustomerDashboard/>;
}

function AppShell() {
  const [theme, setTheme] = useState(() => {
    return localStorage.getItem('fixnear_theme') || 'light';
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('fixnear_theme', theme);
  }, [theme]);

  const toggleTheme = () => setTheme(prev => prev === 'light' ? 'dark' : 'light');

  return (
    <div className="min-h-screen flex flex-col fn-bg fn-text">
      <main className="flex-1 flex flex-col">
        <Routes>
          <Route path="/" element={<PublicLayout showNavbar={false}><LandingPage onToggleTheme={toggleTheme} theme={theme}/></PublicLayout>} />
          <Route element={<PublicLayout onToggleTheme={toggleTheme} theme={theme} />}>
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
          </Route>
          <Route element={<ProtectedRoute allowedRoles={['customer']}><CustomerDashboardLayout/></ProtectedRoute>}>
            <Route path="/customer" element={<CustomerDashboardRoute/>}/>
            <Route path="/customer/services" element={<Navigate to="/customer?section=services" replace/>}/>
          </Route>
          <Route element={<ProtectedRoute allowedRoles={['provider']}><ProviderDashboardLayout/></ProtectedRoute>}>
            <Route path="/provider" element={<ProviderDashboard/>}/>
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <SocketProvider>
          <SavedProfessionalsProvider>
            <NotificationProvider>
              <AppShell />
            </NotificationProvider>
          </SavedProfessionalsProvider>
        </SocketProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;

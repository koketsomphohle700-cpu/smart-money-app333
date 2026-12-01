import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useSession } from './session';
import Landing from './pages/Landing';
import Login from './pages/Login';
import Register from './pages/Register';
import Pay from './pages/Pay';
import Dashboard from './pages/Dashboard';
import Scanner from './pages/Scanner';
import Report from './pages/Report';
import History from './pages/History';
import Admin from './pages/Admin';
import AdminLogin from './pages/AdminLogin';
import Activate from './pages/Activate';
import { Shell } from './components/Layout';

function Loading() {
  return (
    <Shell>
      <section className="section">
        <div className="container" style={{ maxWidth: 520 }}>
          <div className="card stack-sm center">
            <div className="spinner" />
            <p className="small muted">Checking your licence…</p>
          </div>
        </div>
      </section>
    </Shell>
  );
}

function NotFound() {
  return (
    <Shell>
      <section className="section">
        <div className="container center stack-sm" style={{ maxWidth: 520 }}>
          <span className="eyebrow">404</span>
          <h1 className="h2">That page does not exist.</h1>
          <a className="btn btn-gold" href="/">Back to home</a>
        </div>
      </section>
    </Shell>
  );
}

function Protected({ children, adminOnly = false }: { children: React.ReactNode; adminOnly?: boolean }) {
  const { user, loading } = useSession();
  const location = useLocation();
  if (loading) return <Loading />;
  if (!user) return <Navigate to={adminOnly ? '/admin/login' : '/login'} replace state={{ from: location.pathname }} />;
  if (adminOnly && user.role !== 'ADMIN') return <Navigate to="/app" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/pay" element={<Pay />} />
      <Route
        path="/app"
        element={
          <Protected>
            <Dashboard />
          </Protected>
        }
      />
      <Route
        path="/app/scan"
        element={
          <Protected>
            <Scanner />
          </Protected>
        }
      />
      <Route
        path="/app/reports/:id"
        element={
          <Protected>
            <Report />
          </Protected>
        }
      />
      <Route
        path="/app/history"
        element={
          <Protected>
            <History />
          </Protected>
        }
      />
      <Route
        path="/app/activate"
        element={
          <Protected>
            <Activate />
          </Protected>
        }
      />
      <Route path="/admin/login" element={<AdminLogin />} />
      <Route
        path="/admin"
        element={
          <Protected adminOnly>
            <Admin />
          </Protected>
        }
      />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

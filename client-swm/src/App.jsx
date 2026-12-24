import React, { useState, useEffect, lazy, Suspense } from 'react';
import { Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { Spin, App as AntApp } from 'antd';
import api, { clearApiCache } from './api';

const NotificationPermissionPrompt = lazy(() => import('./components/NotificationPermissionPrompt'));

const Login = lazy(() => import('./pages/Login'));
const SellerApp = lazy(() => import('./pages/pos/SellerApp'));
const SupervisorDashboard = lazy(() => import('./pages/admin/SupervisorDashboard'));
const SalesReportsPage = lazy(() => import('./pages/admin/supervisor/SalesReportsPage'));
const TreasuryPage = lazy(() => import('./pages/admin/supervisor/TreasuryPage'));
const InventoryPage = lazy(() => import('./pages/admin/supervisor/InventoryPage'));
const SettingsPage = lazy(() => import('./pages/admin/supervisor/SettingsPage'));
const StockAlertsPage = lazy(() => import('./pages/admin/supervisor/StockAlertsPage'));
const AdminApp = lazy(() => import('./pages/admin/AdminApp'));
const EcomWarehouseApp = lazy(() => import('./pages/ecom/EcomWarehouseApp'));
const WarehouseManagerApp = lazy(() => import('./pages/warehouse/WarehouseManagerApp'));

const PageLoader = (
  <div style={{ display: 'flex', height: '100vh', alignItems: 'center', justifyContent: 'center' }}>
    <Spin size="large" />
  </div>
);

/**
 * Helper to identify if user belongs to an E-Commerce warehouse
 */
export function isEcomWarehouseUser(user) {
  if (!user) return false;
  return user.branchType === 'ecom_warehouse' || user.branchCode === 'BR-ECOM';
}

/**
 * Strict Role-Based Protected Route Guard
 * Never blindly falls back to lower-privileged routes.
 * If unauthorized, bounces the user directly to their respective role-based home.
 */
function ProtectedRoute({ currentUser, allowedRoles, requiredBranchType, children }) {
  const { message } = AntApp.useApp();
  const location = useLocation();

  const isEcom = isEcomWarehouseUser(currentUser);
  const isAdmin = currentUser ? ['admin', 'super_admin'].includes(currentUser.role) : false;
  const isSupervisor = currentUser ? (currentUser.role === 'supervisor' || currentUser.isSupervisor === true) : false;
  const isSalesperson = currentUser ? (currentUser.role === 'salesperson' || currentUser.role === 'branch_account') : false;
  const isAllowed = currentUser
    ? (allowedRoles.includes(currentUser.role) || (isSalesperson && allowedRoles.includes('salesperson')) || (isSupervisor && allowedRoles.includes('supervisor')) || (isAdmin && allowedRoles.includes('admin')))
    : false;

  const shouldBounceEcom = Boolean(currentUser) && isEcom && !isAdmin && (location.pathname === '/pos' || location.pathname.startsWith('/supervisor'));
  const shouldBounceReqEcom = Boolean(currentUser) && requiredBranchType === 'ecom_warehouse' && !isEcom && !isAdmin;
  const shouldBounceWarehouse = Boolean(currentUser) && currentUser.role === 'warehouse_manager' && !isAllowed;
  const shouldBounceNotAllowed = Boolean(currentUser) && !isAllowed && !shouldBounceWarehouse;

  useEffect(() => {
    if (!currentUser) return;
    if (shouldBounceEcom) {
      message.info('تم توجيهك إلى بوابة مستودع المتجر الإلكتروني المخصصة لفرعك.');
    } else if (shouldBounceReqEcom) {
      message.warning('هذه البوابة مخصصة لمستودع المتجر الإلكتروني فقط.');
    } else if (shouldBounceWarehouse) {
      message.warning('غير مصرح لك بالوصول إلى هذه الشاشة. تم توجيهك إلى بوابة مدير المخازن.');
    } else if (shouldBounceNotAllowed) {
      message.warning('غير مصرح لك بالوصول إلى هذه الصفحة. تم توجيهك إلى شاشتك المخصصة.');
    }
  }, [Boolean(currentUser), shouldBounceEcom, shouldBounceReqEcom, shouldBounceWarehouse, shouldBounceNotAllowed]);

  if (!currentUser) {
    return <Navigate to="/login" replace />;
  }

  if (shouldBounceEcom) {
    return <Navigate to="/ecom" replace />;
  }

  if (shouldBounceReqEcom || shouldBounceWarehouse || shouldBounceNotAllowed) {
    return <RoleRootRedirect currentUser={currentUser} />;
  }

  return children;
}

/**
 * Root Redirection helper based on user authentication, branch type, and role
 */
function RoleRootRedirect({ currentUser }) {
  if (!currentUser) {
    return <Navigate to="/login" replace />;
  }

  // 1. E-Commerce Warehouse Portal (Orders, Inventory, Analytics)
  if (isEcomWarehouseUser(currentUser)) {
    return <Navigate to="/ecom" replace />;
  }

  const isSupervisor = currentUser.role === 'supervisor' || currentUser.isSupervisor === true;
  const isAdmin = ['admin', 'super_admin'].includes(currentUser.role);
  const isWarehouseManager = currentUser.role === 'warehouse_manager';

  // Dedicated Warehouse Manager Portal
  if (isWarehouseManager) {
    return <Navigate to="/warehouse-manager" replace />;
  }

  // 2. Main Admin Portal
  if (isAdmin) {
    return <Navigate to="/dashboard" replace />;
  }

  // 3. Retail Branch Supervisor Dashboard
  if (isSupervisor) {
    return <Navigate to="/supervisor-dashboard" replace />;
  }

  // 4. Retail Branch POS Cashier
  if (currentUser.role === 'salesperson') {
    return <Navigate to="/pos" replace />;
  }

  return <Navigate to="/pos" replace />;
}

export default function App() {
  const { notification } = AntApp.useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const [currentUser, setCurrentUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;
    const initAuth = async () => {
      const storedUser = localStorage.getItem('user');
      const token = localStorage.getItem('accessToken');
      if (storedUser && token) {
        try {
          const user = JSON.parse(storedUser);
          if (isMounted) {
            setCurrentUser(user);
            setLoading(false);
          }

          // Verify token and session freshness in background
          try {
            const res = await api.get('/api/auth/me');
            if (res.data?.success && res.data?.data) {
              const freshUser = { ...user, ...res.data.data };
              if (isMounted) setCurrentUser(freshUser);
              localStorage.setItem('user', JSON.stringify(freshUser));
            } else {
              throw new Error('Invalid user session');
            }
          } catch (authErr) {
            if (authErr.response?.status === 401 || authErr.response?.status === 403) {
              clearApiCache();
              localStorage.clear();
              if (isMounted) setCurrentUser(null);
            }
          }
        } catch (e) {
          clearApiCache();
          localStorage.clear();
          if (isMounted) setCurrentUser(null);
        }
      } else {
        clearApiCache();
        localStorage.clear();
        if (isMounted) setCurrentUser(null);
      }
      if (isMounted) setLoading(false);
    };

    initAuth();
    return () => {
      isMounted = false;
    };
  }, []);

  // Prevent DevTools console from opening on hardware barcode scanner burst (F12, Ctrl+Shift+I/J/C)
  useEffect(() => {
    const handleScannerDevToolsBlock = (e) => {
      if (
        e.key === 'F12' ||
        e.keyCode === 123 ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && ['I', 'i', 'J', 'j', 'C', 'c'].includes(e.key))
      ) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', handleScannerDevToolsBlock, true);
    return () => window.removeEventListener('keydown', handleScannerDevToolsBlock, true);
  }, []);

  const handleLoginSuccess = (user) => {
    clearApiCache();
    setCurrentUser(user);
  };

  // Push Notifications Setup for System Owner & Admins (lazily loaded to keep initial bundle lean)
  const isPrivileged = ['super_admin', 'admin'].includes(currentUser?.role) || Boolean(currentUser?.isMainWarehouse);
  useEffect(() => {
    if (!isPrivileged) return;
    let active = true;
    let unsubscribe = null;

    const toCleanRoute = (url) => {
      if (!url) return '/dashboard';
      return url.replace(/^https?:\/\/[^\/]+/, '').replace(/^\/swm-admin/, '') || '/dashboard';
    };

    import('./utils/pushNotifications')
      .then(({ onForegroundMessage }) => {
        if (!active) return;
        return onForegroundMessage((payload) => {
          const title = payload.notification?.title || payload.data?.title || 'إشعار فوري جديد';
          const description = payload.notification?.body || payload.data?.body || '';
          const targetUrl = payload.data?.actionUrl || '/dashboard';
          const cleanRoute = toCleanRoute(targetUrl);

          notification.open({
            message: <span style={{ fontWeight: 800, color: '#C8A45C' }}>{title}</span>,
            description: (
              <div style={{ cursor: 'pointer' }} onClick={() => navigate(cleanRoute)}>
                <div>{description}</div>
                <div style={{ marginTop: 4, fontSize: 11, color: '#0284c7', textDecoration: 'underline' }}>
                  انقر هنا لعرض كافة تفاصيل العملية
                </div>
              </div>
            ),
            placement: 'bottomLeft',
            duration: 8,
            onClick: () => navigate(cleanRoute)
          });
        });
      })
      .then((unsub) => {
        if (!active) {
          if (typeof unsub === 'function') unsub();
        } else {
          unsubscribe = unsub;
        }
      })
      .catch(() => {});

    const handleSwMessage = (event) => {
      if (event.data?.type === 'NOTIFICATION_CLICK' && event.data?.actionUrl) {
        const cleanRoute = toCleanRoute(event.data.actionUrl);
        navigate(cleanRoute);
      }
    };

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
    }

    return () => {
      active = false;
      if (typeof unsubscribe === 'function') unsubscribe();
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      }
    };
  }, [isPrivileged]);

  const handleLogout = async () => {
    try {
      const refreshToken = localStorage.getItem('refreshToken');
      if (refreshToken) {
        await api.post('/api/auth/logout', { refreshToken });
      }
    } catch (e) {
      // ignore
    } finally {
      clearApiCache();
      localStorage.clear();
      setCurrentUser(null);
      navigate('/login', { replace: true });
    }
  };

  if (loading) {
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          height: '100vh',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 12
        }}
      >
        <Spin size="large" />
        <span style={{ color: '#64748b', fontSize: 14 }}>جاري التحميل...</span>
      </div>
    );
  }

  return (
    <>
      {isPrivileged && (
        <Suspense fallback={null}>
          <NotificationPermissionPrompt currentUser={currentUser} />
        </Suspense>
      )}
      <Suspense fallback={PageLoader}>
      <Routes>
      {/* Public Login Route */}
      <Route
        path="/login"
        element={
          currentUser ? (
            <RoleRootRedirect currentUser={currentUser} />
          ) : (
            <Login onLoginSuccess={handleLoginSuccess} />
          )
        }
      />

      {/* E-Commerce Warehouse Portal Route (Orders, Inventory, Analytics) */}
      <Route
        path="/ecom/*"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            allowedRoles={['salesperson', 'supervisor', 'admin', 'super_admin']}
            requiredBranchType="ecom_warehouse"
          >
            <EcomWarehouseApp
              currentUser={currentUser}
              onLogout={handleLogout}
              onSupervisorUnlock={(elevatedUser) => {
                clearApiCache();
                setCurrentUser(elevatedUser);
              }}
            />
          </ProtectedRoute>
        }
      />
      <Route
        path="/ecom"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            allowedRoles={['salesperson', 'supervisor', 'admin', 'super_admin']}
            requiredBranchType="ecom_warehouse"
          >
            <EcomWarehouseApp
              currentUser={currentUser}
              onLogout={handleLogout}
              onSupervisorUnlock={(elevatedUser) => {
                clearApiCache();
                setCurrentUser(elevatedUser);
              }}
            />
          </ProtectedRoute>
        }
      />

      {/* POS / Sales Terminal Route (salesperson, supervisor, admin, super_admin) */}
      <Route
        path="/pos"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            allowedRoles={['salesperson', 'supervisor', 'admin', 'super_admin']}
          >
            <SellerApp
              currentUser={currentUser}
              onSwitchToAdmin={() => {
                if (currentUser.role === 'warehouse_manager') {
                  navigate('/warehouse-manager');
                } else if (currentUser.role === 'supervisor' || currentUser.isSupervisor) {
                  navigate('/supervisor-dashboard');
                } else if (['admin', 'super_admin'].includes(currentUser.role)) {
                  navigate('/dashboard');
                } else {
                  navigate('/pos');
                }
              }}
              onLogout={handleLogout}
              onSupervisorUnlock={(elevatedUser) => {
                clearApiCache();
                setCurrentUser(elevatedUser);
              }}
            />
          </ProtectedRoute>
        }
      />

      {/* Supervisor Navigation Hub (4 Clickable Cards) */}
      <Route
        path="/supervisor-dashboard"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            allowedRoles={['supervisor', 'admin', 'super_admin']}
          >
            <SupervisorDashboard
              currentUser={currentUser}
              onSwitchToPos={() => navigate('/pos')}
              onLogout={handleLogout}
            />
          </ProtectedRoute>
        }
      />
      <Route
        path="/supervisor-dashboard/*"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            allowedRoles={['supervisor', 'admin', 'super_admin']}
          >
            <SupervisorDashboard
              currentUser={currentUser}
              onSwitchToPos={() => navigate('/pos')}
              onLogout={handleLogout}
            />
          </ProtectedRoute>
        }
      />
      <Route
        path="/supervisor"
        element={<Navigate to="/supervisor-dashboard" replace />}
      />

      {/* Comprehensive Sales & Reports Page (Supervisor, Admin & Super Admin - NEVER Salesperson/POS) */}
      <Route
        path="/admin/sales-reports"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            allowedRoles={['supervisor', 'admin', 'super_admin']}
          >
            <SalesReportsPage currentUser={currentUser} />
          </ProtectedRoute>
        }
      />
      <Route
        path="/sales-reports"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            allowedRoles={['supervisor', 'admin', 'super_admin']}
          >
            <SalesReportsPage currentUser={currentUser} />
          </ProtectedRoute>
        }
      />
      <Route
        path="/supervisor/sales-reports"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            allowedRoles={['supervisor', 'admin', 'super_admin']}
          >
            <SalesReportsPage currentUser={currentUser} />
          </ProtectedRoute>
        }
      />

      <Route
        path="/supervisor/treasury"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            allowedRoles={['supervisor', 'admin', 'super_admin']}
          >
            <TreasuryPage currentUser={currentUser} />
          </ProtectedRoute>
        }
      />

      <Route
        path="/supervisor/inventory"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            allowedRoles={['supervisor', 'admin', 'super_admin']}
          >
            <InventoryPage currentUser={currentUser} />
          </ProtectedRoute>
        }
      />

      <Route
        path="/supervisor/settings"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            allowedRoles={['supervisor', 'admin', 'super_admin']}
          >
            <SettingsPage currentUser={currentUser} />
          </ProtectedRoute>
        }
      />

      {/* Stock Alerts & Warnings Route (Accessible to salesperson, supervisor, admin) */}
      <Route
        path="/alerts"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            allowedRoles={['salesperson', 'supervisor', 'admin', 'super_admin']}
          >
            <StockAlertsPage currentUser={currentUser} />
          </ProtectedRoute>
        }
      />
      <Route
        path="/low-stock"
        element={<Navigate to="/alerts" replace />}
      />
      <Route
        path="/supervisor/alerts"
        element={<Navigate to="/alerts" replace />}
      />

      {/* Dedicated Warehouse Manager Portal Route */}
      <Route
        path="/warehouse-manager/*"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            allowedRoles={['warehouse_manager', 'admin', 'super_admin']}
          >
            <WarehouseManagerApp
              currentUser={currentUser}
              onLogout={handleLogout}
            />
          </ProtectedRoute>
        }
      />
      <Route
        path="/warehouse-manager"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            allowedRoles={['warehouse_manager', 'admin', 'super_admin']}
          >
            <WarehouseManagerApp
              currentUser={currentUser}
              onLogout={handleLogout}
            />
          </ProtectedRoute>
        }
      />

      {/* Main Admin Dashboard & Executive Portal Route (admin, super_admin) */}
      <Route
        path="/dashboard"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            allowedRoles={['admin', 'super_admin']}
          >
            <AdminApp
              currentUser={currentUser}
              onSwitchToPos={() => navigate('/pos')}
              onLogout={handleLogout}
            />
          </ProtectedRoute>
        }
      />
      <Route
        path="/dashboard/*"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            allowedRoles={['admin', 'super_admin']}
          >
            <AdminApp
              currentUser={currentUser}
              onSwitchToPos={() => navigate('/pos')}
              onLogout={handleLogout}
            />
          </ProtectedRoute>
        }
      />

      {/* /admin smart aliases based on role & branch type */}
      <Route
        path="/admin"
        element={<RoleRootRedirect currentUser={currentUser} />}
      />
      <Route
        path="/admin/*"
        element={<RoleRootRedirect currentUser={currentUser} />}
      />

      {/* Customer Loyalty and Store Settings Shortcuts */}
      <Route
        path="/customers"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            allowedRoles={['admin', 'super_admin']}
          >
            <Navigate to="/dashboard/customers" replace />
          </ProtectedRoute>
        }
      />
      <Route
        path="/clients"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            allowedRoles={['admin', 'super_admin']}
          >
            <Navigate to="/dashboard/customers" replace />
          </ProtectedRoute>
        }
      />
      <Route
        path="/loyalty-settings"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            allowedRoles={['admin', 'super_admin']}
          >
            <Navigate to="/dashboard/loyalty_settings" replace />
          </ProtectedRoute>
        }
      />
      <Route
        path="/loyalty"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            allowedRoles={['admin', 'super_admin']}
          >
            <Navigate to="/dashboard/loyalty_settings" replace />
          </ProtectedRoute>
        }
      />
      <Route
        path="/storefront"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            allowedRoles={['admin', 'super_admin']}
          >
            <Navigate to="/dashboard/store_settings" replace />
          </ProtectedRoute>
        }
      />
      <Route
        path="/store-settings"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            allowedRoles={['admin', 'super_admin']}
          >
            <Navigate to="/dashboard/store_settings" replace />
          </ProtectedRoute>
        }
      />
      <Route
        path="/settings"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            allowedRoles={['admin', 'super_admin']}
          >
            <Navigate to="/dashboard/loyalty_settings" replace />
          </ProtectedRoute>
        }
      />
      <Route
        path="/sales-settings"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            allowedRoles={['admin', 'super_admin']}
          >
            <Navigate to="/dashboard/sales_settings" replace />
          </ProtectedRoute>
        }
      />
      <Route
        path="/invoice-settings"
        element={
          <ProtectedRoute
            currentUser={currentUser}
            allowedRoles={['admin', 'super_admin']}
          >
            <Navigate to="/dashboard/sales_settings" replace />
          </ProtectedRoute>
        }
      />

      {/* Root Route Smart Role Redirection */}
      <Route path="/" element={<RoleRootRedirect currentUser={currentUser} />} />

      {/* Catch-all Route */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </Suspense>
  </>
  );
}

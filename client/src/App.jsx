// Purpose: Route table. Each page loads on demand so the first screen appears quickly.

import { Suspense, lazy } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout.jsx';
import { Spinner } from './components/ui.jsx';
import { AppProvider, useApp } from './context/AppContext.jsx';
import { CartProvider } from './context/CartContext.jsx';

const Dashboard = lazy(() => import('./pages/Dashboard.jsx'));
const PointOfSale = lazy(() => import('./pages/PointOfSale.jsx'));
const Inventory = lazy(() => import('./pages/Inventory.jsx'));
const Publishers = lazy(() => import('./pages/Publishers.jsx'));
const PublisherLedger = lazy(() => import('./pages/PublisherLedger.jsx'));
const Sales = lazy(() => import('./pages/Sales.jsx'));
const Receipt = lazy(() => import('./pages/Receipt.jsx'));
const Reports = lazy(() => import('./pages/Reports.jsx'));
const Settings = lazy(() => import('./pages/Settings.jsx'));
const Login = lazy(() => import('./pages/Login.jsx'));
const NotFound = lazy(() => import('./pages/NotFound.jsx'));

const page = (Component) => (
  <Suspense fallback={<Spinner />}>
    <Component />
  </Suspense>
);

function Screens() {
  const { loggedIn } = useApp();
  // Why: Every page needs a token, so nothing else is mounted (or fetched) until there is one.
  if (!loggedIn) return page(Login);
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={page(Dashboard)} />
        <Route path="pos" element={page(PointOfSale)} />
        <Route path="inventory" element={page(Inventory)} />
        <Route path="publishers" element={page(Publishers)} />
        <Route path="publishers/:id" element={page(PublisherLedger)} />
        <Route path="sales" element={page(Sales)} />
        <Route path="sales/:id" element={page(Receipt)} />
        <Route path="reports" element={page(Reports)} />
        <Route path="settings" element={page(Settings)} />
        <Route path="*" element={page(NotFound)} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <AppProvider>
      <CartProvider>
        <BrowserRouter>
          <Screens />
        </BrowserRouter>
      </CartProvider>
    </AppProvider>
  );
}

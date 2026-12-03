import { render } from 'preact';
import { LocationProvider, ErrorBoundary, Router, Route } from 'preact-iso';

import MyWorkPage from './pages/MyWorkPage.jsx';
import BoardPage from './pages/BoardPage.jsx';
import OrdersPage from './pages/OrdersPage.jsx';
import OrderWorkspace from './pages/OrderWorkspace.jsx';
import DeliveryPage from './pages/DeliveryPage.jsx';
import EmployeePage from './pages/EmployeePage.jsx';
import SettingsPage from './pages/SettingsPage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';
import PreviewBar from './ui/PreviewBar.jsx';
import { applyDirection } from './lib/i18n.js';

export default async () => {
  applyDirection();
  render(<App />, document.body);
};

function App() {
  return (
    <LocationProvider>
      {/* Shopify Admin sidebar navigation */}
      <s-app-nav>
        <s-link href="/">مهامي · My Work</s-link>
        <s-link href="/board">لوحة المدير · Manager board</s-link>
        <s-link href="/orders">الطلبات · Orders</s-link>
        <s-link href="/delivery">التوصيل · Delivery</s-link>
        <s-link href="/employees">الفريق · Team</s-link>
        <s-link href="/settings">الإعدادات · Settings</s-link>
      </s-app-nav>
      <PreviewBar />
      <ErrorBoundary>
        <Router>
          <Route path="/" component={MyWorkPage} />
          <Route path="/board" component={BoardPage} />
          <Route path="/orders" component={OrdersPage} />
          <Route path="/orders/:id" component={OrderWorkspace} />
          <Route path="/delivery" component={DeliveryPage} />
          <Route path="/employees" component={EmployeePage} />
          <Route path="/settings" component={SettingsPage} />
          <Route default component={NotFoundPage} />
        </Router>
      </ErrorBoundary>
    </LocationProvider>
  );
}

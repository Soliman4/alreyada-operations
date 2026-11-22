
import { render } from 'preact';
import {
  LocationProvider,
  ErrorBoundary,
  Router,
  Route,
} from 'preact-iso';

import HomePage from './pages/HomePage.jsx';
import SettingsPage from './pages/SettingsPage.jsx';
import DeliveryPage from './pages/DeliveryPage.jsx';
import EmployeePage from './pages/EmployeePage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';

export default async () => {
  render(<App />, document.body);
};

function App() {
  return (
    <LocationProvider>
      <s-app-nav>
        <s-link href="/">Orders</s-link>
        <s-link href="/delivery">Delivery Management</s-link>
        <s-link href="/employees">Employees</s-link>
        <s-link href="/settings">Settings</s-link>
      </s-app-nav>

      <ErrorBoundary>
        <Router>
          <Route path="/" component={HomePage} />
          <Route path="/settings" component={SettingsPage} />
          <Route path="/delivery" component={DeliveryPage} />
          <Route path="/employees" component={EmployeePage} />
          <Route default component={NotFoundPage} />
        </Router>
      </ErrorBoundary>
    </LocationProvider>
  );
}

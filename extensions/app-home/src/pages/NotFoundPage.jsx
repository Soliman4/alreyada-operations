import { useLocation } from 'preact-iso';
import { tr } from '../lib/i18n.js';
import { Page, Card, Button, Empty } from '../ui/kit.jsx';

export default function NotFoundPage() {
  const { route } = useLocation();
  return (
    <Page title={tr('الصفحة غير موجودة', 'Page not found')}>
      <Card>
        <Empty title={tr('هذه الصفحة غير موجودة', 'This page does not exist')}>
          <div style={{ marginTop: '12px' }}><Button variant="primary" onClick={() => route('/')}>{tr('العودة لمهامي', 'Back to My Work')}</Button></div>
        </Empty>
      </Card>
    </Page>
  );
}

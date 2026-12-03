// Shown only in the Nile App DEVELOPMENT PREVIEW (a Shopify app other than the
// production Alreyada Operations app). It labels every screen as demo data and lets
// the reviewer switch the demo employee, because the preview backend ignores the
// real Shopify user. The production app never renders it (mode "production").
import { useEffect, useState } from 'preact/hooks';
import { backendInfo, sessionToken } from '../lib/api.js';
import { tr } from '../lib/i18n.js';
import { Alert, Select } from './kit.jsx';

export default function PreviewBar() {
  const [info, setInfo] = useState(null);
  const [users, setUsers] = useState(null);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const b = await backendInfo();
        if (!live) return;
        setInfo(b);
        if (b.mode === 'preview' && b.url) {
          const r = await fetch(`${b.url}/__preview/as`, { headers: { Authorization: `Bearer ${await sessionToken()}` } });
          const j = await r.json();
          if (live && j?.success) setUsers(j);
        }
      } catch { /* the pages show their own errors */ }
    })();
    return () => { live = false; };
  }, []);

  if (!info || info.mode !== 'preview') return null;
  if (!info.url) {
    return <Alert tone="critical" title={tr('معاينة Nile App · لا يوجد خادم تجريبي', 'Nile App preview · no preview backend')}>{info.error}</Alert>;
  }

  async function switchUser(as) {
    try {
      await fetch(`${info.url}/__preview/as`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${await sessionToken()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ as }),
      });
    } finally {
      location.reload();
    }
  }

  return (
    <Alert tone="warning" title={tr('معاينة Nile App · بيانات تجريبية فقط', 'Nile App preview · demo data only')}>
      {tr('غير متصل بطلبات أو عملاء حقيقيين. أي تغيير يُمسح عند إعادة تشغيل الخادم التجريبي.',
        'Not connected to real orders or customers. Changes reset when the preview backend restarts.')}
      {users ? (
        <Select label={tr('تصفح كموظف تجريبي', 'View as demo employee')} value={users.as} onValue={switchUser}
          options={users.users.map(u => ({ value: u, label: u }))} />
      ) : null}
    </Alert>
  );
}

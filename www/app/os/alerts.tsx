'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from './crm';
import { Icon } from './icons';
import type { OsUser } from '@/lib/os-roles';

type Status = { ready: boolean; publicKey?: string; devices?: number; email: boolean; hasEmail?: boolean };

const keyBytes = (b64: string) => {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};
export const pushSupported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const isIOS = () => typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent);

async function currentSub() {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration('/os/');
  return reg ? reg.pushManager.getSubscription() : null;
}

export async function turnOnAlerts(publicKey: string) {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Alerts are blocked. Allow notifications for this site in your phone or browser settings, then try again.');
  const reg = (await navigator.serviceWorker.getRegistration('/os/')) ?? (await navigator.serviceWorker.register('/os/sw.js', { scope: '/os/' }));
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
  await api('/api/os/notify', { action: 'subscribe', sub: sub.toJSON() });
  await api('/api/os/notify', { action: 'test' });
}

// Account › Alerts: phone and desktop alerts for the morning to-do list and messages, plus email.
export function AlertsSetup({ user, notify }: { user: OsUser; notify: (m: string) => void }) {
  const [s, setS] = useState<Status | null>(null);
  const [onHere, setOnHere] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      setS(await api<Status>('/api/os/notify'));
      setOnHere(!!(await currentSub()) && Notification.permission === 'granted');
    } catch {
      setS({ ready: false, email: false });
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  if (!s) return null;
  const standalone = typeof window !== 'undefined' && window.matchMedia('(display-mode: standalone)').matches;
  return (
    <div className="al-box">
      <div className="aos-eyebrow">Alerts</div>
      <p className="aos-small">Your to-do list every weekday morning, and a heads-up when someone messages you or @mentions you.</p>
      {!s.ready ? (
        <p className="aos-muted aos-small">Alerts turn on once the team database is connected.</p>
      ) : !pushSupported() ? (
        <p className="aos-small al-hint">
          {isIOS() && !standalone
            ? 'On iPhone: tap the Share button, choose Add to Home Screen, open ROLA OS from your home screen, then come back here to turn on alerts.'
            : 'This browser can’t show alerts. Try Chrome, Edge or Safari, or add ROLA OS to your home screen.'}
        </p>
      ) : onHere ? (
        <div className="al-row">
          <span className="al-on">
            <Icon name="bell" size={16} /> On for this device
          </span>
          <button className="aos-ghost" disabled={busy} onClick={async () => (await api('/api/os/notify', { action: 'test' }), notify('Test alert sent.'))}>
            Send a test
          </button>
          <button
            className="aos-ghost"
            disabled={busy}
            onClick={async () => {
              const sub = await currentSub();
              await sub?.unsubscribe();
              await api('/api/os/notify', { action: 'unsubscribe', endpoint: sub?.endpoint });
              load();
            }}
          >
            Turn off
          </button>
        </div>
      ) : (
        <button
          className="aos-btn aos-self-start"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await turnOnAlerts(s.publicKey!);
              notify('Alerts are on. You should see a test alert now.');
              load();
            } catch (e) {
              notify(e instanceof Error ? e.message : 'Could not turn on alerts.');
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? 'Turning on' : 'Turn on alerts on this device'}
        </button>
      )}
      <p className="aos-muted aos-small">
        {!s.email
          ? 'Email alerts aren’t switched on for the team yet.'
          : user.profile.email
            ? `Email copies go to ${user.profile.email}. Messages are emailed only when phone alerts are off.`
            : 'Add your email to your profile above to also get the morning list by email.'}
      </p>
    </div>
  );
}

// A one-line nudge on the dashboard until alerts are on for this device.
export function AlertsNudge({ go }: { go: () => void }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    let off = false;
    try {
      off = localStorage.getItem('rola-alerts-nudge') === 'off';
    } catch {}
    if (off) return;
    (async () => {
      const on = pushSupported() && Notification.permission === 'granted' && !!(await currentSub());
      setShow(!on);
    })().catch(() => {});
  }, []);
  if (!show) return null;
  return (
    <div className="al-nudge">
      <Icon name="bell" size={18} />
      <span>Get your morning to-do list and messages on your phone.</span>
      <button className="aos-btn st-btn-sm" onClick={go}>
        Turn on alerts
      </button>
      <button
        className="st-x"
        aria-label="Hide"
        onClick={() => {
          try {
            localStorage.setItem('rola-alerts-nudge', 'off');
          } catch {}
          setShow(false);
        }}
      >
        ×
      </button>
    </div>
  );
}

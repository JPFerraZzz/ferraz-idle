'use strict';

// Alerts through ntfy. A sideloaded app gets no push, so the server sends the alert.
// Does nothing without NTFY_URL. The URL is never logged: anyone who knows the topic can read the alerts.

const MINUTE = 60_000;
const COOLDOWN_MS = 30 * MINUTE; // minimum gap between alerts of the same kind

const ALERTS = [
  {
    key: 'needs-login',
    afterMs: 0,
    when: (s) => s.state === 'needs-login',
    text: () => 'The server lost its Steam session. Run "npm run login" on the server.',
  },
  {
    key: 'connecting',
    afterMs: 2 * MINUTE,
    when: (s) => s.state === 'connecting',
    text: () => 'The server has been trying to connect to Steam for over 2 minutes.',
  },
  {
    key: 'blocked',
    afterMs: 30 * MINUTE,
    when: (s) => s.state === 'online' && s.blockedBy !== 0 && s.desired.length > 0,
    text: (s) => `Idling has been paused for over 30 minutes: the account is playing elsewhere (app ${s.blockedBy}).`,
  },
];

function createNotifier({ url, getState, send = postNtfy, now = Date.now, log = console.error }) {
  const track = new Map(ALERTS.map((a) => [a.key, { since: null, sent: false, lastAt: -Infinity, busy: false }]));

  async function check() {
    if (!url) return;
    const s = getState();
    const t = now();
    await Promise.all(
      ALERTS.map(async (alert) => {
        const st = track.get(alert.key);
        if (!alert.when(s)) {
          st.since = null;
          st.sent = false;
          return;
        }
        st.since ??= t;
        if (st.sent || st.busy || t - st.since < alert.afterMs || t - st.lastAt < COOLDOWN_MS) return;
        st.busy = true;
        try {
          await send(url, alert.text(s));
          st.sent = true;
          st.lastAt = t;
        } catch (e) {
          // stays unsent and is retried on the next check
          log(`ntfy: could not send the alert (${e.message}).`);
        } finally {
          st.busy = false;
        }
      })
    );
  }

  return { check };
}

async function postNtfy(url, message) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { Title: 'Ferraz Idle' },
    body: message,
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

module.exports = { createNotifier };

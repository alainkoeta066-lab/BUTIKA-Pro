const REMINDER_CACHE_NAME = 'boutika-sub-reminder-v1';
const REMINDER_STATE_URL = '/__boutika_sub_reminder_state__.json';
const FIVE_HOURS_MS = 5 * 60 * 60 * 1000;

async function readReminderState() {
  try {
    const cache = await caches.open(REMINDER_CACHE_NAME);
    const res = await cache.match(REMINDER_STATE_URL);
    if (!res) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function writeReminderState(state) {
  try {
    const cache = await caches.open(REMINDER_CACHE_NAME);
    await cache.put(
      REMINDER_STATE_URL,
      new Response(JSON.stringify(state), {
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  } catch {
    // Ignore storage quota / private mode failures
  }
}

function formatReminderBody(state) {
  const days = typeof state.daysRemaining === 'number' ? Math.max(0, state.daysRemaining) : 0;
  const shop = state.boutiqueName ? `${state.boutiqueName} : ` : '';
  if (days === 0) {
    return `${shop}votre abonnement ${state.planName || ''} expire aujourd'hui. Renouvelez pour cumuler vos jours et éviter toute coupure.`;
  }
  return `${shop}il reste ${days} jour${days > 1 ? 's' : ''} avant la fin de votre abonnement. Renouvelez maintenant : vos jours restants seront ajoutés.`;
}

async function maybeDispatchReminderNotification(forceCheck) {
  const state = await readReminderState();
  if (!state || !state.active || state.optedOut) return false;
  if (typeof Notification !== 'undefined' && Notification.permission !== 'granted') {
    return false;
  }

  const now = Date.now();
  const intervalMs = typeof state.intervalMs === 'number' && state.intervalMs > 0 ? state.intervalMs : FIVE_HOURS_MS;
  const lastSentAt = typeof state.lastSentAt === 'number' ? state.lastSentAt : 0;

  if (!forceCheck && lastSentAt > 0 && now - lastSentAt < intervalMs) {
    return false;
  }
  if (forceCheck && lastSentAt > 0 && now - lastSentAt < intervalMs) {
    return false;
  }

  await self.registration.showNotification('BOUTIKA AI — Renouvellement abonnement', {
    body: formatReminderBody(state),
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: 'boutika-subscription-reminder',
    renotify: true,
    requireInteraction: false,
    data: {
      url: '/?section=subscription',
      expirationDate: state.expirationDate || '',
    },
    actions: [
      { action: 'renew', title: 'Renouveler' },
      { action: 'opt_out', title: 'Refuser les rappels' },
    ],
  });

  await writeReminderState({
    ...state,
    lastSentAt: now,
  });

  const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const client of windowClients) {
    client.postMessage({ type: 'BOUTIKA_REMINDER_SENT', sentAt: now });
  }
  return true;
}

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'BOUTIKA_ENABLE_REMINDERS') {
    event.waitUntil(
      (async () => {
        const current = (await readReminderState()) || {};
        await writeReminderState({
          ...current,
          optedOut: false,
          optedOutAt: undefined,
        });
      })(),
    );
    return;
  }

  if (data.type === 'BOUTIKA_SYNC_REMINDER' && data.payload) {
    event.waitUntil(
      (async () => {
        const current = await readReminderState();
        if (current && current.optedOut && !data.payload.optedOut) {
          if (event.source && 'postMessage' in event.source) {
            event.source.postMessage({ type: 'BOUTIKA_REMINDER_OPTED_OUT' });
          }
          return;
        }
        await writeReminderState(data.payload);
      })(),
    );
    return;
  }

  if (data.type === 'BOUTIKA_TRIGGER_REMINDER_CHECK') {
    event.waitUntil(maybeDispatchReminderNotification(true));
  }
});

self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'boutika-sub-reminder') {
    event.waitUntil(maybeDispatchReminderNotification(false));
  }
});

self.addEventListener('notificationclick', (event) => {
  const action = event.action;
  event.notification.close();

  if (action === 'opt_out') {
    event.waitUntil(
      (async () => {
        const current = (await readReminderState()) || {};
        await writeReminderState({
          ...current,
          optedOut: true,
          optedOutAt: new Date().toISOString(),
        });
        const windowClients = await self.clients.matchAll({
          type: 'window',
          includeUncontrolled: true,
        });
        for (const client of windowClients) {
          client.postMessage({ type: 'BOUTIKA_REMINDER_OPTED_OUT' });
        }
      })(),
    );
    return;
  }

  const targetUrl =
    (event.notification && event.notification.data && event.notification.data.url) ||
    '/?section=subscription';

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      for (const client of windowClients) {
        if ('focus' in client) {
          await client.focus();
          client.postMessage({ type: 'BOUTIKA_OPEN_SUBSCRIPTION' });
          return;
        }
      }
      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })(),
  );
});

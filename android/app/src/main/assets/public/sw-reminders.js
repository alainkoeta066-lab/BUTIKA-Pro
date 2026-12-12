const REMINDER_CACHE_NAME = 'boutika-sub-reminder-v1';
const REMINDER_STATE_URL = '/__boutika_sub_reminder_state__.json';
const DIGEST_STATE_URL = '/__boutika_daily_digest_state__.json';
const FIVE_HOURS_MS = 5 * 60 * 60 * 1000;

async function readCachedJson(url) {
  try {
    const cache = await caches.open(REMINDER_CACHE_NAME);
    const res = await cache.match(url);
    if (!res) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function writeCachedJson(url, state) {
  try {
    const cache = await caches.open(REMINDER_CACHE_NAME);
    await cache.put(
      url,
      new Response(JSON.stringify(state), {
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  } catch {
    // Ignore storage quota / private mode failures
  }
}

function readReminderState() {
  return readCachedJson(REMINDER_STATE_URL);
}

function writeReminderState(state) {
  return writeCachedJson(REMINDER_STATE_URL, state);
}

function readDigestState() {
  return readCachedJson(DIGEST_STATE_URL);
}

function writeDigestState(state) {
  return writeCachedJson(DIGEST_STATE_URL, state);
}

function localTodayKey(now) {
  const y = String(now.getFullYear()).padStart(4, '0');
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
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

  await self.registration.showNotification('BOUTIKA-GESTION — Renouvellement abonnement', {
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

async function maybeDispatchDigestNotification() {
  const state = await readDigestState();
  if (!state || !state.enabled || !state.time) return false;
  if (typeof Notification !== 'undefined' && Notification.permission !== 'granted') {
    return false;
  }

  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(state.time);
  if (!match) return false;

  const now = new Date();
  const today = localTodayKey(now);
  if (state.lastTriggeredDate === today || state.lastNotifiedDate === today) {
    return false;
  }

  const targetMinutes = Number(match[1]) * 60 + Number(match[2]);
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  if (currentMinutes < targetMinutes) {
    return false;
  }

  const shop = state.boutiqueName ? `${state.boutiqueName} : ` : '';
  await self.registration.showNotification(`BOUTIKA-GESTION — Bilan quotidien (${state.time})`, {
    body: `${shop}Votre bilan quotidien est prêt. Touchez pour le partager.`,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: 'boutika-daily-digest',
    renotify: true,
    requireInteraction: false,
    data: {
      url: '/?section=reports',
      dateKey: today,
    },
    actions: [{ action: 'open_reports', title: 'Partager sur WhatsApp' }],
  });

  await writeDigestState({
    ...state,
    lastNotifiedDate: today,
  });

  const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const client of windowClients) {
    client.postMessage({ type: 'BOUTIKA_DIGEST_NOTIFIED', dateKey: today });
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

  if (data.type === 'BOUTIKA_SYNC_DIGEST' && data.payload) {
    event.waitUntil(
      (async () => {
        const current = (await readDigestState()) || {};
        const nextDate = data.payload.lastTriggeredDate || null;
        await writeDigestState({
          ...data.payload,
          lastNotifiedDate:
            nextDate === null ? null : current.lastNotifiedDate || nextDate,
        });
      })(),
    );
    return;
  }

  if (data.type === 'BOUTIKA_TRIGGER_REMINDER_CHECK') {
    event.waitUntil(
      Promise.all([
        maybeDispatchReminderNotification(true),
        maybeDispatchDigestNotification(),
      ]),
    );
  }
});

self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'boutika-sub-reminder') {
    event.waitUntil(
      Promise.all([
        maybeDispatchReminderNotification(false),
        maybeDispatchDigestNotification(),
      ]),
    );
  }
});

self.addEventListener('notificationclick', (event) => {
  const action = event.action;
  const tag = event.notification && event.notification.tag;
  const data = (event.notification && event.notification.data) || {};
  event.notification.close();

  if (tag === 'boutika-daily-digest') {
    event.waitUntil(
      (async () => {
        const windowClients = await self.clients.matchAll({
          type: 'window',
          includeUncontrolled: true,
        });
        for (const client of windowClients) {
          client.postMessage({
            type: 'BOUTIKA_DIGEST_OPENED_FROM_NOTIFICATION',
            dateKey: data.dateKey || '',
          });
        }
        for (const client of windowClients) {
          if ('focus' in client) {
            await client.focus();
            return;
          }
        }
        if (self.clients.openWindow) {
          await self.clients.openWindow(data.url || '/?section=reports');
        }
      })(),
    );
    return;
  }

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

  const targetUrl = data.url || '/?section=subscription';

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

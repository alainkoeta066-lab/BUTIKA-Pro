import type { AccountMode } from '../types/boutika';
import type {
  EncryptedTransferChunk,
  ShopTransferCounts,
  TransferEndpointHint,
} from '../utils/directTransferProtocol';
import {
  getBoutikaDirectTransferPlugin,
  isNativeDirectTransferAvailable,
  type NativeEndpointInfo,
  type NativePeerDiscovered,
  type NativeTransportMode,
} from './boutikaDirectTransferPlugin';

export type DirectTransferWireMessage =
  | {
      type: 'HELLO_RECEIVER';
      sessionId: string;
      receiverDeviceId: string;
      receiverDeviceName: string;
      receiverPubB64: string;
      receiverNonce: string;
      receiverAuthProof: string;
    }
  | {
      type: 'HELLO_ACK_SENDER';
      sessionId: string;
      accepted: boolean;
      reason?: 'wrong_code' | 'session_expired' | 'pairing_locked' | 'unauthorized_device';
      errorMessage?: string;
      senderAuthProof?: string;
      sasCode?: string;
      metadata?: {
        boutiqueId: string;
        boutiqueName: string;
        ownerName: string;
        city: string;
        phone: string;
        appVersion: string;
        formatVersion: number;
        minCompatibleFormatVersion: number;
        originalAccountMode: AccountMode;
        counts: ShopTransferCounts;
        snapshotBytes: number;
      };
    }
  | {
      type: 'RECEIVER_READY_FOR_CHUNKS';
      sessionId: string;
      receiverDeviceId: string;
      missingChunkIndices?: number[];
    }
  | {
      type: 'TRANSFER_REJECTED';
      sessionId: string;
      reason: string;
    }
  | {
      type: 'CHUNK_DATA';
      sessionId: string;
      chunk: EncryptedTransferChunk;
    }
  | {
      type: 'CHUNK_ACK';
      sessionId: string;
      chunkIndex: number;
    }
  | {
      type: 'TRANSFER_COMPLETE_RECEIVER';
      sessionId: string;
      ok: boolean;
      error?: string;
    };

export interface DiscoveredSenderPeer {
  peerId: string;
  deviceName: string;
  transport: 'wifi_p2p' | 'wifi_lan' | 'bluetooth_rfcomm' | 'local_channel';
  host?: string;
  port?: number;
  deviceAddress?: string;
  sessionId?: string;
  boutiquePreviewName?: string;
}

export interface DirectTransferTransportAdapter {
  readonly kind: 'android_native' | 'broadcast_channel' | 'memory_bus';
  startHosting(params: {
    sessionId: string;
    boutiquePreviewName: string;
    preferredTransports?: NativeTransportMode[];
  }): Promise<{
    deviceName: string;
    endpoints: TransferEndpointHint[];
  }>;
  stopHosting(): Promise<void>;
  discoverSenders(timeoutMs?: number): Promise<DiscoveredSenderPeer[]>;
  connectToEndpoint(endpoint: TransferEndpointHint): Promise<void>;
  sendMessage(msg: DirectTransferWireMessage): Promise<void>;
  onMessage(handler: (msg: DirectTransferWireMessage) => void): () => void;
  close(): Promise<void>;
}

export async function getAvailableDeviceStorageBytes(
  customEstimator?: () => Promise<number | null>,
): Promise<number | null> {
  if (customEstimator) {
    try {
      return await customEstimator();
    } catch {
      return null;
    }
  }

  const nativePlugin = getBoutikaDirectTransferPlugin();
  if (nativePlugin) {
    try {
      const est = await nativePlugin.getAvailableStorageBytes();
      if (typeof est.availableBytes === 'number' && Number.isFinite(est.availableBytes)) {
        return est.availableBytes;
      }
    } catch {
      // Fallback StorageManager below
    }
  }

  if (
    typeof navigator !== 'undefined' &&
    navigator.storage &&
    typeof navigator.storage.estimate === 'function'
  ) {
    try {
      const est = await navigator.storage.estimate();
      if (typeof est.quota === 'number' && typeof est.usage === 'number') {
        return Math.max(0, est.quota - est.usage);
      }
    } catch {
      return null;
    }
  }

  return null;
}

export function createNativeAndroidTransportAdapter(): DirectTransferTransportAdapter {
  const plugin = getBoutikaDirectTransferPlugin();
  if (!plugin) {
    throw new Error('Le module natif de transfert Android n’est disponible que dans l’APK Android.');
  }

  const handlers = new Set<(msg: DirectTransferWireMessage) => void>();
  let listenerPromise: Promise<{ remove: () => Promise<void> }> | null = null;

  const ensureListener = () => {
    if (listenerPromise) return;
    listenerPromise = plugin.addListener('messageReceived', (ev) => {
      try {
        const parsed = JSON.parse(ev.payloadJson) as DirectTransferWireMessage;
        for (const h of handlers) h(parsed);
      } catch {
        // Ignorer trame JSON corrompue
      }
    });
  };

  return {
    kind: 'android_native',
    async startHosting(params) {
      ensureListener();
      const transports: NativeTransportMode[] =
        params.preferredTransports && params.preferredTransports.length > 0
          ? params.preferredTransports
          : ['wifi_p2p', 'wifi_lan', 'bluetooth_rfcomm'];
      const perm = await plugin.requestTransferPermissions({ transports });
      if (!perm.granted && perm.missingPermissions.length > 0) {
        throw new Error(
          `Autorisations requises pour le transfert local : ${perm.missingPermissions.join(', ')}.`,
        );
      }
      const res = await plugin.startSenderHost({
        sessionId: params.sessionId,
        boutiquePreviewName: params.boutiquePreviewName,
        preferredTransports: transports,
      });
      return {
        deviceName: res.deviceName || 'Android BOUTIKA',
        endpoints: (res.endpoints || []).map((ep: NativeEndpointInfo) => ({
          transport: ep.transport,
          label: ep.label,
          host: ep.host,
          port: ep.port,
          serviceName: ep.serviceName,
          deviceAddress: ep.deviceAddress,
        })),
      };
    },
    async stopHosting() {
      await plugin.stopSenderHost();
    },
    async discoverSenders(timeoutMs = 5000) {
      await plugin.requestTransferPermissions({
        transports: ['wifi_p2p', 'wifi_lan', 'bluetooth_rfcomm'],
      });
      const res = await plugin.discoverNearbySenders({
        transports: ['wifi_p2p', 'wifi_lan', 'bluetooth_rfcomm'],
        timeoutMs,
      });
      return (res.peers || []).map((p: NativePeerDiscovered) => ({
        peerId: p.peerId,
        deviceName: p.deviceName,
        transport: p.transport,
        host: p.host,
        port: p.port,
        deviceAddress: p.deviceAddress,
        sessionId: p.sessionId,
        boutiquePreviewName: p.boutiquePreviewName,
      }));
    },
    async connectToEndpoint(endpoint) {
      ensureListener();
      if (endpoint.transport === 'local_channel') {
        throw new Error('Point de connexion incompatible avec le transport natif Android.');
      }
      await plugin.connectToSender({
        transport: endpoint.transport,
        host: endpoint.host,
        port: endpoint.port,
        deviceAddress: endpoint.deviceAddress,
      });
    },
    async sendMessage(msg) {
      await plugin.sendFramedMessage({ payloadJson: JSON.stringify(msg) });
    },
    onMessage(handler) {
      ensureListener();
      handlers.add(handler);
      return () => {
        handlers.delete(handler);
      };
    },
    async close() {
      handlers.clear();
      if (listenerPromise) {
        try {
          const handle = await listenerPromise;
          await handle.remove();
        } catch {
          // ignore
        }
        listenerPromise = null;
      }
      await plugin.disconnect().catch(() => {});
    },
  };
}

export interface InMemoryTransferBus {
  createEndpointAdapter(role: 'sender' | 'receiver', deviceName: string): DirectTransferTransportAdapter;
  setDropNextMessagesCount(count: number): void;
  setSimulatedDisconnectAfterMessages(count: number | null): void;
}

export function createInMemoryDirectTransferBus(): InMemoryTransferBus {
  const senderListeners = new Set<(msg: DirectTransferWireMessage) => void>();
  const receiverListeners = new Set<(msg: DirectTransferWireMessage) => void>();
  let activeBeacon: DiscoveredSenderPeer | null = null;
  let dropRemaining = 0;
  let failAfterRemaining: number | null = null;

  const dispatch = (from: 'sender' | 'receiver', msg: DirectTransferWireMessage) => {
    if (dropRemaining > 0) {
      dropRemaining -= 1;
      return;
    }
    if (failAfterRemaining !== null) {
      if (failAfterRemaining <= 0) {
        throw new Error('Connexion locale interrompue.');
      }
      failAfterRemaining -= 1;
    }
    const target = from === 'sender' ? receiverListeners : senderListeners;
    const cloned = JSON.parse(JSON.stringify(msg)) as DirectTransferWireMessage;
    for (const fn of Array.from(target)) {
      fn(cloned);
    }
  };

  return {
    setDropNextMessagesCount(count) {
      dropRemaining = count;
    },
    setSimulatedDisconnectAfterMessages(count) {
      failAfterRemaining = count;
    },
    createEndpointAdapter(role, deviceName) {
      const ownListeners = role === 'sender' ? senderListeners : receiverListeners;
      return {
        kind: 'memory_bus',
        async startHosting(params) {
          activeBeacon = {
            peerId: params.sessionId,
            deviceName,
            transport: 'local_channel',
            sessionId: params.sessionId,
            boutiquePreviewName: params.boutiquePreviewName,
          };
          return {
            deviceName,
            endpoints: [
              {
                transport: 'local_channel',
                label: 'Canal local direct hors ligne',
                serviceName: params.sessionId,
              },
            ],
          };
        },
        async stopHosting() {
          activeBeacon = null;
        },
        async discoverSenders() {
          return activeBeacon ? [activeBeacon] : [];
        },
        async connectToEndpoint() {
          // connexion directe en mémoire établie
        },
        async sendMessage(msg) {
          dispatch(role, msg);
        },
        onMessage(handler) {
          ownListeners.add(handler);
          return () => {
            ownListeners.delete(handler);
          };
        },
        async close() {
          ownListeners.clear();
          if (role === 'sender') {
            activeBeacon = null;
          }
        },
      };
    },
  };
}

export function createBroadcastChannelTransportAdapter(
  channelName: string,
  role: 'sender' | 'receiver',
  deviceName: string,
): DirectTransferTransportAdapter {
  const listeners = new Set<(msg: DirectTransferWireMessage) => void>();
  const bc =
    typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(channelName) : null;
  let currentBeacon: DiscoveredSenderPeer | null = null;
  const discoveredPeers = new Map<string, DiscoveredSenderPeer>();

  if (bc) {
    bc.onmessage = (ev: MessageEvent) => {
      const data = ev.data as
        | { kind: 'BEACON'; peer: DiscoveredSenderPeer }
        | { kind: 'DISCOVER_PING' }
        | { kind: 'WIRE'; from: 'sender' | 'receiver'; msg: DirectTransferWireMessage };
      if (!data || typeof data !== 'object') return;
      if (data.kind === 'DISCOVER_PING' && role === 'sender' && currentBeacon) {
        bc.postMessage({ kind: 'BEACON', peer: currentBeacon });
        return;
      }
      if (data.kind === 'BEACON' && role === 'receiver') {
        discoveredPeers.set(data.peer.peerId, data.peer);
        return;
      }
      if (data.kind === 'WIRE' && data.from !== role) {
        for (const fn of listeners) fn(data.msg);
      }
    };
  }

  return {
    kind: 'broadcast_channel',
    async startHosting(params) {
      currentBeacon = {
        peerId: params.sessionId,
        deviceName,
        transport: 'local_channel',
        sessionId: params.sessionId,
        boutiquePreviewName: params.boutiquePreviewName,
      };
      bc?.postMessage({ kind: 'BEACON', peer: currentBeacon });
      return {
        deviceName,
        endpoints: [
          {
            transport: 'local_channel',
            label: 'Liaison locale directe sur cet appareil',
            serviceName: params.sessionId,
          },
        ],
      };
    },
    async stopHosting() {
      currentBeacon = null;
    },
    async discoverSenders(timeoutMs = 600) {
      discoveredPeers.clear();
      bc?.postMessage({ kind: 'DISCOVER_PING' });
      await new Promise((resolve) => setTimeout(resolve, Math.min(800, timeoutMs)));
      return Array.from(discoveredPeers.values());
    },
    async connectToEndpoint() {
      // Prêt
    },
    async sendMessage(msg) {
      bc?.postMessage({ kind: 'WIRE', from: role, msg });
    },
    onMessage(handler) {
      listeners.add(handler);
      return () => {
        listeners.delete(handler);
      };
    },
    async close() {
      listeners.clear();
      currentBeacon = null;
      bc?.close();
    },
  };
}

export function createDefaultTransferTransport(
  role: 'sender' | 'receiver',
  deviceName: string,
  channelKey: string = 'boutika-direct-xfer-v1',
): DirectTransferTransportAdapter {
  if (isNativeDirectTransferAvailable()) {
    return createNativeAndroidTransportAdapter();
  }
  return createBroadcastChannelTransportAdapter(channelKey, role, deviceName);
}

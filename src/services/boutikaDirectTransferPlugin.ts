import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export type NativeTransportMode = 'wifi_p2p' | 'wifi_lan' | 'bluetooth_rfcomm';

export interface NativeStorageEstimate {
  availableBytes: number;
  totalBytes: number;
  path: string;
}

export interface NativeCapabilitiesResult {
  wifiDirectSupported: boolean;
  wifiLanSupported: boolean;
  bluetoothSupported: boolean;
  bluetoothEnabled: boolean;
  wifiEnabled: boolean;
  sdkInt: number;
  deviceName: string;
}

export interface NativeEndpointInfo {
  transport: NativeTransportMode;
  label: string;
  host?: string;
  port?: number;
  serviceName?: string;
  deviceAddress?: string;
}

export interface NativePeerDiscovered {
  peerId: string;
  deviceName: string;
  transport: NativeTransportMode;
  host?: string;
  port?: number;
  deviceAddress?: string;
  sessionId?: string;
  boutiquePreviewName?: string;
}

export interface BoutikaDirectTransferPlugin {
  getCapabilities(): Promise<NativeCapabilitiesResult>;
  requestTransferPermissions(options?: {
    transports?: NativeTransportMode[];
  }): Promise<{ granted: boolean; missingPermissions: string[] }>;
  requestCameraPermission?(): Promise<{ granted: boolean }>;
  getAvailableStorageBytes(): Promise<NativeStorageEstimate>;
  startSenderHost(options: {
    sessionId: string;
    boutiquePreviewName: string;
    preferredTransports: NativeTransportMode[];
  }): Promise<{
    deviceName: string;
    endpoints: NativeEndpointInfo[];
  }>;
  stopSenderHost(): Promise<void>;
  discoverNearbySenders(options?: {
    transports?: NativeTransportMode[];
    timeoutMs?: number;
  }): Promise<{ peers: NativePeerDiscovered[] }>;
  connectToSender(options: {
    transport: NativeTransportMode;
    host?: string;
    port?: number;
    deviceAddress?: string;
  }): Promise<{ connected: boolean; transport: NativeTransportMode; peerLabel: string }>;
  sendFramedMessage(options: { payloadJson: string }): Promise<{ ok: boolean }>;
  disconnect(): Promise<void>;
  addListener(
    eventName: 'peerDiscovered',
    listenerFunc: (peer: NativePeerDiscovered) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'connectionStateChanged',
    listenerFunc: (state: {
      connected: boolean;
      transport?: NativeTransportMode;
      reason?: string;
    }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'messageReceived',
    listenerFunc: (event: { payloadJson: string }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'transferError',
    listenerFunc: (err: { code: string; message: string }) => void,
  ): Promise<PluginListenerHandle>;
}

let cachedPlugin: BoutikaDirectTransferPlugin | null = null;

export function isNativeDirectTransferAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export function getBoutikaDirectTransferPlugin(): BoutikaDirectTransferPlugin | null {
  if (!isNativeDirectTransferAvailable()) return null;
  if (!cachedPlugin && typeof registerPlugin === 'function') {
    cachedPlugin = registerPlugin<BoutikaDirectTransferPlugin>('BoutikaDirectTransfer');
  }
  return cachedPlugin;
}

import type { AccountMode, LocalMerchantAccount } from '../types/boutika';
import {
  buildQrDiscoveryPayload,
  checkAvailableStorageForTransfer,
  computePeerAuthProof,
  createCoherentShopSnapshot,
  decryptAndAssembleChunks,
  deriveSessionKeysForPairing,
  encryptTransferEnvelopeToChunks,
  envelopeToRestoredShopRecord,
  evaluateTransferCompatibility,
  generateEphemeralDeviceId,
  generateEphemeralKeyMaterial,
  generateTemporaryPairingCode,
  generateTransferSessionId,
  MAX_PAIRING_AUTH_ATTEMPTS,
  PAIRING_SESSION_TTL_MS,
  parseQrDiscoveryPayload,
  ResumableChunkAssembler,
  verifyPeerAuthProof,
  type BoutikaDirectTransferEnvelope,
  type DerivedTransferSessionKeys,
  type EncryptedTransferChunk,
  type EphemeralKeyMaterial,
  type ShopTransferCounts,
  type StorageSpaceCheckResult,
  type TransferEndpointHint,
  type TransferIntegrityReport,
  type TransferQrDiscoveryPayload,
} from '../utils/directTransferProtocol';
import { detectPlatformRuntime, type PlatformRuntimeKind } from '../utils/platformRuntime';
import {
  createDefaultTransferTransport,
  getAvailableDeviceStorageBytes,
  type DirectTransferTransportAdapter,
  type DirectTransferWireMessage,
  type DiscoveredSenderPeer,
} from './directTransferTransport';
import {
  getLocalShopDbDriver,
  listIsolatedShops,
  saveIsolatedShop,
  type LocalShopDbDriver,
  type PersistedIsolatedShop,
} from './localShopDatabase';

export interface TransferableShopSummary {
  boutiqueId: string;
  boutiqueName: string;
  ownerName: string;
  city: string;
  phone: string;
  accountMode: AccountMode;
  productsCount: number;
  salesCount: number;
  clientsCount: number;
  updatedAt: string;
  shop: PersistedIsolatedShop;
  localAccount?: LocalMerchantAccount | null;
}

export async function loadTransferableLocalShops(params?: {
  activeLiveShop?: PersistedIsolatedShop | null;
  activeLocalAccount?: LocalMerchantAccount | null;
  driver?: LocalShopDbDriver;
}): Promise<TransferableShopSummary[]> {
  const driver = params?.driver ?? getLocalShopDbDriver();
  const storedShops = await listIsolatedShops(driver);
  const accounts = await driver.listAccounts();
  const byId = new Map<string, TransferableShopSummary>();

  for (const s of storedShops) {
    if (!s.boutiqueId || s.boutiqueId === 'BTK-VIERGE') continue;
    const acc = accounts.find((a) => a.boutiqueId === s.boutiqueId) ?? null;
    byId.set(s.boutiqueId, {
      boutiqueId: s.boutiqueId,
      boutiqueName: s.boutique.name,
      ownerName: s.boutique.ownerName || s.ownerProfile.fullName,
      city: s.boutique.city,
      phone: s.boutique.phone || acc?.phoneDisplay || '',
      accountMode: s.boutique.accountMode ?? s.accountMode ?? 'local',
      productsCount: s.products.length,
      salesCount: s.sales.length,
      clientsCount: s.clients.length,
      updatedAt: s.updatedAt,
      shop: s,
      localAccount: acc,
    });
  }

  if (
    params?.activeLiveShop &&
    params.activeLiveShop.boutiqueId &&
    params.activeLiveShop.boutiqueId !== 'BTK-VIERGE'
  ) {
    const s = params.activeLiveShop;
    const acc =
      params.activeLocalAccount ??
      accounts.find((a) => a.boutiqueId === s.boutiqueId) ??
      null;
    byId.set(s.boutiqueId, {
      boutiqueId: s.boutiqueId,
      boutiqueName: s.boutique.name,
      ownerName: s.boutique.ownerName || s.ownerProfile.fullName,
      city: s.boutique.city,
      phone: s.boutique.phone || acc?.phoneDisplay || '',
      accountMode: s.boutique.accountMode ?? s.accountMode ?? 'local',
      productsCount: s.products.length,
      salesCount: s.sales.length,
      clientsCount: s.clients.length,
      updatedAt: s.updatedAt,
      shop: s,
      localAccount: acc,
    });
  }

  return Array.from(byId.values());
}

export interface SenderSessionSnapshot {
  sessionId: string;
  pairingCode: string;
  qrString: string;
  qrPayload: TransferQrDiscoveryPayload;
  envelope: BoutikaDirectTransferEnvelope;
  expiresAtMs: number;
  endpoints: TransferEndpointHint[];
}

export interface PendingReceiverRequest {
  receiverDeviceId: string;
  receiverDeviceName: string;
  sasCode: string;
  receiverNonce: string;
  receiverPubB64: string;
  derivedKeys: DerivedTransferSessionKeys;
}

export interface SenderProgressEvent {
  phase:
    | 'hosting'
    | 'pairing_pending_approval'
    | 'rejected_pairing'
    | 'sending'
    | 'completed'
    | 'error';
  sentChunks: number;
  totalChunks: number;
  pendingReceiver?: PendingReceiverRequest;
  message: string;
}

export class DirectTransferSenderController {
  private readonly transport: DirectTransferTransportAdapter;
  private readonly senderDeviceId: string;
  private readonly senderDeviceName: string;
  private readonly nowMs: () => number;
  private readonly onProgress?: (ev: SenderProgressEvent) => void;

  private sessionId = '';
  private pairingCode = '';
  private senderNonce = '';
  private expiresAtMs = 0;
  private senderMaterial: EphemeralKeyMaterial | null = null;
  private envelope: BoutikaDirectTransferEnvelope | null = null;
  private failedAttempts = 0;
  private locked = false;
  private approvedReceiverId: string | null = null;
  private pendingRequest: PendingReceiverRequest | null = null;
  private pendingMissingIndices: number[] | undefined = undefined;
  private encryptedChunks: EncryptedTransferChunk[] = [];
  private activeAesKeyBytes: Uint8Array | null = null;
  private unsubscribeMsg: (() => void) | null = null;
  private ackedCount = 0;

  constructor(params: {
    transport?: DirectTransferTransportAdapter;
    deviceName?: string;
    nowMs?: () => number;
    onProgress?: (ev: SenderProgressEvent) => void;
  }) {
    this.senderDeviceName = params.deviceName || 'Ancien téléphone BOUTIKA';
    this.senderDeviceId = generateEphemeralDeviceId();
    this.transport =
      params.transport ?? createDefaultTransferTransport('sender', this.senderDeviceName);
    this.nowMs = params.nowMs ?? (() => Date.now());
    this.onProgress = params.onProgress;
  }

  async prepareAndHostSession(params: {
    shop: PersistedIsolatedShop;
    localAccount?: LocalMerchantAccount | null;
    sourcePlatform?: PlatformRuntimeKind;
    ttlMs?: number;
    chunkSizeBytes?: number;
  }): Promise<SenderSessionSnapshot> {
    this.failedAttempts = 0;
    this.locked = false;
    this.approvedReceiverId = null;
    this.pendingRequest = null;
    this.pendingMissingIndices = undefined;
    this.encryptedChunks = [];
    this.activeAesKeyBytes = null;
    this.ackedCount = 0;

    this.sessionId = generateTransferSessionId();
    this.pairingCode = generateTemporaryPairingCode();
    this.senderNonce = generateEphemeralDeviceId();
    this.expiresAtMs = this.nowMs() + (params.ttlMs ?? PAIRING_SESSION_TTL_MS);
    this.senderMaterial = await generateEphemeralKeyMaterial();
    this.envelope = createCoherentShopSnapshot({
      shop: params.shop,
      localAccount: params.localAccount,
      sourcePlatform: params.sourcePlatform,
    });

    const hostInfo = await this.transport.startHosting({
      sessionId: this.sessionId,
      boutiquePreviewName: this.envelope.boutiqueName,
    });

    const { payload, qrString } = buildQrDiscoveryPayload({
      sessionId: this.sessionId,
      senderDeviceId: this.senderDeviceId,
      senderDeviceName: hostInfo.deviceName || this.senderDeviceName,
      senderPubB64: this.senderMaterial.publicB64,
      senderNonce: this.senderNonce,
      boutiquePreviewName: this.envelope.boutiqueName,
      snapshotBytes: this.envelope.snapshotBytes,
      expiresAtMs: this.expiresAtMs,
      endpoints: hostInfo.endpoints,
    });

    if (this.unsubscribeMsg) {
      this.unsubscribeMsg();
    }
    this.unsubscribeMsg = this.transport.onMessage((msg) => {
      void this.handleIncomingMessage(msg, params.chunkSizeBytes);
    });

    this.onProgress?.({
      phase: 'hosting',
      sentChunks: 0,
      totalChunks: 0,
      message: 'Session prête. Affichez le QR code ou le code temporaire sur cet écran.',
    });

    return {
      sessionId: this.sessionId,
      pairingCode: this.pairingCode,
      qrString,
      qrPayload: payload,
      envelope: this.envelope,
      expiresAtMs: this.expiresAtMs,
      endpoints: hostInfo.endpoints,
    };
  }

  private async handleIncomingMessage(
    msg: DirectTransferWireMessage,
    chunkSizeBytes?: number,
  ): Promise<void> {
    if (!this.envelope || !this.senderMaterial) return;

    if (msg.type === 'HELLO_RECEIVER') {
      if (msg.sessionId !== this.sessionId) {
        await this.transport.sendMessage({
          type: 'HELLO_ACK_SENDER',
          sessionId: msg.sessionId,
          accepted: false,
          reason: 'unauthorized_device',
          errorMessage: 'Session inconnue ou appareil non autorisé.',
        });
        return;
      }

      if (this.nowMs() > this.expiresAtMs) {
        await this.transport.sendMessage({
          type: 'HELLO_ACK_SENDER',
          sessionId: this.sessionId,
          accepted: false,
          reason: 'session_expired',
          errorMessage: 'Session de transfert expirée. Générez un nouveau code sur l’ancien téléphone.',
        });
        return;
      }

      if (this.locked) {
        await this.transport.sendMessage({
          type: 'HELLO_ACK_SENDER',
          sessionId: this.sessionId,
          accepted: false,
          reason: 'pairing_locked',
          errorMessage:
            'Trop de tentatives avec un mauvais code temporaire. Session verrouillée par sécurité.',
        });
        return;
      }

      if (this.approvedReceiverId !== null && msg.receiverDeviceId !== this.approvedReceiverId) {
        await this.transport.sendMessage({
          type: 'HELLO_ACK_SENDER',
          sessionId: this.sessionId,
          accepted: false,
          reason: 'unauthorized_device',
          errorMessage: 'Un autre appareil a déjà été autorisé pour cette session.',
        });
        return;
      }

      if (
        !msg.receiverDeviceId ||
        !msg.receiverNonce ||
        !msg.receiverPubB64 ||
        !msg.receiverAuthProof
      ) {
        await this.transport.sendMessage({
          type: 'HELLO_ACK_SENDER',
          sessionId: this.sessionId,
          accepted: false,
          reason: 'unauthorized_device',
          errorMessage: 'Requête d’appairage incomplète.',
        });
        return;
      }

      let derived: DerivedTransferSessionKeys;
      try {
        derived = await deriveSessionKeysForPairing({
          sessionId: this.sessionId,
          pairingCode: this.pairingCode,
          senderNonce: this.senderNonce,
          receiverNonce: msg.receiverNonce,
          senderDeviceId: this.senderDeviceId,
          receiverDeviceId: msg.receiverDeviceId,
          myMaterial: this.senderMaterial,
          peerPubB64: msg.receiverPubB64,
          senderPubB64: this.senderMaterial.publicB64,
          receiverPubB64: msg.receiverPubB64,
        });
      } catch {
        await this.transport.sendMessage({
          type: 'HELLO_ACK_SENDER',
          sessionId: this.sessionId,
          accepted: false,
          reason: 'unauthorized_device',
          errorMessage: 'Paramètres cryptographiques d’appairage invalides.',
        });
        return;
      }

      const validProof = verifyPeerAuthProof({
        providedProof: msg.receiverAuthProof,
        expectedRole: 'receiver',
        authKeyHex: derived.authKeyHex,
        sessionId: this.sessionId,
        senderNonce: this.senderNonce,
        receiverNonce: msg.receiverNonce,
        senderDeviceId: this.senderDeviceId,
        receiverDeviceId: msg.receiverDeviceId,
      });

      if (!validProof) {
        this.failedAttempts += 1;
        if (this.failedAttempts >= MAX_PAIRING_AUTH_ATTEMPTS) {
          this.locked = true;
        }
        const remaining = Math.max(0, MAX_PAIRING_AUTH_ATTEMPTS - this.failedAttempts);
        const errorMessage = this.locked
          ? 'Code temporaire incorrect 3 fois. Transfert verrouillé par sécurité.'
          : `Code temporaire incorrect (${remaining} tentative(s) restante(s)).`;
        this.onProgress?.({
          phase: 'rejected_pairing',
          sentChunks: 0,
          totalChunks: 0,
          message: errorMessage,
        });
        await this.transport.sendMessage({
          type: 'HELLO_ACK_SENDER',
          sessionId: this.sessionId,
          accepted: false,
          reason: this.locked ? 'pairing_locked' : 'wrong_code',
          errorMessage,
        });
        return;
      }

      const senderAuthProof = computePeerAuthProof({
        role: 'sender',
        authKeyHex: derived.authKeyHex,
        sessionId: this.sessionId,
        senderNonce: this.senderNonce,
        receiverNonce: msg.receiverNonce,
        senderDeviceId: this.senderDeviceId,
        receiverDeviceId: msg.receiverDeviceId,
      });

      this.pendingRequest = {
        receiverDeviceId: msg.receiverDeviceId,
        receiverDeviceName: msg.receiverDeviceName,
        sasCode: derived.sasCode,
        receiverNonce: msg.receiverNonce,
        receiverPubB64: msg.receiverPubB64,
        derivedKeys: derived,
      };
      this.activeAesKeyBytes = derived.aesKeyBytes;

      this.onProgress?.({
        phase: 'pairing_pending_approval',
        sentChunks: 0,
        totalChunks: 0,
        pendingReceiver: this.pendingRequest,
        message: `Appareil détecté : ${msg.receiverDeviceName} (code de vérification ${derived.sasCode}). Confirmez pour envoyer la boutique.`,
      });

      await this.transport.sendMessage({
        type: 'HELLO_ACK_SENDER',
        sessionId: this.sessionId,
        accepted: true,
        senderAuthProof,
        sasCode: derived.sasCode,
        metadata: {
          boutiqueId: this.envelope.boutiqueId,
          boutiqueName: this.envelope.boutiqueName,
          ownerName: this.envelope.ownerName,
          city: this.envelope.city,
          phone: this.envelope.phone,
          appVersion: this.envelope.appVersion,
          formatVersion: this.envelope.formatVersion,
          minCompatibleFormatVersion: this.envelope.minCompatibleFormatVersion,
          originalAccountMode: this.envelope.originalAccountMode,
          counts: this.envelope.counts,
          snapshotBytes: this.envelope.snapshotBytes,
        },
      });
      return;
    }

    if (msg.type === 'RECEIVER_READY_FOR_CHUNKS') {
      if (msg.sessionId !== this.sessionId) {
        await this.transport.sendMessage({
          type: 'TRANSFER_REJECTED',
          sessionId: msg.sessionId,
          reason: 'Session inconnue ou appareil non autorisé.',
        });
        return;
      }
      if (this.approvedReceiverId && msg.receiverDeviceId === this.approvedReceiverId) {
        await this.streamChunks(msg.missingChunkIndices, chunkSizeBytes);
        return;
      }
      if (
        this.pendingRequest &&
        msg.receiverDeviceId === this.pendingRequest.receiverDeviceId
      ) {
        this.pendingMissingIndices = msg.missingChunkIndices;
        return;
      }
      await this.transport.sendMessage({
        type: 'TRANSFER_REJECTED',
        sessionId: msg.sessionId,
        reason:
          'Appareil non autorisé ou en attente de validation du propriétaire sur l’ancien téléphone.',
      });
      return;
    }

    if (msg.type === 'CHUNK_ACK' && msg.sessionId === this.sessionId) {
      this.ackedCount += 1;
      if (this.encryptedChunks.length > 0 && this.ackedCount >= this.encryptedChunks.length) {
        this.onProgress?.({
          phase: 'sending',
          sentChunks: this.encryptedChunks.length,
          totalChunks: this.encryptedChunks.length,
          message: 'Tous les blocs chiffrés ont été reçus par le nouvel appareil. Vérification finale…',
        });
      }
      return;
    }

    if (msg.type === 'TRANSFER_COMPLETE_RECEIVER' && msg.sessionId === this.sessionId) {
      if (msg.ok) {
        this.onProgress?.({
          phase: 'completed',
          sentChunks: this.encryptedChunks.length,
          totalChunks: this.encryptedChunks.length,
          message:
            'Transfert confirmé et vérifié sur le nouvel appareil. Les données restent intactes sur cet ancien appareil.',
        });
      } else {
        this.onProgress?.({
          phase: 'error',
          sentChunks: this.ackedCount,
          totalChunks: this.encryptedChunks.length,
          message: msg.error || 'Le nouvel appareil a signalé une erreur pendant la vérification.',
        });
      }
    }
  }

  async approveAndSendToReceiver(chunkSizeBytes?: number): Promise<{ ok: boolean; error?: string }> {
    if (!this.pendingRequest || !this.envelope || !this.activeAesKeyBytes) {
      return { ok: false, error: 'Aucun nouvel appareil connecté à approuver.' };
    }
    this.approvedReceiverId = this.pendingRequest.receiverDeviceId;
    const missing = this.pendingMissingIndices;
    this.pendingMissingIndices = undefined;
    await this.streamChunks(missing, chunkSizeBytes);
    return { ok: true };
  }

  async rejectPendingReceiver(): Promise<void> {
    if (!this.sessionId) return;
    this.pendingRequest = null;
    this.approvedReceiverId = null;
    this.activeAesKeyBytes = null;
    await this.transport.sendMessage({
      type: 'TRANSFER_REJECTED',
      sessionId: this.sessionId,
      reason: 'Transfert refusé depuis l’ancien téléphone.',
    });
  }

  private async streamChunks(
    missingIndices?: number[],
    chunkSizeBytes?: number,
  ): Promise<void> {
    if (!this.envelope || !this.activeAesKeyBytes || !this.approvedReceiverId) return;

    if (this.encryptedChunks.length === 0) {
      this.encryptedChunks = await encryptTransferEnvelopeToChunks({
        envelope: this.envelope,
        sessionId: this.sessionId,
        aesKeyBytes: this.activeAesKeyBytes,
        chunkSizeBytes,
      });
    }

    if (Array.isArray(missingIndices) && missingIndices.length === 0) {
      return;
    }

    const toSend =
      Array.isArray(missingIndices) && missingIndices.length > 0
        ? this.encryptedChunks.filter((c) => missingIndices.includes(c.chunkIndex))
        : this.encryptedChunks;

    const total = this.encryptedChunks.length;
    let sent = total - toSend.length;

    try {
      for (const chunk of toSend) {
        await this.transport.sendMessage({
          type: 'CHUNK_DATA',
          sessionId: this.sessionId,
          chunk,
        });
        sent += 1;
        this.onProgress?.({
          phase: 'sending',
          sentChunks: sent,
          totalChunks: total,
          message: `Envoi chiffré en cours (${sent}/${total})…`,
        });
      }
    } catch (err) {
      this.onProgress?.({
        phase: 'error',
        sentChunks: sent,
        totalChunks: total,
        message:
          err instanceof Error
            ? err.message
            : 'Liaison interrompue pendant l’envoi des données.',
      });
    }
  }

  async dispose(): Promise<void> {
    if (this.unsubscribeMsg) {
      this.unsubscribeMsg();
      this.unsubscribeMsg = null;
    }
    await this.transport.stopHosting().catch(() => {});
    await this.transport.close().catch(() => {});
  }
}

export interface DetectedShopHandshakeInfo {
  sessionId: string;
  boutiqueId: string;
  boutiqueName: string;
  ownerName: string;
  city: string;
  phone: string;
  appVersion: string;
  formatVersion: number;
  originalAccountMode: 'local' | 'google';
  counts: ShopTransferCounts;
  snapshotBytes: number;
  sasCode: string;
  compatibilityWarning: string | null;
  storageCheck: StorageSpaceCheckResult;
}

export interface ReceiverProgressEvent {
  phase:
    | 'connecting'
    | 'preview_ready'
    | 'receiving'
    | 'interrupted'
    | 'verifying'
    | 'completed'
    | 'error';
  receivedChunks: number;
  totalChunks: number;
  message: string;
}

export class DirectTransferReceiverController {
  private readonly transport: DirectTransferTransportAdapter;
  private readonly receiverDeviceId: string;
  private readonly receiverDeviceName: string;
  private readonly storageEstimator?: () => Promise<number | null>;
  private readonly onProgress?: (ev: ReceiverProgressEvent) => void;

  private currentQr: TransferQrDiscoveryPayload | null = null;
  private assembler: ResumableChunkAssembler | null = null;
  private derivedKeys: DerivedTransferSessionKeys | null = null;
  private detectedShop: DetectedShopHandshakeInfo | null = null;
  private unsubscribeMsg: (() => void) | null = null;

  constructor(params?: {
    transport?: DirectTransferTransportAdapter;
    deviceName?: string;
    storageEstimator?: () => Promise<number | null>;
    onProgress?: (ev: ReceiverProgressEvent) => void;
  }) {
    this.receiverDeviceName = params?.deviceName || 'Nouveau téléphone BOUTIKA';
    this.receiverDeviceId = generateEphemeralDeviceId();
    this.transport =
      params?.transport ?? createDefaultTransferTransport('receiver', this.receiverDeviceName);
    this.storageEstimator = params?.storageEstimator;
    this.onProgress = params?.onProgress;
  }

  async discoverNearbySenders(timeoutMs?: number): Promise<DiscoveredSenderPeer[]> {
    return this.transport.discoverSenders(timeoutMs);
  }

  async pairWithQrAndCode(params: {
    qrRawOrPayload: string | TransferQrDiscoveryPayload;
    pairingCode: string;
    endpointOverride?: TransferEndpointHint;
    timeoutMs?: number;
  }): Promise<
    { ok: true; detected: DetectedShopHandshakeInfo } | { ok: false; error: string }
  > {
    let qrPayload: TransferQrDiscoveryPayload;
    if (typeof params.qrRawOrPayload === 'string') {
      const parsed = parseQrDiscoveryPayload(params.qrRawOrPayload);
      if (parsed.ok === false) return { ok: false, error: parsed.error };
      qrPayload = parsed.payload;
    } else {
      qrPayload = params.qrRawOrPayload;
    }

    if (Date.now() > qrPayload.expiresAtMs) {
      return {
        ok: false,
        error: 'Ce QR code a expiré. Générez un nouveau code sur l’ancien téléphone.',
      };
    }

    const cleanCode = params.pairingCode.replace(/\s+/g, '').trim();
    if (!cleanCode) {
      return { ok: false, error: 'Veuillez saisir le code temporaire affiché sur l’ancien téléphone.' };
    }

    this.currentQr = qrPayload;
    this.onProgress?.({
      phase: 'connecting',
      receivedChunks: 0,
      totalChunks: 0,
      message: `Connexion locale sécurisée vers ${qrPayload.senderDeviceName}…`,
    });

    const candidateEndpoints: TransferEndpointHint[] = params.endpointOverride
      ? [params.endpointOverride]
      : qrPayload.endpoints.length > 0
        ? qrPayload.endpoints
        : [
            {
              transport: 'local_channel' as const,
              label: 'Liaison locale directe',
              serviceName: qrPayload.sessionId,
            },
          ];

    let connected = false;
    let lastConnectError = '';
    for (const endpoint of candidateEndpoints) {
      try {
        await this.transport.connectToEndpoint(endpoint);
        connected = true;
        break;
      } catch (err) {
        lastConnectError =
          err instanceof Error ? err.message : 'Connexion au canal local impossible.';
      }
    }

    if (!connected) {
      return {
        ok: false,
        error:
          lastConnectError ||
          'Impossible de joindre l’ancien téléphone sur les canaux locaux disponibles (Wi-Fi Direct, Wi-Fi local ou Bluetooth).',
      };
    }

    const receiverMaterial = await generateEphemeralKeyMaterial();
    const receiverNonce = generateEphemeralDeviceId();

    const derived = await deriveSessionKeysForPairing({
      sessionId: qrPayload.sessionId,
      pairingCode: cleanCode,
      senderNonce: qrPayload.senderNonce,
      receiverNonce,
      senderDeviceId: qrPayload.senderDeviceId,
      receiverDeviceId: this.receiverDeviceId,
      myMaterial: receiverMaterial,
      peerPubB64: qrPayload.senderPubB64,
      senderPubB64: qrPayload.senderPubB64,
      receiverPubB64: receiverMaterial.publicB64,
    });
    this.derivedKeys = derived;

    const receiverAuthProof = computePeerAuthProof({
      role: 'receiver',
      authKeyHex: derived.authKeyHex,
      sessionId: qrPayload.sessionId,
      senderNonce: qrPayload.senderNonce,
      receiverNonce,
      senderDeviceId: qrPayload.senderDeviceId,
      receiverDeviceId: this.receiverDeviceId,
    });

    let cancelAckWait: () => void = () => {};
    const ackPromise = new Promise<Extract<DirectTransferWireMessage, { type: 'HELLO_ACK_SENDER' }>>(
      (resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          off();
          reject(new Error('Délai dépassé : l’ancien téléphone n’a pas répondu.'));
        }, params.timeoutMs ?? 8000);

        const off = this.transport.onMessage((msg) => {
          if (msg.type === 'HELLO_ACK_SENDER' && msg.sessionId === qrPayload.sessionId) {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            off();
            resolve(msg);
          }
        });

        cancelAckWait = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          off();
        };
      },
    );

    try {
      await this.transport.sendMessage({
        type: 'HELLO_RECEIVER',
        sessionId: qrPayload.sessionId,
        receiverDeviceId: this.receiverDeviceId,
        receiverDeviceName: this.receiverDeviceName,
        receiverPubB64: receiverMaterial.publicB64,
        receiverNonce,
        receiverAuthProof,
      });
    } catch (err) {
      cancelAckWait();
      return {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Impossible d’envoyer la demande d’appairage à l’ancien téléphone.',
      };
    }

    let ack: Extract<DirectTransferWireMessage, { type: 'HELLO_ACK_SENDER' }>;
    try {
      ack = await ackPromise;
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Échec de connexion locale.',
      };
    }

    if (!ack.accepted || !ack.metadata || !ack.senderAuthProof) {
      return {
        ok: false,
        error: ack.errorMessage || 'Code temporaire incorrect ou appareil refusé.',
      };
    }

    const senderAuthentic = verifyPeerAuthProof({
      providedProof: ack.senderAuthProof,
      expectedRole: 'sender',
      authKeyHex: derived.authKeyHex,
      sessionId: qrPayload.sessionId,
      senderNonce: qrPayload.senderNonce,
      receiverNonce,
      senderDeviceId: qrPayload.senderDeviceId,
      receiverDeviceId: this.receiverDeviceId,
    });

    if (!senderAuthentic) {
      return {
        ok: false,
        error:
          'Authentification mutuelle échouée : l’appareil distant n’est pas reconnu comme l’émetteur autorisé.',
      };
    }

    const compat = evaluateTransferCompatibility({
      format: 'boutika-direct-transfer',
      protocol: 'boutika-direct-v1',
      formatVersion: ack.metadata.formatVersion,
      minCompatibleFormatVersion: ack.metadata.minCompatibleFormatVersion,
      appVersion: ack.metadata.appVersion,
    });

    if (!compat.compatible) {
      return { ok: false, error: compat.error || 'Version incompatible.' };
    }

    const availableBytes = await getAvailableDeviceStorageBytes(this.storageEstimator);
    const storageCheck = checkAvailableStorageForTransfer({
      snapshotBytes: ack.metadata.snapshotBytes,
      availableBytes,
    });

    if (!storageCheck.ok) {
      return { ok: false, error: storageCheck.message };
    }

    const detected: DetectedShopHandshakeInfo = {
      sessionId: qrPayload.sessionId,
      boutiqueId: ack.metadata.boutiqueId,
      boutiqueName: ack.metadata.boutiqueName,
      ownerName: ack.metadata.ownerName,
      city: ack.metadata.city,
      phone: ack.metadata.phone,
      appVersion: ack.metadata.appVersion,
      formatVersion: ack.metadata.formatVersion,
      originalAccountMode: ack.metadata.originalAccountMode,
      counts: ack.metadata.counts,
      snapshotBytes: ack.metadata.snapshotBytes,
      sasCode: derived.sasCode,
      compatibilityWarning: compat.warning,
      storageCheck,
    };

    this.detectedShop = detected;
    this.assembler = new ResumableChunkAssembler(qrPayload.sessionId);

    this.onProgress?.({
      phase: 'preview_ready',
      receivedChunks: 0,
      totalChunks: 0,
      message: `Boutique détectée : ${detected.boutiqueName}. Vérifiez les informations puis confirmez la réception.`,
    });

    return { ok: true, detected };
  }

  getDetectedShop(): DetectedShopHandshakeInfo | null {
    return this.detectedShop;
  }

  getPartialProgress(): { received: number; total: number; missingIndices: number[] } {
    if (!this.assembler) return { received: 0, total: 0, missingIndices: [] };
    return {
      received: this.assembler.getReceivedCount(),
      total: this.assembler.getTotalChunks(),
      missingIndices: this.assembler.getMissingChunkIndices(),
    };
  }

  injectCorruptedChunkForTest(chunk: EncryptedTransferChunk): void {
    this.assembler?.acceptChunk(chunk);
  }

  async receiveAndVerify(params?: {
    resumeOnlyMissing?: boolean;
    timeoutMs?: number;
  }): Promise<
    | {
        ok: true;
        envelope: BoutikaDirectTransferEnvelope;
        integrity: TransferIntegrityReport;
      }
    | { ok: false; interrupted: boolean; error: string }
  > {
    if (!this.currentQr || !this.assembler || !this.derivedKeys || !this.detectedShop) {
      return {
        ok: false,
        interrupted: false,
        error: 'Aucun appareil appairé pour la réception.',
      };
    }

    const sessionId = this.currentQr.sessionId;
    const assembler = this.assembler;
    const alreadyCompleteOnResume = Boolean(params?.resumeOnlyMissing && assembler.isComplete());
    const missing = params?.resumeOnlyMissing ? assembler.getMissingChunkIndices() : undefined;

    if (!params?.resumeOnlyMissing) {
      assembler.reset();
    }

    if (!alreadyCompleteOnResume) {
      let cleanupChunksWait: () => void = () => {};
      const chunksPromise = new Promise<void>((resolve, reject) => {
        const timeoutMs = params?.timeoutMs ?? 15_000;
        let settled = false;
        let idleTimer = setTimeout(() => {
          if (settled) return;
          settled = true;
          off();
          reject(new Error('INTERRUPTED:Délai d’attente dépassé pendant la réception des blocs.'));
        }, timeoutMs);

        const refreshIdle = () => {
          clearTimeout(idleTimer);
          idleTimer = setTimeout(() => {
            if (settled) return;
            settled = true;
            off();
            reject(new Error('INTERRUPTED:Réception interrompue avant la fin du transfert.'));
          }, timeoutMs);
        };

        const off = this.transport.onMessage((msg) => {
          if (msg.sessionId !== sessionId || settled) return;
          if (msg.type === 'TRANSFER_REJECTED') {
            settled = true;
            clearTimeout(idleTimer);
            off();
            reject(new Error(msg.reason || 'Transfert annulé ou refusé par l’ancien téléphone.'));
            return;
          }
          if (msg.type === 'CHUNK_DATA') {
            refreshIdle();
            const accepted = assembler.acceptChunk(msg.chunk);
            if (!accepted.accepted) {
              settled = true;
              clearTimeout(idleTimer);
              off();
              reject(new Error(accepted.reason || 'Bloc de transfert invalide.'));
              return;
            }
            void this.transport
              .sendMessage({
                type: 'CHUNK_ACK',
                sessionId,
                chunkIndex: msg.chunk.chunkIndex,
              })
              .catch(() => {});
            this.onProgress?.({
              phase: 'receiving',
              receivedChunks: assembler.getReceivedCount(),
              totalChunks: assembler.getTotalChunks(),
              message: `Réception chiffrée (${assembler.getReceivedCount()}/${assembler.getTotalChunks()})…`,
            });
            if (assembler.isComplete()) {
              settled = true;
              clearTimeout(idleTimer);
              off();
              resolve();
            }
          }
        });
        this.unsubscribeMsg = off;
        cleanupChunksWait = () => {
          settled = true;
          clearTimeout(idleTimer);
          off();
        };
      });

      try {
        await this.transport.sendMessage({
          type: 'RECEIVER_READY_FOR_CHUNKS',
          sessionId,
          receiverDeviceId: this.receiverDeviceId,
          missingChunkIndices: missing,
        });
      } catch (err) {
        cleanupChunksWait();
        return {
          ok: false,
          interrupted: true,
          error:
            err instanceof Error
              ? err.message
              : 'Connexion interrompue pendant la demande des données.',
        };
      }

      try {
        await chunksPromise;
      } catch (err) {
        const text = err instanceof Error ? err.message : 'Transfert interrompu.';
        const interrupted = text.startsWith('INTERRUPTED:');
        const cleanMsg = text.replace(/^INTERRUPTED:/, '');
        this.onProgress?.({
          phase: interrupted ? 'interrupted' : 'error',
          receivedChunks: assembler.getReceivedCount(),
          totalChunks: assembler.getTotalChunks(),
          message: cleanMsg,
        });
        return { ok: false, interrupted, error: cleanMsg };
      }
    }

    this.onProgress?.({
      phase: 'verifying',
      receivedChunks: assembler.getReceivedCount(),
      totalChunks: assembler.getTotalChunks(),
      message: 'Déchiffrement AES-256-GCM et vérification d’intégrité complète…',
    });

    const assembled = await decryptAndAssembleChunks({
      chunks: assembler.getOrderedChunks(),
      sessionId,
      aesKeyBytes: this.derivedKeys.aesKeyBytes,
    });

    if (assembled.ok === false) {
      await this.transport
        .sendMessage({
          type: 'TRANSFER_COMPLETE_RECEIVER',
          sessionId,
          ok: false,
          error: assembled.error,
        })
        .catch(() => {});
      this.onProgress?.({
        phase: 'error',
        receivedChunks: assembler.getReceivedCount(),
        totalChunks: assembler.getTotalChunks(),
        message: assembled.error,
      });
      return { ok: false, interrupted: false, error: assembled.error };
    }

    await this.transport
      .sendMessage({
        type: 'TRANSFER_COMPLETE_RECEIVER',
        sessionId,
        ok: true,
      })
      .catch(() => {});

    this.onProgress?.({
      phase: 'completed',
      receivedChunks: assembler.getReceivedCount(),
      totalChunks: assembler.getTotalChunks(),
      message: 'Boutique reçue et intégrité vérifiée à 100 %.',
    });

    return {
      ok: true,
      envelope: assembled.envelope,
      integrity: assembled.integrity,
    };
  }

  async persistRestoredShop(params: {
    envelope: BoutikaDirectTransferEnvelope;
    driver?: LocalShopDbDriver;
    targetAccountId?: string | null;
  }): Promise<{
    shop: PersistedIsolatedShop;
    requiresGoogleReconnectOption: boolean;
  }> {
    const driver = params.driver ?? getLocalShopDbDriver();
    const restored = envelopeToRestoredShopRecord({
      envelope: params.envelope,
      keepOriginalBoutiqueId: true,
      targetAccountId: params.targetAccountId,
    });
    await saveIsolatedShop(restored.shop, driver);
    return restored;
  }

  async dispose(): Promise<void> {
    if (this.unsubscribeMsg) {
      this.unsubscribeMsg();
      this.unsubscribeMsg = null;
    }
    await this.transport.close().catch(() => {});
  }
}

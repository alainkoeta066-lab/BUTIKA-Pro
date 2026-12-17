import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowLeftRight,
  Bluetooth,
  Camera,
  CheckCircle2,
  Cloud,
  Copy,
  HardDrive,
  Lock,
  Phone,
  QrCode,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  Wifi,
} from 'lucide-react';
import {
  DirectTransferReceiverController,
  DirectTransferSenderController,
  loadTransferableLocalShops,
  type DetectedShopHandshakeInfo,
  type ReceiverProgressEvent,
  type SenderProgressEvent,
  type SenderSessionSnapshot,
  type TransferableShopSummary,
} from '../../services/directShopTransferService';
import {
  getBoutikaDirectTransferPlugin,
} from '../../services/boutikaDirectTransferPlugin';
import type { DiscoveredSenderPeer } from '../../services/directTransferTransport';
import { verifyActiveLocalAccountPin } from '../../services/localMerchantAuth';
import type { PersistedIsolatedShop } from '../../services/localShopDatabase';
import type { LocalMerchantAccount } from '../../types/boutika';
import {
  formatBytesCompactFr,
  formatPairingCodeDisplay,
  type BoutikaDirectTransferEnvelope,
  type TransferEndpointHint,
  type TransferIntegrityReport,
} from '../../utils/directTransferProtocol';
import { PHONE_COUNTRY_OPTIONS } from '../../utils/phoneCountry';
import { verifyClosingPin, type ShopLockConfig } from '../../utils/shopLock';
import { ValidationSpinner } from './ValidationSpinner';
import { StatusBadge, TrustCallout } from './ui/TrustPrimitives';

export interface DirectTransferPanelProps {
  context?: 'settings' | 'onboarding_receive';
  activeShop?: PersistedIsolatedShop | null;
  localAccount?: LocalMerchantAccount | null;
  shopLockConfig?: ShopLockConfig;
  isCloudMode?: boolean;
  isOnline?: boolean;
  onDirectShopReceived: (params: {
    shop: PersistedIsolatedShop;
    envelope: BoutikaDirectTransferEnvelope;
    integrity: TransferIntegrityReport;
    requiresGoogleReconnectOption: boolean;
    localAccessCredentials?: {
      phoneRaw: string;
      countryDialCode: string;
      pin: string;
      pinConfirm: string;
    };
  }) => Promise<{ ok: true } | { ok: false; error: string }>;
  onRequestGoogleReconnect?: () => void;
  onCancel?: () => void;
}

type TransferRole = 'choose' | 'send' | 'receive';

type BarcodeDetectorLike = {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
};

export const DirectShopTransferPanel: React.FC<DirectTransferPanelProps> = ({
  context = 'settings',
  activeShop = null,
  localAccount = null,
  shopLockConfig,
  isCloudMode = false,
  isOnline = false,
  onDirectShopReceived,
  onRequestGoogleReconnect,
  onCancel,
}) => {
  const [role, setRole] = useState<TransferRole>(
    context === 'onboarding_receive' ? 'receive' : 'choose',
  );

  // ── État Émetteur (ancien téléphone) ──
  const [senderStep, setSenderStep] = useState<
    'verify_identity' | 'select_shop' | 'hosting' | 'completed'
  >('verify_identity');
  const [identityPin, setIdentityPin] = useState('');
  const [identityConfirmedCheck, setIdentityConfirmedCheck] = useState(false);
  const [identityError, setIdentityError] = useState<string | null>(null);
  const [identityBusy, setIdentityBusy] = useState(false);

  const [availableShops, setAvailableShops] = useState<TransferableShopSummary[]>([]);
  const [selectedBoutiqueId, setSelectedBoutiqueId] = useState<string>('');
  const [senderSession, setSenderSession] = useState<SenderSessionSnapshot | null>(null);
  const [senderQrDataUrl, setSenderQrDataUrl] = useState<string>('');
  const [senderProgress, setSenderProgress] = useState<SenderProgressEvent | null>(null);
  const [senderError, setSenderError] = useState<string | null>(null);
  const [senderBusy, setSenderBusy] = useState(false);
  const [copiedQrText, setCopiedQrText] = useState(false);
  const [clipboardFallbackNotice, setClipboardFallbackNotice] = useState<string | null>(null);
  const [remainingSec, setRemainingSec] = useState<number>(0);

  const senderCtrlRef = useRef<DirectTransferSenderController | null>(null);

  // ── État Récepteur (nouveau téléphone) ──
  const [receiverStep, setReceiverStep] = useState<
    'connect' | 'preview' | 'transferring' | 'verified_done'
  >('connect');
  const [qrInputText, setQrInputText] = useState('');
  const [pairingCodeInput, setPairingCodeInput] = useState('');
  const [discoveredPeers, setDiscoveredPeers] = useState<DiscoveredSenderPeer[]>([]);
  const [selectedPeerEndpoint, setSelectedPeerEndpoint] = useState<TransferEndpointHint | null>(null);
  const [discovering, setDiscovering] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [detectedShop, setDetectedShop] = useState<DetectedShopHandshakeInfo | null>(null);
  const [receiverProgress, setReceiverProgress] = useState<ReceiverProgressEvent | null>(null);
  const [receiverError, setReceiverError] = useState<string | null>(null);
  const [receiverBusy, setReceiverBusy] = useState(false);
  const [interruptedProgress, setInterruptedProgress] = useState<{
    received: number;
    total: number;
  } | null>(null);
  const [completedTransfer, setCompletedTransfer] = useState<{
    shop: PersistedIsolatedShop;
    envelope: BoutikaDirectTransferEnvelope;
    integrity: TransferIntegrityReport;
    requiresGoogleReconnectOption: boolean;
  } | null>(null);

  // Configuration facultative d'un accès téléphone+PIN local sur le nouveau téléphone
  const [attachPinPhone, setAttachPinPhone] = useState('');
  const [attachDialCode, setAttachDialCode] = useState('+226');
  const [attachPin, setAttachPin] = useState('');
  const [attachPinConfirm, setAttachPinConfirm] = useState('');
  const [attachError, setAttachError] = useState<string | null>(null);
  const [finalOpening, setFinalOpening] = useState(false);

  const receiverCtrlRef = useRef<DirectTransferReceiverController | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanRafRef = useRef<number | null>(null);

  const stopCameraScanner = () => {
    if (scanRafRef.current !== null) {
      cancelAnimationFrame(scanRafRef.current);
      scanRafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => {
      stopCameraScanner();
      void senderCtrlRef.current?.dispose();
      void receiverCtrlRef.current?.dispose();
    };
  }, []);

  useEffect(() => {
    if (!senderSession) {
      setSenderQrDataUrl('');
      setRemainingSec(0);
      return;
    }

    let cancelled = false;
    void QRCode.toDataURL(senderSession.qrString, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 220,
      color: { dark: '#17324D', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setSenderQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setSenderQrDataUrl('');
      });

    const tick = () => {
      const diff = Math.max(0, Math.ceil((senderSession.expiresAtMs - Date.now()) / 1000));
      setRemainingSec(diff);
    };
    tick();
    const timer = window.setInterval(tick, 1000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [senderSession]);

  const barcodeSupported = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return 'BarcodeDetector' in window;
  }, []);

  const startCameraScanner = async () => {
    setCameraError(null);
    const nativePlugin = getBoutikaDirectTransferPlugin();
    if (nativePlugin?.requestCameraPermission) {
      try {
        const camPerm = await nativePlugin.requestCameraPermission();
        if (!camPerm.granted) {
          setCameraError(
            'Permission caméra refusée dans Android. Autorisez la caméra ou collez le texte QR ci-dessous.',
          );
          return;
        }
      } catch {
        // Poursuivre vers getUserMedia qui vérifiera le flux
      }
    }
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setCameraError(
        'La caméra n’est pas accessible dans ce navigateur. Utilisez « Coller les données QR » ci-dessous.',
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      }, 60);

      if (barcodeSupported) {
        const DetectorCtor = (
          window as unknown as {
            BarcodeDetector: new (opts: { formats: string[] }) => BarcodeDetectorLike;
          }
        ).BarcodeDetector;
        const detector = new DetectorCtor({ formats: ['qr_code'] });

        const scanFrame = async () => {
          if (!streamRef.current) return;
          const video = videoRef.current;
          if (video && video.readyState >= 2) {
            try {
              const found = await detector.detect(video);
              const hit = found.find((f) => typeof f.rawValue === 'string' && f.rawValue.trim());
              if (hit?.rawValue) {
                setQrInputText(hit.rawValue.trim());
                stopCameraScanner();
                return;
              }
            } catch {
              // continuer scan
            }
          }
          scanRafRef.current = requestAnimationFrame(() => {
            void scanFrame();
          });
        };
        scanRafRef.current = requestAnimationFrame(() => {
          void scanFrame();
        });
      }
    } catch {
      stopCameraScanner();
      setCameraError(
        'Autorisation caméra refusée ou indisponible. Copiez ou collez le texte QR depuis l’ancien téléphone.',
      );
    }
  };

  // ── Logique Émetteur ──
  const needsPinVerification = Boolean(localAccount || (shopLockConfig?.enabled && shopLockConfig.pinHash));

  const handleVerifySenderIdentity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (identityBusy) return;
    setIdentityError(null);
    setIdentityBusy(true);

    try {
      if (localAccount) {
        if (!identityPin.trim()) {
          setIdentityError('Saisissez votre code PIN personnel pour confirmer votre identité.');
          return;
        }
        const check = await verifyActiveLocalAccountPin(localAccount.accountId, identityPin);
        if (check.ok === false) {
          setIdentityError(check.error);
          return;
        }
      } else if (shopLockConfig?.enabled && shopLockConfig.pinHash) {
        if (!identityPin.trim()) {
          setIdentityError('Saisissez votre code de fermeture pour autoriser le transfert.');
          return;
        }
        const ok = await verifyClosingPin(identityPin, shopLockConfig);
        if (!ok) {
          setIdentityError('Code de fermeture incorrect.');
          return;
        }
      } else if (!identityConfirmedCheck) {
        setIdentityError(
          'Cochez la confirmation propriétaire pour autoriser la préparation de la boutique.',
        );
        return;
      }

      const shops = await loadTransferableLocalShops({
        activeLiveShop: activeShop,
        activeLocalAccount: localAccount,
      });
      if (shops.length === 0) {
        setIdentityError('Aucune boutique prête à être transférée sur cet appareil.');
        return;
      }
      setAvailableShops(shops);
      setSelectedBoutiqueId(activeShop?.boutiqueId || shops[0].boutiqueId);
      setIdentityPin('');
      setSenderStep('select_shop');
    } finally {
      setIdentityBusy(false);
    }
  };

  const handleStartSenderHosting = async () => {
    const chosen = availableShops.find((s) => s.boutiqueId === selectedBoutiqueId) ?? availableShops[0];
    if (!chosen || senderBusy) return;
    setSenderError(null);
    setSenderBusy(true);

    try {
      await senderCtrlRef.current?.dispose();
      const ctrl = new DirectTransferSenderController({
        deviceName: `BOUTIKA · ${chosen.boutiqueName}`,
        onProgress: (ev) => {
          setSenderProgress(ev);
          if (ev.phase === 'completed') {
            setSenderStep('completed');
          }
        },
      });
      senderCtrlRef.current = ctrl;

      const session = await ctrl.prepareAndHostSession({
        shop: chosen.shop,
        localAccount: chosen.localAccount,
      });
      setSenderSession(session);
      setSenderStep('hosting');
    } catch (err) {
      setSenderError(
        err instanceof Error
          ? err.message
          : 'Impossible de préparer la session locale de transfert.',
      );
    } finally {
      setSenderBusy(false);
    }
  };

  const handleApproveReceiver = async () => {
    if (!senderCtrlRef.current || senderBusy) return;
    setSenderError(null);
    setSenderBusy(true);
    try {
      const res = await senderCtrlRef.current.approveAndSendToReceiver();
      if (!res.ok) {
        setSenderError(res.error || 'Impossible de lancer l’envoi.');
      }
    } finally {
      setSenderBusy(false);
    }
  };

  const handleRejectReceiver = async () => {
    await senderCtrlRef.current?.rejectPendingReceiver();
    setSenderProgress({
      phase: 'hosting',
      sentChunks: 0,
      totalChunks: 0,
      message: 'Appareil refusé. En attente du bon téléphone.',
    });
  };

  // ── Logique Récepteur ──
  const getOrCreateReceiverCtrl = () => {
    if (receiverCtrlRef.current) return receiverCtrlRef.current;
    const ctrl = new DirectTransferReceiverController({
      deviceName: 'Nouveau téléphone BOUTIKA',
      onProgress: (ev) => {
        setReceiverProgress(ev);
      },
    });
    receiverCtrlRef.current = ctrl;
    return ctrl;
  };

  const handleDiscoverSenders = async () => {
    if (discovering) return;
    setReceiverError(null);
    setDiscovering(true);
    try {
      const ctrl = getOrCreateReceiverCtrl();
      const peers = await ctrl.discoverNearbySenders(3500);
      setDiscoveredPeers(peers);
      if (peers.length === 0) {
        setReceiverError(
          'Aucun ancien téléphone détecté automatiquement à proximité. Scannez ou collez le code QR affiché sur l’ancien téléphone.',
        );
      }
    } catch (err) {
      setReceiverError(
        err instanceof Error ? err.message : 'Recherche d’appareils à proximité impossible.',
      );
    } finally {
      setDiscovering(false);
    }
  };

  const handlePairWithSender = async (e: React.FormEvent) => {
    e.preventDefault();
    if (receiverBusy) return;
    setReceiverError(null);
    setReceiverBusy(true);

    try {
      const ctrl = getOrCreateReceiverCtrl();
      const res = await ctrl.pairWithQrAndCode({
        qrRawOrPayload: qrInputText,
        pairingCode: pairingCodeInput,
        endpointOverride: selectedPeerEndpoint ?? undefined,
      });
      if (res.ok === false) {
        setReceiverError(res.error);
        return;
      }
      setDetectedShop(res.detected);
      setAttachPinPhone(res.detected.phone || '');
      setReceiverStep('preview');
    } catch (err) {
      setReceiverError(
        err instanceof Error ? err.message : 'Erreur inattendue lors de la connexion locale.',
      );
    } finally {
      setReceiverBusy(false);
    }
  };

  const handleStartReceiveData = async (resumeOnlyMissing: boolean = false) => {
    const ctrl = receiverCtrlRef.current;
    if (!ctrl || receiverBusy) return;
    setReceiverError(null);
    setInterruptedProgress(null);
    setReceiverBusy(true);
    setReceiverStep('transferring');

    try {
      const res = await ctrl.receiveAndVerify({ resumeOnlyMissing });
      if (res.ok === false) {
        if (res.interrupted) {
          const partial = ctrl.getPartialProgress();
          setInterruptedProgress({ received: partial.received, total: partial.total });
        }
        setReceiverError(res.error);
        return;
      }

      const matchingAccountId =
        localAccount && localAccount.boutiqueId === res.envelope.boutiqueId
          ? localAccount.accountId
          : null;
      const persisted = await ctrl.persistRestoredShop({
        envelope: res.envelope,
        targetAccountId: matchingAccountId,
      });

      setCompletedTransfer({
        shop: persisted.shop,
        envelope: res.envelope,
        integrity: res.integrity,
        requiresGoogleReconnectOption: persisted.requiresGoogleReconnectOption,
      });
      setReceiverStep('verified_done');
    } catch (err) {
      setReceiverError(
        err instanceof Error ? err.message : 'Erreur pendant la réception des données.',
      );
    } finally {
      setReceiverBusy(false);
    }
  };

  const handleFinalizeOpenedShop = async (withLocalPinForm: boolean) => {
    if (!completedTransfer || finalOpening) return;
    setAttachError(null);
    setFinalOpening(true);
    try {
      const res = await onDirectShopReceived({
        shop: completedTransfer.shop,
        envelope: completedTransfer.envelope,
        integrity: completedTransfer.integrity,
        requiresGoogleReconnectOption: completedTransfer.requiresGoogleReconnectOption,
        localAccessCredentials: withLocalPinForm
          ? {
              phoneRaw: attachPinPhone,
              countryDialCode: attachDialCode,
              pin: attachPin,
              pinConfirm: attachPinConfirm,
            }
          : undefined,
      });
      if (res.ok === false) {
        setAttachError(res.error);
      }
    } finally {
      setFinalOpening(false);
    }
  };

  const resetAllFlows = () => {
    stopCameraScanner();
    void senderCtrlRef.current?.dispose();
    senderCtrlRef.current = null;
    void receiverCtrlRef.current?.dispose();
    receiverCtrlRef.current = null;

    setSenderStep('verify_identity');
    setSenderSession(null);
    setSenderProgress(null);
    setSenderError(null);
    setClipboardFallbackNotice(null);
    setIdentityPin('');
    setIdentityError(null);

    setReceiverStep('connect');
    setDetectedShop(null);
    setReceiverProgress(null);
    setReceiverError(null);
    setInterruptedProgress(null);
    setCompletedTransfer(null);
    setSelectedPeerEndpoint(null);
    setPairingCodeInput('');
    setRole(context === 'onboarding_receive' ? 'receive' : 'choose');
  };

  const countdownLabel = `${String(Math.floor(remainingSec / 60)).padStart(2, '0')}:${String(
    remainingSec % 60,
  ).padStart(2, '0')}`;

  return (
    <section className="rounded-xl border border-[#E1E8EF] bg-white p-5 sm:p-6 shadow-xs space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-[#E1E8EF] pb-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#EDF8F8] border border-[#B5E2E4] text-[#087E83] flex items-center justify-center shrink-0">
            <ArrowLeftRight className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-display font-bold text-[#17324D]">
              Transférer ma boutique vers un autre téléphone
            </h2>
            <p className="text-xs text-[#617282] leading-relaxed">
              Transfert direct chiffré de téléphone à téléphone (Wi-Fi Direct, Wi-Fi local ou Bluetooth)
              — <strong>sans Internet, sans Google, sans Firebase et sans ordinateur</strong>.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {role !== 'choose' && context === 'settings' && (
            <button
              type="button"
              onClick={resetAllFlows}
              className="px-3 py-2 min-h-[40px] text-xs font-semibold rounded-xl border border-[#E1E8EF] bg-[#F4F7FA] hover:bg-[#E1E8EF] text-[#17324D] transition-colors"
            >
              ← Changer de mode
            </button>
          )}
          {onCancel && (
            <button
              type="button"
              onClick={() => {
                resetAllFlows();
                onCancel();
              }}
              className="px-3 py-2 min-h-[40px] text-xs font-semibold rounded-xl border border-[#E1E8EF] bg-white hover:bg-[#F4F7FA] text-[#617282] transition-colors"
            >
              Fermer
            </button>
          )}
        </div>
      </div>

      {/* Choix clair des 3 possibilités indépendantes pour le commerçant */}
      {role === 'choose' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <button
              type="button"
              onClick={() => {
                setRole('send');
                setSenderStep('verify_identity');
              }}
              className="text-left rounded-xl border border-[#C6DAEE] bg-[#F8FBFF] hover:bg-[#EFF5FB] p-5 transition-colors space-y-2 min-h-[120px]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="w-9 h-9 rounded-lg bg-[#17324D] text-white flex items-center justify-center">
                  <Send className="w-4 h-4" />
                </span>
                <StatusBadge tone="info">Ancien téléphone</StatusBadge>
              </div>
              <p className="text-sm font-display font-bold text-[#17324D]">
                Envoyer ma boutique depuis cet appareil
              </p>
              <p className="text-xs text-[#617282] leading-relaxed">
                Prépare une copie vérifiée et génère un QR code + code temporaire chiffré. Vos données
                actuelles ne sont jamais effacées.
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setRole('receive');
                setReceiverStep('connect');
              }}
              className="text-left rounded-xl border border-[#B5E2E4] bg-[#F3FAFA] hover:bg-[#EDF8F8] p-5 transition-colors space-y-2 min-h-[120px]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="w-9 h-9 rounded-lg bg-[#087E83] text-white flex items-center justify-center">
                  <Smartphone className="w-4 h-4" />
                </span>
                <StatusBadge tone="success">Nouveau téléphone</StatusBadge>
              </div>
              <p className="text-sm font-display font-bold text-[#17324D]">
                Recevoir une boutique sur ce nouvel appareil
              </p>
              <p className="text-xs text-[#617282] leading-relaxed">
                Scannez le QR code ou détectez l’ancien téléphone à proximité, vérifiez l’espace
                disponible et restaurez à 100 % hors ligne.
              </p>
            </button>
          </div>

          <div className="rounded-xl border border-[#E1E8EF] bg-[#F4F7FA] p-3.5 text-xs text-[#617282] flex flex-wrap items-center gap-x-5 gap-y-1.5">
            <span className="font-semibold text-[#17324D]">Vos 3 options indépendantes :</span>
            <span>1. Garder sur cet appareil</span>
            <span>2. Exporter un fichier chiffré (.boutika)</span>
            <span>3. Transférer directement d’un téléphone à un autre</span>
          </div>
        </div>
      )}

      {/* ═══════════════════ PARCOURS ÉMETTEUR (ANCIEN TÉLÉPHONE) ═══════════════════ */}
      {role === 'send' && (
        <div className="space-y-4">
          {senderStep === 'verify_identity' && (
            <form
              onSubmit={(e) => void handleVerifySenderIdentity(e)}
              className="rounded-xl border border-[#E1E8EF] bg-[#FAFBFD] p-4 sm:p-5 space-y-4"
            >
              <div className="space-y-1">
                <h3 className="text-sm font-display font-bold text-[#17324D] flex items-center gap-2">
                  <Lock className="w-4 h-4 text-[#17324D]" />
                  <span>Étape 1 — Vérification de votre identité locale</span>
                </h3>
                <p className="text-xs text-[#617282]">
                  {localAccount
                    ? `Confirmez le code PIN du compte local (${localAccount.phoneDisplay}). Ce code PIN n’est jamais envoyé à l’autre appareil.`
                    : shopLockConfig?.enabled
                      ? 'Saisissez votre code de fermeture boutique pour préparer l’envoi.'
                      : 'Confirmez que vous êtes le commerçant autorisé à exporter cette boutique.'}
                </p>
              </div>

              {needsPinVerification ? (
                <div>
                  <label
                    htmlFor="xfer-sender-pin"
                    className="block text-xs font-medium text-[#172B3A] mb-1"
                  >
                    Code PIN personnel *
                  </label>
                  <input
                    id="xfer-sender-pin"
                    type="password"
                    inputMode="numeric"
                    value={identityPin}
                    onChange={(e) => setIdentityPin(e.target.value)}
                    placeholder="Saisissez votre code PIN"
                    className="w-full sm:max-w-xs px-3.5 py-2.5 min-h-[44px] text-sm font-mono tracking-widest rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A]"
                  />
                </div>
              ) : (
                <label className="flex items-start gap-2.5 text-xs text-[#172B3A] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={identityConfirmedCheck}
                    onChange={(e) => setIdentityConfirmedCheck(e.target.checked)}
                    className="w-4 h-4 mt-0.5 accent-[#087E83]"
                  />
                  <span>
                    Je confirme préparer une copie chiffrée de ma boutique vers mon autre téléphone.
                  </span>
                </label>
              )}

              {identityError && (
                <TrustCallout tone="danger">
                  <p className="text-xs font-medium">{identityError}</p>
                </TrustCallout>
              )}

              <button
                type="submit"
                disabled={identityBusy}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl bg-[#17324D] hover:bg-[#1E4163] text-white disabled:opacity-60 transition-colors"
              >
                {identityBusy ? <ValidationSpinner size="sm" /> : <ShieldCheck className="w-4 h-4" />}
                <span>Vérifier et choisir la boutique</span>
              </button>
            </form>
          )}

          {senderStep === 'select_shop' && (
            <div className="rounded-xl border border-[#E1E8EF] bg-[#FAFBFD] p-4 sm:p-5 space-y-4">
              <div className="space-y-1">
                <h3 className="text-sm font-display font-bold text-[#17324D]">
                  Étape 2 — Choisir la boutique à transférer
                </h3>
                <p className="text-xs text-[#617282]">
                  Chaque boutique est isolée : seule la boutique sélectionnée sera préparée.
                </p>
              </div>

              <div className="space-y-2.5">
                {availableShops.map((shop) => {
                  const selected = shop.boutiqueId === selectedBoutiqueId;
                  return (
                    <button
                      key={shop.boutiqueId}
                      type="button"
                      onClick={() => setSelectedBoutiqueId(shop.boutiqueId)}
                      className={`w-full text-left p-4 rounded-xl border transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                        selected
                          ? 'border-[#087E83] bg-[#EDF8F8]'
                          : 'border-[#E1E8EF] bg-white hover:bg-[#F4F7FA]'
                      }`}
                    >
                      <div>
                        <p className="text-sm font-bold text-[#17324D]">{shop.boutiqueName}</p>
                        <p className="text-xs text-[#617282]">
                          {shop.ownerName} · {shop.city} · ID {shop.boutiqueId}
                        </p>
                      </div>
                      <div className="text-xs font-mono font-semibold text-[#17324D] tabular-nums">
                        {shop.productsCount} prod. · {shop.salesCount} ventes · {shop.clientsCount}{' '}
                        clients
                      </div>
                    </button>
                  );
                })}
              </div>

              {senderError && (
                <TrustCallout tone="danger">
                  <p className="text-xs font-medium">{senderError}</p>
                </TrustCallout>
              )}

              <button
                type="button"
                disabled={senderBusy || !selectedBoutiqueId}
                onClick={() => void handleStartSenderHosting()}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl bg-[#087E83] hover:bg-[#06666A] text-white disabled:opacity-60 transition-colors"
              >
                {senderBusy ? <ValidationSpinner size="sm" /> : <QrCode className="w-4 h-4" />}
                <span>Préparer les données et afficher le code</span>
              </button>
            </div>
          )}

          {senderStep === 'hosting' && senderSession && (
            <div className="rounded-xl border border-[#C6DAEE] bg-[#FAFBFD] p-4 sm:p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E1E8EF] pb-3">
                <div>
                  <h3 className="text-sm font-display font-bold text-[#17324D]">
                    Étape 3 — Connexion sécurisée avec le nouveau téléphone
                  </h3>
                  <p className="text-xs text-[#617282]">
                    Boutique prête : <strong>{senderSession.envelope.boutiqueName}</strong> (
                    {formatBytesCompactFr(senderSession.envelope.snapshotBytes)})
                  </p>
                </div>
                <StatusBadge tone={remainingSec > 0 ? 'info' : 'danger'}>
                  Expire dans {countdownLabel}
                </StatusBadge>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
                <div className="md:col-span-5 flex flex-col items-center justify-center p-4 rounded-xl border border-[#E1E8EF] bg-white space-y-2">
                  {senderQrDataUrl ? (
                    <img
                      src={senderQrDataUrl}
                      alt="QR code de transfert local BOUTIKA"
                      className="w-44 h-44 object-contain"
                    />
                  ) : (
                    <div className="w-44 h-44 flex items-center justify-center text-xs text-[#617282]">
                      Génération QR…
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setClipboardFallbackNotice(null);
                      void (async () => {
                        try {
                          if (
                            typeof navigator === 'undefined' ||
                            !navigator.clipboard ||
                            typeof navigator.clipboard.writeText !== 'function'
                          ) {
                            throw new Error('Clipboard unavailable');
                          }
                          await navigator.clipboard.writeText(senderSession.qrString);
                          setCopiedQrText(true);
                          window.setTimeout(() => setCopiedQrText(false), 2000);
                        } catch {
                          setClipboardFallbackNotice(
                            'Copie automatique indisponible ici : scannez directement le QR code affiché ci-dessus.',
                          );
                        }
                      })();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#2864A5] hover:underline"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copiedQrText ? 'Code QR copié' : 'Copier le code QR (sans caméra)'}</span>
                  </button>
                  {clipboardFallbackNotice && (
                    <p className="text-[11px] text-[#B7791F] text-center">{clipboardFallbackNotice}</p>
                  )}
                </div>

                <div className="md:col-span-7 space-y-3">
                  <div className="rounded-xl border border-[#C6DAEE] bg-[#EFF5FB] p-4 space-y-1">
                    <p className="text-xs font-medium text-[#617282]">
                      Code temporaire à saisir sur le nouveau téléphone :
                    </p>
                    <p className="text-2xl sm:text-3xl font-mono font-bold tracking-[0.2em] text-[#17324D] tabular-nums">
                      {formatPairingCodeDisplay(senderSession.pairingCode)}
                    </p>
                    <p className="text-[11px] text-[#617282]">
                      Ne partagez ce code qu’avec votre nouveau téléphone.
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2 text-xs text-[#617282]">
                    {senderSession.endpoints.map((ep, idx) => (
                      <span
                        key={`${ep.transport}-${idx}`}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[#E1E8EF] bg-white"
                      >
                        {ep.transport === 'bluetooth_rfcomm' ? (
                          <Bluetooth className="w-3.5 h-3.5 text-[#2864A5]" />
                        ) : (
                          <Wifi className="w-3.5 h-3.5 text-[#087E83]" />
                        )}
                        <span>{ep.label}</span>
                      </span>
                    ))}
                  </div>

                  {senderProgress && (
                    <div className="rounded-xl border border-[#E1E8EF] bg-white p-3 space-y-2 text-xs">
                      <p className="font-medium text-[#17324D]">{senderProgress.message}</p>
                      {senderProgress.totalChunks > 0 && (
                        <div className="w-full h-2 rounded-full bg-[#E1E8EF] overflow-hidden">
                          <div
                            className="h-full bg-[#087E83] transition-all"
                            style={{
                              width: `${Math.round(
                                (senderProgress.sentChunks / senderProgress.totalChunks) * 100,
                              )}%`,
                            }}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {senderProgress?.phase === 'pairing_pending_approval' &&
                senderProgress.pendingReceiver && (
                  <div className="rounded-xl border-2 border-[#087E83] bg-white p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-[#17324D]">
                          Nouvel appareil détecté :{' '}
                          {senderProgress.pendingReceiver.receiverDeviceName}
                        </p>
                        <p className="text-xs text-[#617282]">
                          Vérifiez que le code de contrôle affiché sur les deux écrans est bien :{' '}
                          <strong className="font-mono text-[#087E83] text-sm">
                            {senderProgress.pendingReceiver.sasCode}
                          </strong>
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <button
                        type="button"
                        disabled={senderBusy}
                        onClick={() => void handleApproveReceiver()}
                        className="flex-1 py-2.5 px-4 min-h-[44px] text-xs font-semibold rounded-xl bg-[#218653] hover:bg-[#1B6E44] text-white transition-colors"
                      >
                        Confirmer et envoyer ma boutique
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRejectReceiver()}
                        className="py-2.5 px-4 min-h-[44px] text-xs font-semibold rounded-xl border border-[#EFC2C2] bg-[#FDF1F1] text-[#C34242] hover:bg-[#FCE6E6] transition-colors"
                      >
                        Refuser cet appareil
                      </button>
                    </div>
                  </div>
                )}

              {remainingSec === 0 && (
                <TrustCallout tone="warning">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                    <span>
                      Ce code temporaire a expiré. Générez un nouveau code sécurisé pour continuer le
                      transfert.
                    </span>
                    <button
                      type="button"
                      disabled={senderBusy}
                      onClick={() => void handleStartSenderHosting()}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-lg bg-[#17324D] hover:bg-[#1E4163] text-white font-semibold shrink-0"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Générer un nouveau code &amp; QR</span>
                    </button>
                  </div>
                </TrustCallout>
              )}

              {senderError && (
                <TrustCallout tone="danger">
                  <p className="text-xs font-medium">{senderError}</p>
                </TrustCallout>
              )}
            </div>
          )}

          {senderStep === 'completed' && senderSession && (
            <TrustCallout
              tone="success"
              icon={<CheckCircle2 className="w-5 h-5" />}
              title="Transfert terminé et vérifié sur le nouveau téléphone"
            >
              <div className="space-y-2 text-xs">
                <p>
                  La boutique <strong>{senderSession.envelope.boutiqueName}</strong> (
                  {senderSession.envelope.counts.products} produits,{' '}
                  {senderSession.envelope.counts.sales} ventes,{' '}
                  {senderSession.envelope.counts.clients} clients) a été transférée et contrôlée
                  avec succès.
                </p>
                <p className="font-semibold text-[#17324D]">
                  Important : vos données restent conservées intactes sur cet ancien téléphone. Ne
                  désinstallez rien avant d’avoir ouvert vos produits et ventes sur le nouvel
                  appareil.
                </p>
              </div>
            </TrustCallout>
          )}
        </div>
      )}

      {/* ═══════════════════ PARCOURS RÉCEPTEUR (NOUVEAU TÉLÉPHONE) ═══════════════════ */}
      {role === 'receive' && (
        <div className="space-y-4">
          {isCloudMode && context === 'settings' && (
            <TrustCallout tone="info" icon={<Cloud className="w-4 h-4" />}>
              <p className="text-xs">
                La réception directe enregistrera et ouvrira la boutique transférée hors ligne sur
                cet appareil, sans modifier ni supprimer votre boutique Google Cloud dans le Cloud.
              </p>
            </TrustCallout>
          )}
          {receiverStep === 'connect' && (
            <div className="rounded-xl border border-[#E1E8EF] bg-[#FAFBFD] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-display font-bold text-[#17324D]">
                  Étape 1 — Connexion à l’ancien téléphone
                </h3>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => (cameraActive ? stopCameraScanner() : void startCameraScanner())}
                    className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-semibold rounded-xl bg-[#087E83] hover:bg-[#06666A] text-white transition-colors"
                  >
                    <Camera className="w-4 h-4" />
                    <span>{cameraActive ? 'Arrêter la caméra' : 'Scanner le QR code'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={discovering}
                    onClick={() => void handleDiscoverSenders()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-semibold rounded-xl border border-[#C6DAEE] bg-white hover:bg-[#EFF5FB] text-[#17324D] transition-colors"
                  >
                    {discovering ? (
                      <ValidationSpinner size="xs" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    <span>Rechercher à proximité</span>
                  </button>
                </div>
              </div>

              {cameraActive && (
                <div className="rounded-xl border border-[#17324D] bg-black overflow-hidden relative max-w-sm mx-auto">
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className="w-full h-56 object-cover"
                  />
                  <p className="text-[11px] text-white text-center py-1.5 bg-[#17324D]">
                    {barcodeSupported
                      ? 'Pointez la caméra vers le QR code affiché sur l’ancien téléphone.'
                      : 'Détection QR auto indisponible ici : collez le code QR ci-dessous.'}
                  </p>
                </div>
              )}

              {cameraError && (
                <TrustCallout tone="warning">
                  <p className="text-xs font-medium">{cameraError}</p>
                </TrustCallout>
              )}

              {discoveredPeers.length > 0 && (
                <div className="rounded-xl border border-[#C6DAEE] bg-white p-3 space-y-2">
                  <p className="text-xs font-semibold text-[#17324D]">
                    Appareil(s) BOUTIKA détecté(s) à proximité (touchez pour prioriser un canal) :
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {discoveredPeers.map((peer) => {
                      const isSelected =
                        selectedPeerEndpoint?.transport === peer.transport &&
                        (selectedPeerEndpoint.deviceAddress === peer.deviceAddress ||
                          selectedPeerEndpoint.host === peer.host);
                      return (
                        <button
                          key={peer.peerId}
                          type="button"
                          onClick={() =>
                            setSelectedPeerEndpoint(
                              isSelected
                                ? null
                                : {
                                    transport: peer.transport,
                                    label: peer.deviceName,
                                    host: peer.host,
                                    port: peer.port,
                                    serviceName: peer.sessionId,
                                    deviceAddress: peer.deviceAddress,
                                  },
                            )
                          }
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs transition-colors ${
                            isSelected
                              ? 'border-[#087E83] bg-[#EDF8F8] text-[#17324D] font-semibold'
                              : 'border-[#E1E8EF] bg-[#F4F7FA] text-[#17324D] hover:bg-[#EFF5FB]'
                          }`}
                        >
                          {peer.transport === 'bluetooth_rfcomm' ? (
                            <Bluetooth className="w-3.5 h-3.5 text-[#2864A5]" />
                          ) : (
                            <Wifi className="w-3.5 h-3.5 text-[#087E83]" />
                          )}
                          <strong>{peer.deviceName}</strong>
                          <span className="text-[#617282]">({peer.transport})</span>
                        </button>
                      );
                    })}
                  </div>
                  {selectedPeerEndpoint && (
                    <p className="text-[11px] text-[#087E83]">
                      Canal prioritaire sélectionné ({selectedPeerEndpoint.label}). Scannez ou
                      collez le QR code et saisissez le code à 6 chiffres ci-dessous.
                    </p>
                  )}
                </div>
              )}

              <form onSubmit={(e) => void handlePairWithSender(e)} className="space-y-3">
                <div>
                  <label
                    htmlFor="xfer-qr-text"
                    className="block text-xs font-medium text-[#172B3A] mb-1"
                  >
                    Contenu du QR code (rempli au scan ou collé manuellement) *
                  </label>
                  <textarea
                    id="xfer-qr-text"
                    rows={2}
                    value={qrInputText}
                    onChange={(e) => setQrInputText(e.target.value)}
                    placeholder='Scannez le QR code ou collez ici {"v":1,"protocol":"boutika-direct-v1",...}'
                    className="w-full px-3.5 py-2 text-xs font-mono rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="xfer-pairing-code"
                    className="block text-xs font-medium text-[#172B3A] mb-1"
                  >
                    Code temporaire à 6 chiffres (affiché sur l’ancien téléphone) *
                  </label>
                  <input
                    id="xfer-pairing-code"
                    type="text"
                    inputMode="numeric"
                    value={pairingCodeInput}
                    onChange={(e) => setPairingCodeInput(e.target.value)}
                    placeholder="Ex. 482915"
                    className="w-full sm:max-w-xs px-3.5 py-2.5 min-h-[44px] text-sm font-mono tracking-widest rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A]"
                  />
                </div>

                {receiverError && (
                  <TrustCallout tone="danger">
                    <p className="text-xs font-medium">{receiverError}</p>
                  </TrustCallout>
                )}

                <button
                  type="submit"
                  disabled={receiverBusy || !qrInputText.trim() || !pairingCodeInput.trim()}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl bg-[#087E83] hover:bg-[#06666A] text-white disabled:opacity-60 transition-colors"
                >
                  {receiverBusy ? (
                    <ValidationSpinner size="sm" />
                  ) : (
                    <ShieldCheck className="w-4 h-4" />
                  )}
                  <span>Connecter et vérifier la boutique</span>
                </button>
              </form>
            </div>
          )}

          {receiverStep === 'preview' && detectedShop && (
            <div className="rounded-xl border border-[#218653] bg-[#F9FCFA] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-display font-bold text-[#218653] flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Boutique détectée — Vérifiez avant de confirmer</span>
                </h3>
                <span className="text-xs font-mono font-bold text-[#17324D] px-2.5 py-1 rounded-lg bg-white border border-[#E1E8EF]">
                  Contrôle : {detectedShop.sasCode}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs border-y border-[#E1E8EF] py-3">
                <div>
                  <p className="text-[#617282]">Boutique</p>
                  <p className="font-bold text-[#17324D]">{detectedShop.boutiqueName}</p>
                </div>
                <div>
                  <p className="text-[#617282]">Commerçant</p>
                  <p className="font-semibold text-[#17324D]">{detectedShop.ownerName}</p>
                </div>
                <div>
                  <p className="text-[#617282]">Ville / Téléphone</p>
                  <p className="font-mono text-[#172B3A]">
                    {detectedShop.city} · {detectedShop.phone || '—'}
                  </p>
                </div>
                <div>
                  <p className="text-[#617282]">Volume &amp; Stockage</p>
                  <p className="font-mono font-semibold text-[#17324D] tabular-nums">
                    {formatBytesCompactFr(detectedShop.snapshotBytes)}
                  </p>
                </div>
              </div>

              <p className="text-xs font-mono text-[#17324D] tabular-nums">
                Données à recevoir : {detectedShop.counts.products} produit(s) ·{' '}
                {detectedShop.counts.sales} vente(s) · {detectedShop.counts.clients} client(s) ·{' '}
                {detectedShop.counts.expenses} dépense(s) · {detectedShop.counts.orders} commande(s)
              </p>

              <p className="text-xs text-[#218653] flex items-center gap-1.5">
                <HardDrive className="w-4 h-4 shrink-0" />
                <span>{detectedShop.storageCheck.message}</span>
              </p>

              {detectedShop.compatibilityWarning && (
                <TrustCallout tone="warning">
                  <p className="text-xs font-medium">{detectedShop.compatibilityWarning}</p>
                </TrustCallout>
              )}

              {detectedShop.originalAccountMode === 'google' && (
                <TrustCallout tone="info" icon={<Cloud className="w-4 h-4" />}>
                  <p className="text-xs">
                    Cette boutique était liée à un compte Google. Ses données commerciales seront
                    utilisables immédiatement hors ligne sans aucun compte Google requis ; vous
                    pourrez aussi reconnecter Google plus tard dès que vous aurez Internet.
                  </p>
                </TrustCallout>
              )}

              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  disabled={receiverBusy}
                  onClick={() => void handleStartReceiveData(false)}
                  className="flex-1 py-3 px-4 min-h-[44px] text-xs font-semibold rounded-xl bg-[#218653] hover:bg-[#1B6E44] text-white transition-colors"
                >
                  Confirmer la réception et transférer
                </button>
                <button
                  type="button"
                  onClick={resetAllFlows}
                  className="py-3 px-4 min-h-[44px] text-xs font-semibold rounded-xl border border-[#E1E8EF] bg-white hover:bg-[#F4F7FA] text-[#172B3A] transition-colors"
                >
                  Annuler
                </button>
              </div>
            </div>
          )}

          {receiverStep === 'transferring' && (
            <div className="rounded-xl border border-[#C6DAEE] bg-[#FAFBFD] p-5 space-y-4">
              <div className="flex items-center gap-3">
                <ValidationSpinner size="sm" />
                <div>
                  <p className="text-sm font-bold text-[#17324D]">
                    {receiverProgress?.message || 'Réception chiffrée en cours…'}
                  </p>
                  {receiverProgress && receiverProgress.totalChunks > 0 && (
                    <p className="text-xs font-mono text-[#617282] tabular-nums">
                      {receiverProgress.receivedChunks} / {receiverProgress.totalChunks} blocs
                    </p>
                  )}
                </div>
              </div>

              {receiverProgress && receiverProgress.totalChunks > 0 && (
                <div className="w-full h-2.5 rounded-full bg-[#E1E8EF] overflow-hidden">
                  <div
                    className="h-full bg-[#087E83] transition-all"
                    style={{
                      width: `${Math.round(
                        (receiverProgress.receivedChunks / receiverProgress.totalChunks) * 100,
                      )}%`,
                    }}
                  />
                </div>
              )}

              {receiverError && (
                <TrustCallout tone="danger">
                  <div className="space-y-2.5 text-xs">
                    <p className="font-medium">{receiverError}</p>
                    <div className="flex flex-wrap gap-2">
                      {interruptedProgress && interruptedProgress.total > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleStartReceiveData(true)}
                          className="px-3.5 py-2 min-h-[40px] font-semibold rounded-lg bg-[#087E83] text-white hover:bg-[#06666A]"
                        >
                          Reprendre ({interruptedProgress.received}/{interruptedProgress.total})
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleStartReceiveData(false)}
                        className="px-3.5 py-2 min-h-[40px] font-semibold rounded-lg border border-[#E1E8EF] bg-white text-[#17324D]"
                      >
                        Recommencer proprement
                      </button>
                      <button
                        type="button"
                        onClick={resetAllFlows}
                        className="px-3.5 py-2 min-h-[40px] font-semibold rounded-lg border border-[#E1E8EF] bg-white text-[#617282]"
                      >
                        Retour / Modifier la connexion
                      </button>
                    </div>
                  </div>
                </TrustCallout>
              )}
            </div>
          )}

          {receiverStep === 'verified_done' && completedTransfer && (
            <div className="rounded-xl border border-[#218653] bg-white p-5 space-y-4">
              <TrustCallout
                tone="success"
                icon={<CheckCircle2 className="w-5 h-5" />}
                title={`Restauration vérifiée : ${completedTransfer.shop.boutique.name}`}
              >
                <div className="space-y-1.5 text-xs">
                  <p>
                    Intégrité cryptographique (SHA-256) et cohérence des enregistrements confirmées.
                  </p>
                  <p className="font-mono font-semibold text-[#17324D] tabular-nums">
                    {completedTransfer.integrity.counts.products} produit(s) ·{' '}
                    {completedTransfer.integrity.counts.sales} vente(s) ·{' '}
                    {completedTransfer.integrity.counts.clients} client(s) ·{' '}
                    {completedTransfer.integrity.counts.expenses} dépense(s) ·{' '}
                    {completedTransfer.integrity.counts.orders} commande(s)
                  </p>
                </div>
              </TrustCallout>

              {completedTransfer.requiresGoogleReconnectOption && (
                <div className="rounded-xl border border-[#C6DAEE] bg-[#EFF5FB] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <span className="text-[#17324D]">
                    Cette boutique utilisait Google Cloud. Vous pouvez déjà travailler hors ligne,
                    ou reconnecter votre compte Google quand vous avez Internet.
                  </span>
                  {onRequestGoogleReconnect && isOnline && !isCloudMode && (
                    <button
                      type="button"
                      onClick={onRequestGoogleReconnect}
                      className="px-3 py-2 min-h-[38px] rounded-lg bg-[#2864A5] text-white font-semibold shrink-0"
                    >
                      Reconnecter Google
                    </button>
                  )}
                </div>
              )}

              {!(localAccount && localAccount.boutiqueId === completedTransfer.shop.boutiqueId) ? (
                <div className="rounded-xl border border-[#E1E8EF] bg-[#FAFBFD] p-4 space-y-3">
                  <p className="text-xs font-bold text-[#17324D] flex items-center gap-1.5">
                    <Phone className="w-4 h-4 text-[#087E83]" />
                    <span>Protéger l’accès sur ce nouveau téléphone (téléphone + code PIN)</span>
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <select
                      value={attachDialCode}
                      onChange={(e) => setAttachDialCode(e.target.value)}
                      className="px-3 py-2 text-xs rounded-xl border border-[#E1E8EF] bg-white"
                    >
                      {PHONE_COUNTRY_OPTIONS.map((c) => (
                        <option key={c.code} value={c.dialCode}>
                          {c.name} ({c.dialCode})
                        </option>
                      ))}
                    </select>
                    <input
                      type="tel"
                      value={attachPinPhone}
                      onChange={(e) => setAttachPinPhone(e.target.value)}
                      placeholder="Numéro de téléphone"
                      className="sm:col-span-2 px-3 py-2 text-xs font-mono rounded-xl border border-[#E1E8EF] bg-white"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="password"
                      inputMode="numeric"
                      value={attachPin}
                      onChange={(e) => setAttachPin(e.target.value)}
                      placeholder="Nouveau code PIN (4+ chiffres)"
                      className="px-3 py-2 text-xs font-mono rounded-xl border border-[#E1E8EF] bg-white"
                    />
                    <input
                      type="password"
                      inputMode="numeric"
                      value={attachPinConfirm}
                      onChange={(e) => setAttachPinConfirm(e.target.value)}
                      placeholder="Confirmer le code PIN"
                      className="px-3 py-2 text-xs font-mono rounded-xl border border-[#E1E8EF] bg-white"
                    />
                  </div>
                  {attachError && (
                    <TrustCallout tone="danger">
                      <p className="text-xs font-medium">{attachError}</p>
                    </TrustCallout>
                  )}
                  <div className="flex flex-col sm:flex-row gap-2">
                    <button
                      type="button"
                      disabled={finalOpening}
                      onClick={() => void handleFinalizeOpenedShop(true)}
                      className="flex-1 py-2.5 px-4 min-h-[44px] text-xs font-semibold rounded-xl bg-[#218653] hover:bg-[#1B6E44] text-white"
                    >
                      Activer mon PIN et ouvrir la boutique
                    </button>
                    <button
                      type="button"
                      disabled={finalOpening}
                      onClick={() => void handleFinalizeOpenedShop(false)}
                      className="py-2.5 px-4 min-h-[44px] text-xs font-semibold rounded-xl border border-[#E1E8EF] bg-white text-[#17324D]"
                    >
                      Ouvrir directement sans PIN
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={finalOpening}
                  onClick={() => void handleFinalizeOpenedShop(false)}
                  className="w-full py-3 px-4 min-h-[44px] text-xs font-semibold rounded-xl bg-[#218653] hover:bg-[#1B6E44] text-white transition-colors"
                >
                  Ouvrir ma boutique transférée
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};

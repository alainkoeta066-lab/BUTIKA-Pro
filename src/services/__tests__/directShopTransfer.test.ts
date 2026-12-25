import { describe, expect, it } from 'vitest';
import {
  DirectTransferReceiverController,
  DirectTransferSenderController,
} from '../directShopTransferService';
import { createInMemoryDirectTransferBus } from '../directTransferTransport';
import {
  createMemoryLocalDbDriver,
  loadIsolatedShop,
  saveIsolatedShop,
  type PersistedIsolatedShop,
} from '../localShopDatabase';
import {
  createLocalPhoneAccount,
  loginLocalPhoneAccount,
  registerOrAttachLocalAccountForRestoredShop,
} from '../localMerchantAuth';
import {
  createCoherentShopSnapshot,
  decryptAndAssembleChunks,
  deriveSessionKeysForPairing,
  encryptTransferEnvelopeToChunks,
  envelopeToRestoredShopRecord,
  evaluateTransferCompatibility,
  generateEphemeralKeyMaterial,
  MAX_TRANSFER_CHUNKS,
  parseQrDiscoveryPayload,
  ResumableChunkAssembler,
  type BoutikaDirectTransferEnvelope,
} from '../../utils/directTransferProtocol';
import { createDefaultShopLockConfig, createShopLockConfig } from '../../utils/shopLock';

function buildFixtureShop(params: {
  boutiqueId: string;
  boutiqueName: string;
  productCount: number;
  salesCount: number;
  accountMode?: 'local' | 'google';
}): PersistedIsolatedShop {
  const nowIso = '2026-06-01T10:00:00.000Z';
  const products = Array.from({ length: params.productCount }, (_, idx) => ({
    id: `PRD-${idx + 1}`,
    boutiqueId: params.boutiqueId,
    name: `Article Commerce ${idx + 1}`,
    description: `Description article ${idx + 1}`,
    imageUrl: '',
    category: idx % 2 === 0 ? 'Alimentation' : 'Cosmétique',
    costPrice: 1000 + (idx % 5) * 100,
    sellingPrice: 1500 + (idx % 5) * 150,
    quantity: 20 + (idx % 10),
    alertThreshold: 5,
    createdAt: '2026-05-01',
  }));

  const movements = products.map((p, idx) => ({
    id: `MVT-${idx + 1}`,
    boutiqueId: params.boutiqueId,
    productId: p.id,
    productName: p.name,
    type: 'Entrée' as const,
    quantityDelta: p.quantity,
    reason: 'Stock initial',
    createdAt: '2026-05-01 09:00',
  }));

  const clients = [
    {
      id: 'CLI-1',
      boutiqueId: params.boutiqueId,
      name: 'Moussa Ouédraogo',
      phone: '+226 70 11 22 33',
      city: 'Ouagadougou',
      totalSpent: 25000,
      ordersCount: 3,
      lastVisit: '2026-05-30',
      creditBalance: 5000,
    },
    {
      id: 'CLI-2',
      boutiqueId: params.boutiqueId,
      name: 'Fatoumata Sawadogo',
      phone: '+226 76 44 55 66',
      city: 'Bobo-Dioulasso',
      totalSpent: 12000,
      ordersCount: 1,
      lastVisit: '2026-05-29',
      creditBalance: 0,
    },
  ];

  const sales = Array.from({ length: params.salesCount }, (_, idx) => {
    const prod = products[idx % Math.max(1, products.length)] ?? {
      id: 'PRD-1',
      name: 'Article Commerce 1',
      sellingPrice: 1500,
      costPrice: 1000,
    };
    return {
      id: `VTE-${idx + 1}`,
      boutiqueId: params.boutiqueId,
      items: [
        {
          productId: prod.id,
          productName: prod.name,
          quantity: 1,
          unitPrice: prod.sellingPrice,
          unitCost: prod.costPrice,
          lineTotal: prod.sellingPrice,
        },
      ],
      subtotal: prod.sellingPrice,
      discount: 0,
      total: prod.sellingPrice,
      paymentMethod: 'Espèces' as const,
      clientName: clients[idx % clients.length].name,
      status: 'Validée' as const,
      createdAt: `2026-05-${String((idx % 28) + 1).padStart(2, '0')} 14:30`,
    };
  });

  const orders = [
    {
      id: 'CMD-1',
      boutiqueId: params.boutiqueId,
      clientName: 'Moussa Ouédraogo',
      clientPhone: '+226 70 11 22 33',
      items: [
        {
          productId: products[0]?.id ?? 'PRD-1',
          productName: products[0]?.name ?? 'Article 1',
          quantity: 2,
          unitPrice: 1500,
          lineTotal: 3000,
        },
      ],
      total: 3000,
      paymentMethod: 'Orange Money' as const,
      status: 'En attente' as const,
      createdAt: '2026-06-01 08:15',
    },
  ];

  const expenses = [
    {
      id: 'DEP-1',
      boutiqueId: params.boutiqueId,
      label: 'Loyer boutique mai',
      category: 'Loyer',
      amount: 35000,
      date: '2026-05-31',
    },
  ];

  const memories = [
    {
      id: 'MEM-1',
      boutiqueId: params.boutiqueId,
      category: 'preferences' as const,
      title: 'Fournisseur principal',
      content: 'Grossiste Sankaryaré, règlement chaque vendredi.',
      sourceLabel: 'Commerçant',
      confidence: 'Confirmé par le commerçant' as const,
      createdAt: '2026-05-10',
      updatedAt: '2026-05-10',
    },
  ];

  return {
    boutiqueId: params.boutiqueId,
    accountId: params.accountMode === 'google' ? null : 'ACC-LOC-TEST1',
    accountMode: params.accountMode ?? 'local',
    boutique: {
      id: params.boutiqueId,
      ownerUid: params.accountMode === 'google' ? 'firebase-secret-uid-xyz' : undefined,
      ownerAccountId: params.accountMode === 'google' ? undefined : 'ACC-LOC-TEST1',
      accountMode: params.accountMode ?? 'local',
      createdAt: nowIso,
      subdomainSlug: 'boutique-test',
      name: params.boutiqueName,
      logoPreset: 'emerald-crown',
      ownerName: 'Aminata Kaboré',
      phone: '+226 70 12 34 56',
      city: 'Ouagadougou',
      address: 'Secteur 15',
      openingHours: '08h00 - 20h00',
      category: 'Alimentation générale',
      acceptedPayments: ['Espèces', 'Orange Money', 'Moov Money'],
      currency: 'F CFA',
    },
    subscription: {
      planId: 'standard',
      status: 'Actif',
      startDate: '2026-05-01T00:00:00.000Z',
      expirationDate: '2026-07-01T00:00:00.000Z',
      autoRenew: false,
    },
    subscriptionPayments: [],
    ownerProfile: {
      fullName: 'Aminata Kaboré',
      whatsappPhone: '+226 70 12 34 56',
      secondaryPhone: '',
      email: params.accountMode === 'google' ? 'aminata@gmail.com' : '',
      notes: 'Note propriétaire',
      passwordHash: 'SENSITIVE_HASH_MUST_BE_STRIPPED',
      passwordSalt: 'SENSITIVE_SALT_MUST_BE_STRIPPED',
      updatedAt: '2026-05-31',
    },
    products,
    movements,
    sales,
    orders,
    clients,
    expenses,
    memories,
    conversations: [],
    usageLogs: [],
    digestSettings: {
      enabled: true,
      time: '19:30',
      recipientPhone: '+226 70 12 34 56',
      appendMonthEnd: true,
      appendYearEnd: false,
      includePdf: true,
      lastTriggeredDate: null,
      lastTriggeredSlot: null,
      lastTriggeredBoutiqueId: null,
    },
    digestLogs: [],
    unsupportedQuestions: [],
    shopLock: createDefaultShopLockConfig(),
    lastBackupAt: null,
    updatedAt: nowIso,
  };
}

describe('Transfert direct hors ligne entre deux téléphones', () => {
  it('1 & 4. transfère une petite boutique 100 % hors ligne (aucun cloud/Internet) en conservant boutiqueId et sans secrets', async () => {
    const senderDb = createMemoryLocalDbDriver();
    const receiverDb = createMemoryLocalDbDriver();
    const bus = createInMemoryDirectTransferBus();

    const created = await createLocalPhoneAccount(
      {
        phoneRaw: '70 12 34 56',
        countryDialCode: '+226',
        pin: '4589',
        pinConfirm: '4589',
        ownerName: 'Aminata Kaboré',
        boutiqueName: 'Boutique Faso',
        city: 'Ouagadougou',
        planId: 'decouverte',
      },
      senderDb,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const richShop = buildFixtureShop({
      boutiqueId: created.shop.boutiqueId,
      boutiqueName: 'Boutique Faso',
      productCount: 4,
      salesCount: 6,
    });
    richShop.shopLock = await createShopLockConfig('9821', { today: '2026-06-01' });
    await saveIsolatedShop(richShop, senderDb);

    const sender = new DirectTransferSenderController({
      transport: bus.createEndpointAdapter('sender', 'Ancien Tecno'),
    });
    const receiver = new DirectTransferReceiverController({
      transport: bus.createEndpointAdapter('receiver', 'Nouveau Samsung'),
      storageEstimator: async () => 50 * 1024 * 1024,
    });

    const session = await sender.prepareAndHostSession({
      shop: richShop,
      localAccount: created.account,
      sourcePlatform: 'android-capacitor',
    });

    // Vérifier qu'aucun secret PIN/passwordHash n'est inclus dans le QR ou dans l'enveloppe
    const qrWithoutExpiryObj = JSON.parse(session.qrString) as Record<string, unknown>;
    delete qrWithoutExpiryObj.expiresAtMs;
    const qrWithoutExpiry = JSON.stringify(qrWithoutExpiryObj);
    expect(session.qrString).not.toContain(session.pairingCode);
    expect(qrWithoutExpiry).not.toContain('4589');
    expect(qrWithoutExpiry).not.toContain('9821');
    expect(session.envelope.bundle.ownerProfile.passwordHash).toBeNull();
    expect(session.envelope.bundle.ownerProfile.passwordSalt).toBeNull();

    const peers = await receiver.discoverNearbySenders();
    expect(peers.length).toBe(1);

    const paired = await receiver.pairWithQrAndCode({
      qrRawOrPayload: session.qrString,
      pairingCode: session.pairingCode,
    });
    expect(paired.ok).toBe(true);
    if (!paired.ok) return;
    expect(paired.detected.boutiqueName).toBe('Boutique Faso');
    expect(paired.detected.counts.products).toBe(4);
    expect(paired.detected.counts.sales).toBe(6);

    const receivePromise = receiver.receiveAndVerify();
    const approveRes = await sender.approveAndSendToReceiver();
    expect(approveRes.ok).toBe(true);

    const result = await receivePromise;
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.integrity.ok).toBe(true);
    expect(result.integrity.checksumVerified).toBe(true);
    expect(result.integrity.countsVerified).toBe(true);
    expect(result.integrity.relationalIntegrityVerified).toBe(true);

    const persisted = await receiver.persistRestoredShop({
      envelope: result.envelope,
      driver: receiverDb,
    });
    expect(persisted.shop.boutiqueId).toBe(richShop.boutiqueId);
    expect(persisted.shop.products).toHaveLength(4);
    expect(persisted.shop.sales).toHaveLength(6);
    expect(persisted.shop.ownerProfile.passwordHash).toBeNull();
    expect(persisted.shop.shopLock.enabled).toBe(false);

    // Le nouveau téléphone peut attacher son propre PIN hors ligne et ouvrir la boutique
    const attached = await registerOrAttachLocalAccountForRestoredShop(
      {
        shop: persisted.shop,
        phoneRaw: '70 12 34 56',
        countryDialCode: '+226',
        pin: '7744',
        pinConfirm: '7744',
      },
      receiverDb,
    );
    expect(attached.ok).toBe(true);

    const logged = await loginLocalPhoneAccount(
      { phoneRaw: '70 12 34 56', countryDialCode: '+226', pin: '7744' },
      receiverDb,
    );
    expect(logged.ok).toBe(true);

    // 11. L'ancien téléphone conserve intactes toutes ses données
    const sourceStillThere = await loadIsolatedShop(richShop.boutiqueId, senderDb);
    expect(sourceStillThere?.products).toHaveLength(4);
    expect(sourceStillThere?.sales).toHaveLength(6);

    await sender.dispose();
    await receiver.dispose();
  });

  it('2 & 3. transfère un catalogue volumineux (550 produits) et un historique lourd (1100 ventes + 550 mouvements) par blocs chiffrés', async () => {
    const bus = createInMemoryDirectTransferBus();
    const receiverDb = createMemoryLocalDbDriver();
    const bigShop = buildFixtureShop({
      boutiqueId: 'BTK-LARGE-001',
      boutiqueName: 'Supermarché Wemtenga',
      productCount: 550,
      salesCount: 1100,
    });

    const sender = new DirectTransferSenderController({
      transport: bus.createEndpointAdapter('sender', 'Ancien Tel'),
    });
    const receiver = new DirectTransferReceiverController({
      transport: bus.createEndpointAdapter('receiver', 'Nouveau Tel'),
      storageEstimator: async () => 200 * 1024 * 1024,
    });

    const session = await sender.prepareAndHostSession({
      shop: bigShop,
      chunkSizeBytes: 16 * 1024,
    });

    const paired = await receiver.pairWithQrAndCode({
      qrRawOrPayload: session.qrString,
      pairingCode: session.pairingCode,
    });
    expect(paired.ok).toBe(true);

    const recvPromise = receiver.receiveAndVerify();
    await sender.approveAndSendToReceiver(16 * 1024);
    const received = await recvPromise;

    expect(received.ok).toBe(true);
    if (!received.ok) return;
    expect(received.integrity.counts.products).toBe(550);
    expect(received.integrity.counts.movements).toBe(550);
    expect(received.integrity.counts.sales).toBe(1100);

    const persisted = await receiver.persistRestoredShop({
      envelope: received.envelope,
      driver: receiverDb,
    });
    const loaded = await loadIsolatedShop('BTK-LARGE-001', receiverDb);
    expect(loaded?.products.length).toBe(550);
    expect(loaded?.sales.length).toBe(1100);
    expect(persisted.shop.boutique.id).toBe('BTK-LARGE-001');

    await sender.dispose();
    await receiver.dispose();
  });

  it('5. gère un transfert interrompu puis une reprise complète des blocs manquants sans corrompre la boutique', async () => {
    const bus = createInMemoryDirectTransferBus();
    const receiverDb = createMemoryLocalDbDriver();
    const existingShop = buildFixtureShop({
      boutiqueId: 'BTK-EXISTING',
      boutiqueName: 'Boutique Déjà Présente',
      productCount: 2,
      salesCount: 1,
    });
    await saveIsolatedShop(existingShop, receiverDb);

    const incomingShop = buildFixtureShop({
      boutiqueId: 'BTK-RESUME-001',
      boutiqueName: 'Boutique Reprise',
      productCount: 60,
      salesCount: 80,
    });

    const sender = new DirectTransferSenderController({
      transport: bus.createEndpointAdapter('sender', 'Ancien Tel'),
    });
    const receiver = new DirectTransferReceiverController({
      transport: bus.createEndpointAdapter('receiver', 'Nouveau Tel'),
      storageEstimator: async () => 50 * 1024 * 1024,
    });

    const session = await sender.prepareAndHostSession({
      shop: incomingShop,
      chunkSizeBytes: 8 * 1024,
    });
    const paired = await receiver.pairWithQrAndCode({
      qrRawOrPayload: session.qrString,
      pairingCode: session.pairingCode,
    });
    expect(paired.ok).toBe(true);

    // Simuler une coupure réseau locale après 3 messages (blocs)
    bus.setSimulatedDisconnectAfterMessages(3);
    const firstAttemptPromise = receiver.receiveAndVerify({ timeoutMs: 250 });
    await sender.approveAndSendToReceiver(8 * 1024).catch(() => {});
    const firstAttempt = await firstAttemptPromise;

    expect(firstAttempt.ok).toBe(false);
    if (firstAttempt.ok) return;
    expect(firstAttempt.interrupted).toBe(true);

    const partial = receiver.getPartialProgress();
    expect(partial.received).toBeGreaterThan(0);
    expect(partial.missingIndices.length).toBeGreaterThan(0);

    // La boutique existante sur le récepteur n'est pas touchée pendant l'interruption
    const untouched = await loadIsolatedShop('BTK-EXISTING', receiverDb);
    expect(untouched?.boutique.name).toBe('Boutique Déjà Présente');

    // Rétablir le canal et reprendre uniquement les blocs manquants
    bus.setSimulatedDisconnectAfterMessages(null);
    const resumed = await receiver.receiveAndVerify({ resumeOnlyMissing: true });
    expect(resumed.ok).toBe(true);
    if (!resumed.ok) return;
    expect(resumed.integrity.counts.products).toBe(60);
    expect(resumed.integrity.counts.sales).toBe(80);

    await sender.dispose();
    await receiver.dispose();
  });

  it('6. rejette un mauvais code temporaire et verrouille après 3 tentatives erronées', async () => {
    const bus = createInMemoryDirectTransferBus();
    const shop = buildFixtureShop({
      boutiqueId: 'BTK-CODE-LOCK',
      boutiqueName: 'Boutique Test Code',
      productCount: 3,
      salesCount: 2,
    });

    const sender = new DirectTransferSenderController({
      transport: bus.createEndpointAdapter('sender', 'Ancien Tel'),
    });
    const receiver = new DirectTransferReceiverController({
      transport: bus.createEndpointAdapter('receiver', 'Nouveau Tel'),
    });

    const session = await sender.prepareAndHostSession({ shop });
    const wrongCode = session.pairingCode === '000000' ? '111111' : '000000';

    const t1 = await receiver.pairWithQrAndCode({
      qrRawOrPayload: session.qrString,
      pairingCode: wrongCode,
    });
    expect(t1.ok).toBe(false);

    const t2 = await receiver.pairWithQrAndCode({
      qrRawOrPayload: session.qrString,
      pairingCode: wrongCode,
    });
    expect(t2.ok).toBe(false);

    const t3 = await receiver.pairWithQrAndCode({
      qrRawOrPayload: session.qrString,
      pairingCode: wrongCode,
    });
    expect(t3.ok).toBe(false);
    if (!t3.ok) {
      expect(t3.error).toMatch(/verrouillée|3 fois/i);
    }

    // Même le bon code est maintenant bloqué car la session a atteint la limite
    const t4 = await receiver.pairWithQrAndCode({
      qrRawOrPayload: session.qrString,
      pairingCode: session.pairingCode,
    });
    expect(t4.ok).toBe(false);

    await sender.dispose();
    await receiver.dispose();
  });

  it('7. rejette un appareil inconnu ou non approuvé tentant de demander les données', async () => {
    const bus = createInMemoryDirectTransferBus();
    const shop = buildFixtureShop({
      boutiqueId: 'BTK-UNAUTH',
      boutiqueName: 'Boutique Sécurisée',
      productCount: 2,
      salesCount: 1,
    });

    const sender = new DirectTransferSenderController({
      transport: bus.createEndpointAdapter('sender', 'Ancien Tel'),
    });
    const session = await sender.prepareAndHostSession({ shop });

    const rogueAdapter = bus.createEndpointAdapter('receiver', 'Appareil Inconnu');
    const rejectionPromise = new Promise<string>((resolve) => {
      const off = rogueAdapter.onMessage((msg) => {
        if (msg.type === 'TRANSFER_REJECTED') {
          off();
          resolve(msg.reason);
        }
      });
    });

    await rogueAdapter.sendMessage({
      type: 'RECEIVER_READY_FOR_CHUNKS',
      sessionId: session.sessionId,
      receiverDeviceId: 'ROGUE-DEVICE-999',
    });

    const reason = await rejectionPromise;
    expect(reason).toMatch(/non autorisé/i);

    await rogueAdapter.close();
    await sender.dispose();
  });

  it('8. bloque le transfert avant écriture si espace de stockage insuffisant sur le nouveau téléphone', async () => {
    const bus = createInMemoryDirectTransferBus();
    const shop = buildFixtureShop({
      boutiqueId: 'BTK-STORAGE',
      boutiqueName: 'Boutique Lourde',
      productCount: 150,
      salesCount: 200,
    });

    const sender = new DirectTransferSenderController({
      transport: bus.createEndpointAdapter('sender', 'Ancien Tel'),
    });
    const receiver = new DirectTransferReceiverController({
      transport: bus.createEndpointAdapter('receiver', 'Tel Plein'),
      storageEstimator: async () => 50 * 1024, // seulement 50 Ko disponibles
    });

    const session = await sender.prepareAndHostSession({ shop });
    const paired = await receiver.pairWithQrAndCode({
      qrRawOrPayload: session.qrString,
      pairingCode: session.pairingCode,
    });

    expect(paired.ok).toBe(false);
    if (!paired.ok) {
      expect(paired.error).toMatch(/Espace de stockage insuffisant/i);
    }

    await sender.dispose();
    await receiver.dispose();
  });

  it('9. vérifie la compatibilité de version (avertissement version mineure vs blocage format futur incompatible)', () => {
    const compatibleNewerMinor = evaluateTransferCompatibility(
      {
        format: 'boutika-direct-transfer',
        protocol: 'boutika-direct-v1',
        formatVersion: 2,
        minCompatibleFormatVersion: 2,
        appVersion: '1.2.0',
      },
      '1.1.3',
    );
    expect(compatibleNewerMinor.compatible).toBe(true);
    expect(compatibleNewerMinor.warning).toBeTruthy();

    const incompatibleFuture = evaluateTransferCompatibility(
      {
        format: 'boutika-direct-transfer',
        protocol: 'boutika-direct-v1',
        formatVersion: 99,
        minCompatibleFormatVersion: 99,
        appVersion: '9.0.0',
      },
      '1.1.3',
    );
    expect(incompatibleFuture.compatible).toBe(false);
    expect(incompatibleFuture.error).toMatch(/Mettez à jour/i);
  });

  it('10. détecte et rejette un bloc ou snapshot altéré lors de la vérification d’intégrité', async () => {
    const shop = buildFixtureShop({
      boutiqueId: 'BTK-TAMPER',
      boutiqueName: 'Boutique Intègre',
      productCount: 5,
      salesCount: 5,
    });
    const envelope: BoutikaDirectTransferEnvelope = createCoherentShopSnapshot({ shop });

    const senderMat = await generateEphemeralKeyMaterial();
    const receiverMat = await generateEphemeralKeyMaterial();
    const keys = await deriveSessionKeysForPairing({
      sessionId: 'XFER-TAMPER',
      pairingCode: '123456',
      senderNonce: 'SN',
      receiverNonce: 'RN',
      senderDeviceId: 'S1',
      receiverDeviceId: 'R1',
      myMaterial: senderMat,
      peerPubB64: receiverMat.publicB64,
      senderPubB64: senderMat.publicB64,
      receiverPubB64: receiverMat.publicB64,
    });

    const chunks = await encryptTransferEnvelopeToChunks({
      envelope,
      sessionId: 'XFER-TAMPER',
      aesKeyBytes: keys.aesKeyBytes,
      chunkSizeBytes: 4 * 1024,
    });
    expect(chunks.length).toBeGreaterThan(1);

    // Altération d'un caractère dans le ciphertext du premier bloc
    const tampered = [...chunks];
    const orig = tampered[0].ciphertextB64;
    tampered[0] = {
      ...tampered[0],
      ciphertextB64: `${orig.slice(0, -2)}${orig.endsWith('AA') ? 'BB' : 'AA'}`,
    };

    const res = await decryptAndAssembleChunks({
      chunks: tampered,
      sessionId: 'XFER-TAMPER',
      aesKeyBytes: keys.aesKeyBytes,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toMatch(/corrompu|altérées|invalide/i);
    }
  });

  it('11. conserve les données Google utilisables hors ligne après transfert sans transférer les jetons et propose la reconnexion Google', async () => {
    const bus = createInMemoryDirectTransferBus();
    const receiverDb = createMemoryLocalDbDriver();
    const googleShop = buildFixtureShop({
      boutiqueId: 'BTK-GOOGLE-SRC',
      boutiqueName: 'Boutique Cloud Aminata',
      productCount: 8,
      salesCount: 12,
      accountMode: 'google',
    });

    const sender = new DirectTransferSenderController({
      transport: bus.createEndpointAdapter('sender', 'Ancien Android'),
    });
    const receiver = new DirectTransferReceiverController({
      transport: bus.createEndpointAdapter('receiver', 'Nouveau Android'),
      storageEstimator: async () => 50 * 1024 * 1024,
    });

    const session = await sender.prepareAndHostSession({ shop: googleShop });
    expect(session.envelope.originalAccountMode).toBe('google');
    expect(session.envelope.bundle.boutique.ownerUid).toBeUndefined();

    const paired = await receiver.pairWithQrAndCode({
      qrRawOrPayload: session.qrString,
      pairingCode: session.pairingCode,
    });
    expect(paired.ok).toBe(true);
    if (!paired.ok) return;
    expect(paired.detected.originalAccountMode).toBe('google');

    const recvPromise = receiver.receiveAndVerify();
    await sender.approveAndSendToReceiver();
    const res = await recvPromise;
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const persisted = await receiver.persistRestoredShop({
      envelope: res.envelope,
      driver: receiverDb,
    });
    expect(persisted.requiresGoogleReconnectOption).toBe(true);
    expect(persisted.shop.accountMode).toBe('local');
    expect(persisted.shop.products).toHaveLength(8);
    expect(persisted.shop.sales).toHaveLength(12);

    await sender.dispose();
    await receiver.dispose();
  });

  it('12. bascule automatiquement vers le point de connexion suivant si le premier canal échoue', async () => {
    const bus = createInMemoryDirectTransferBus();
    const shop = buildFixtureShop({
      boutiqueId: 'BTK-FALLBACK',
      boutiqueName: 'Boutique Multi-Canaux',
      productCount: 3,
      salesCount: 2,
    });

    const sender = new DirectTransferSenderController({
      transport: bus.createEndpointAdapter('sender', 'Ancien Tel'),
    });

    const baseReceiverAdapter = bus.createEndpointAdapter('receiver', 'Nouveau Tel');
    let connectAttempts = 0;
    const failingFirstEndpointAdapter = {
      ...baseReceiverAdapter,
      async connectToEndpoint(ep: { transport: string; label: string }) {
        connectAttempts += 1;
        if (ep.transport === 'wifi_p2p') {
          throw new Error('Wi-Fi Direct occupé');
        }
        return baseReceiverAdapter.connectToEndpoint(ep as never);
      },
    };

    const receiver = new DirectTransferReceiverController({
      transport: failingFirstEndpointAdapter,
      storageEstimator: async () => 50 * 1024 * 1024,
    });

    const session = await sender.prepareAndHostSession({ shop });
    const multiEndpointQr = {
      ...session.qrPayload,
      endpoints: [
        {
          transport: 'wifi_p2p' as const,
          label: 'Wi-Fi Direct',
          host: '192.168.49.1',
          port: 9999,
        },
        ...session.qrPayload.endpoints,
      ],
    };

    const paired = await receiver.pairWithQrAndCode({
      qrRawOrPayload: multiEndpointQr,
      pairingCode: session.pairingCode,
    });
    expect(paired.ok).toBe(true);
    expect(connectAttempts).toBe(2);

    await sender.dispose();
    await receiver.dispose();
  });

  it('13. bloque un second appareil tentant de remplacer le récepteur déjà approuvé', async () => {
    const bus = createInMemoryDirectTransferBus();
    const shop = buildFixtureShop({
      boutiqueId: 'BTK-HIJACK',
      boutiqueName: 'Boutique Protégée',
      productCount: 2,
      salesCount: 1,
    });

    const sender = new DirectTransferSenderController({
      transport: bus.createEndpointAdapter('sender', 'Ancien Tel'),
    });
    const legitimateReceiver = new DirectTransferReceiverController({
      transport: bus.createEndpointAdapter('receiver', 'Tel Légitime'),
      storageEstimator: async () => 50 * 1024 * 1024,
    });

    const session = await sender.prepareAndHostSession({ shop });
    const paired1 = await legitimateReceiver.pairWithQrAndCode({
      qrRawOrPayload: session.qrString,
      pairingCode: session.pairingCode,
    });
    expect(paired1.ok).toBe(true);

    const recvPromise = legitimateReceiver.receiveAndVerify();
    await sender.approveAndSendToReceiver();
    await recvPromise;

    const secondReceiver = new DirectTransferReceiverController({
      transport: bus.createEndpointAdapter('receiver', 'Second Tel'),
      storageEstimator: async () => 50 * 1024 * 1024,
    });
    const paired2 = await secondReceiver.pairWithQrAndCode({
      qrRawOrPayload: session.qrString,
      pairingCode: session.pairingCode,
    });
    expect(paired2.ok).toBe(false);
    if (!paired2.ok) {
      expect(paired2.error).toMatch(/déjà été autorisé/i);
    }

    await sender.dispose();
    await legitimateReceiver.dispose();
    await secondReceiver.dispose();
  });

  it('14. rejette les volumes de blocs hors limite, nettoie les URLs d’images dangereuses et valide le QR', () => {
    const assembler = new ResumableChunkAssembler('XFER-BOUNDS');
    const badChunk = assembler.acceptChunk({
      sessionId: 'XFER-BOUNDS',
      chunkIndex: 0,
      totalChunks: MAX_TRANSFER_CHUNKS + 1,
      ivB64: 'AA==',
      ciphertextB64: 'BB==',
      chunkSha256Hex: '0'.repeat(64),
    });
    expect(badChunk.accepted).toBe(false);

    const badQr = parseQrDiscoveryPayload(
      JSON.stringify({
        v: 1,
        protocol: 'boutika-direct-v1',
        sessionId: 'XFER-1',
        senderDeviceId: 'DEV-1',
        senderPubB64: '',
        senderNonce: 'NONCE',
        expiresAtMs: Date.now() + 60_000,
      }),
    );
    expect(badQr.ok).toBe(false);

    const shop = buildFixtureShop({
      boutiqueId: 'BTK-XSS-IMG',
      boutiqueName: 'Boutique Image Test',
      productCount: 1,
      salesCount: 0,
    });
    shop.products[0].imageUrl = 'javascript:alert(1)';
    const env = createCoherentShopSnapshot({ shop });
    const restored = envelopeToRestoredShopRecord({ envelope: env });
    expect(restored.shop.products[0].imageUrl).toBe('');
  });
});

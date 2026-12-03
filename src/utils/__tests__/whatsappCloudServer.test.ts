import { describe, expect, it, vi } from 'vitest';
import { createUidRateLimiter, type HttpResponseLike } from '../assistantSecurity';
import {
  createWhatsAppReportPostHandler,
  getWhatsAppCloudConfigFromEnv,
  validateWhatsAppReportPayload,
} from '../whatsappCloudServer';

function createMockResponse(): HttpResponseLike & { jsonBody: unknown } {
  return {
    statusCode: 200,
    headers: {},
    jsonBody: null,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    setHeader(name: string, value: string) {
      this.headers[name] = value;
    },
    json(payload: unknown) {
      this.jsonBody = payload;
    },
  };
}

const SAMPLE_PDF_BASE64 = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF').toString(
  'base64',
);

describe('whatsappCloudServer', () => {
  it('rejette les configurations incomplètes ou invalides', () => {
    expect(getWhatsAppCloudConfigFromEnv({})).toBeNull();
    expect(
      getWhatsAppCloudConfigFromEnv({
        WHATSAPP_CLOUD_ACCESS_TOKEN: 'MY_WHATSAPP_TOKEN',
        WHATSAPP_PHONE_NUMBER_ID: '1234567890',
      }),
    ).toBeNull();
    expect(
      getWhatsAppCloudConfigFromEnv({
        WHATSAPP_CLOUD_ACCESS_TOKEN: 'token-valide',
        WHATSAPP_PHONE_NUMBER_ID: 'abc',
      }),
    ).toBeNull();
    expect(
      getWhatsAppCloudConfigFromEnv({
        WHATSAPP_CLOUD_ACCESS_TOKEN: 'token-valide',
        WHATSAPP_PHONE_NUMBER_ID: '1234567890123',
        WHATSAPP_CLOUD_API_VERSION: 'v21.0',
      }),
    ).toEqual({
      accessToken: 'token-valide',
      phoneNumberId: '1234567890123',
      apiVersion: 'v21.0',
    });
  });

  it('valide le numéro burkinabè, le message et l’en-tête PDF base64', () => {
    const valid = validateWhatsAppReportPayload({
      boutiqueId: 'btq-1',
      recipientPhone: '70 12 34 56',
      message: 'Bilan du jour : 25 000 F CFA',
      pdfBase64: SAMPLE_PDF_BASE64,
      fileName: 'boutika-actions-2026-12-01.pdf',
    });
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.value.recipientPhone).toBe('22670123456');
      expect(valid.value.pdfBytes).not.toBeNull();
      expect(valid.value.fileName).toBe('boutika-actions-2026-12-01.pdf');
    }

    const badPhone = validateWhatsAppReportPayload({
      boutiqueId: 'btq-1',
      recipientPhone: '123',
      message: 'Test',
    });
    expect(badPhone.ok).toBe(false);

    const notPdf = validateWhatsAppReportPayload({
      boutiqueId: 'btq-1',
      recipientPhone: '70123456',
      message: 'Test',
      pdfBase64: Buffer.from('THIS IS NOT A PDF FILE CONTENT').toString('base64'),
    });
    expect(notPdf.ok).toBe(false);
  });

  it('refuse en 401 si le jeton Bearer Firebase est absent', async () => {
    const handler = createWhatsAppReportPostHandler({
      verifyIdToken: vi.fn(),
      rateLimiter: createUidRateLimiter({ maxRequests: 10, windowMs: 60_000 }),
      getWhatsAppConfig: () => null,
    });
    const res = createMockResponse();
    await handler(
      {
        headers: {},
        body: { boutiqueId: 'btq-1', recipientPhone: '70123456', message: 'Bilan' },
      },
      res,
    );
    expect(res.statusCode).toBe(401);
  });

  it('renvoie 503 WHATSAPP_CLOUD_NOT_CONFIGURED sans secrets serveur', async () => {
    const handler = createWhatsAppReportPostHandler({
      verifyIdToken: async () => ({
        uid: 'uid-1',
        email: 'shop@gmail.com',
        emailVerified: true,
      }),
      checkSubscription: async () => ({ allowed: true, status: 'Actif' }),
      rateLimiter: createUidRateLimiter({ maxRequests: 10, windowMs: 60_000 }),
      getWhatsAppConfig: () => null,
    });
    const res = createMockResponse();
    await handler(
      {
        headers: { authorization: 'Bearer valid-token' },
        body: { boutiqueId: 'btq-1', recipientPhone: '70123456', message: 'Bilan du jour' },
      },
      res,
    );
    expect(res.statusCode).toBe(503);
    expect((res.jsonBody as { code?: string }).code).toBe('WHATSAPP_CLOUD_NOT_CONFIGURED');
  });

  it('envoie silencieusement texte + PDF vers Meta Graph API et ne divulgue jamais le token', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ messages: [{ id: 'wamid.txt.1' }] }), { status: 200 }),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'media.pdf.1' }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ messages: [{ id: 'wamid.doc.1' }] }), { status: 200 }),
      );

    const handler = createWhatsAppReportPostHandler({
      verifyIdToken: async () => ({
        uid: 'uid-1',
        email: 'shop@gmail.com',
        emailVerified: true,
      }),
      checkSubscription: async () => ({ allowed: true, status: 'Actif' }),
      rateLimiter: createUidRateLimiter({ maxRequests: 10, windowMs: 60_000 }),
      getWhatsAppConfig: () => ({
        accessToken: 'SECRET_WA_TOKEN_NEVER_EXPOSED',
        phoneNumberId: '987654321098',
        apiVersion: 'v21.0',
      }),
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const res = createMockResponse();
    await handler(
      {
        headers: { authorization: 'Bearer valid-token' },
        body: {
          boutiqueId: 'btq-1',
          recipientPhone: '+226 70 12 34 56',
          message: 'Rapport quotidien test',
          pdfBase64: SAMPLE_PDF_BASE64,
          fileName: 'boutika-actions-2026-12-01.pdf',
        },
      },
      res,
    );

    expect(res.statusCode).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(res.jsonBody)).not.toContain('SECRET_WA_TOKEN_NEVER_EXPOSED');
    expect(res.jsonBody).toEqual({
      ok: true,
      recipientPhone: '22670123456',
      textMessageId: 'wamid.txt.1',
      documentMessageId: 'wamid.doc.1',
      pdfSent: true,
    });
  });

  it('bloque en 403 si le checkSubscription refuse la boutique', async () => {
    const handler = createWhatsAppReportPostHandler({
      verifyIdToken: async () => ({
        uid: 'uid-2',
        email: 'other@gmail.com',
        emailVerified: true,
      }),
      checkSubscription: async () => ({
        allowed: false,
        statusCode: 403,
        code: 'BOUTIQUE_OWNERSHIP_DENIED',
        error: 'Accès refusé.',
      }),
      rateLimiter: createUidRateLimiter({ maxRequests: 10, windowMs: 60_000 }),
      getWhatsAppConfig: () => ({
        accessToken: 'token',
        phoneNumberId: '1234567890',
        apiVersion: 'v21.0',
      }),
    });

    const res = createMockResponse();
    await handler(
      {
        headers: { authorization: 'Bearer valid-token' },
        body: { boutiqueId: 'btq-1', recipientPhone: '70123456', message: 'Test' },
      },
      res,
    );
    expect(res.statusCode).toBe(403);
  });
});

import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  buildAllowedOrigins,
  createAssistantPostHandler,
  createUidRateLimiter,
  DEFAULT_MAX_BODY_BYTES,
  isActiveSubscriptionStatus,
  isOriginAllowedExact,
  verifyBoutiqueFromFirestoreRest,
} from './src/utils/assistantSecurity.ts';

const PORT = Number(process.env.PORT) || 3000;
const MODEL_NAME = 'gemini-4-hydrogen';

interface FirebaseAppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

function loadFirebaseAppletConfig(): { projectId: string; firestoreDatabaseId: string } | null {
  try {
    const configPath = path.resolve(import.meta.dirname, 'firebase-applet-config.json');
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as FirebaseAppletConfig;
    const projectId = typeof parsed.projectId === 'string' ? parsed.projectId.trim() : '';
    const firestoreDatabaseId =
      typeof parsed.firestoreDatabaseId === 'string' && parsed.firestoreDatabaseId.trim()
        ? parsed.firestoreDatabaseId.trim()
        : '(default)';
    if (!projectId || projectId === 'remixed-project-id') {
      return null;
    }
    return { projectId, firestoreDatabaseId };
  } catch {
    return null;
  }
}

let cachedAuth: Auth | null = null;

function getFirebaseAdminAuth(): Auth | null {
  if (cachedAuth) return cachedAuth;
  const cfg = loadFirebaseAppletConfig();
  if (!cfg) return null;
  const app = getApps().length ? getApp() : initializeApp({ projectId: cfg.projectId });
  cachedAuth = getAuth(app);
  return cachedAuth;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function createApiCorsMiddleware(allowedOrigins: Set<string>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const origin = req.headers.origin;
    if (typeof origin === 'string') {
      if (!isOriginAllowedExact(origin, allowedOrigins, req.headers.host)) {
        res.status(403).json({
          ok: false,
          error: 'Origine non autorisée.',
        });
        return;
      }
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  };
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');

  const allowedOrigins = buildAllowedOrigins({
    APP_URL: process.env.APP_URL,
    SHARED_APP_URL: process.env.SHARED_APP_URL,
    ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS,
  });

  app.use('/api', createApiCorsMiddleware(allowedOrigins));
  app.use('/api', express.json({ limit: DEFAULT_MAX_BODY_BYTES }));
  app.use('/api', (err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (
      typeof err === 'object' &&
      err !== null &&
      'type' in err &&
      (err as { type?: string }).type === 'entity.too.large'
    ) {
      res.status(413).json({
        ok: false,
        code: 'PAYLOAD_TOO_LARGE',
        error: 'Requête trop volumineuse pour l’assistant IA en ligne.',
      });
      return;
    }
    next(err);
  });

  const rateLimiter = createUidRateLimiter({
    maxRequests: 15,
    windowMs: 60 * 1000,
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    const aiConfigured = Boolean(getGeminiClient());
    const authConfigured = Boolean(getFirebaseAdminAuth());
    res.json({
      ok: true,
      aiConfigured,
      authConfigured,
      model: MODEL_NAME,
    });
  });

  const assistantHandler = createAssistantPostHandler({
    verifyIdToken: async (token: string) => {
      const adminAuth = getFirebaseAdminAuth();
      if (!adminAuth) {
        throw new Error('Firebase Auth non configuré côté serveur.');
      }
      const decoded = await adminAuth.verifyIdToken(token);
      return {
        uid: decoded.uid,
        email: typeof decoded.email === 'string' ? decoded.email : undefined,
        emailVerified: decoded.email_verified === true,
      };
    },
    checkSubscription: async ({ uid, email, boutiqueId, idToken }) => {
      const cfg = loadFirebaseAppletConfig();
      if (!cfg) {
        return {
          allowed: false,
          statusCode: 503,
          code: 'FIREBASE_CONFIG_MISSING',
          error: 'Configuration Firebase absente côté serveur.',
        };
      }
      return verifyBoutiqueFromFirestoreRest({
        projectId: cfg.projectId,
        firestoreDatabaseId: cfg.firestoreDatabaseId,
        boutiqueId,
        idToken,
        uid,
        email,
      });
    },
    rateLimiter,
    isAiConfigured: () => Boolean(getGeminiClient()),
    generateReply: async ({ query, systemInstruction, history, snapshot }) => {
      if (!isActiveSubscriptionStatus(snapshot.subscription.status)) {
        throw new Error(
          `Abonnement ${String(snapshot.subscription.status).toLowerCase()} : renouvelez votre formule pour utiliser l’IA en ligne.`,
        );
      }
      const ai = getGeminiClient();
      if (!ai) {
        throw new Error('Clé serveur GEMINI_API_KEY absente ou non configurée.');
      }
      const contents = [
        ...history.map((turn) => ({
          role: turn.sender === 'merchant' ? 'user' : 'model',
          parts: [{ text: turn.text }],
        })),
        {
          role: 'user',
          parts: [{ text: query }],
        },
      ];

      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents,
        config: {
          systemInstruction,
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.LOW,
          },
        },
      });

      const text = typeof response.text === 'string' ? response.text.trim() : '';
      const rawUsage = response.usageMetadata;
      const usageMetadata = rawUsage
        ? {
            promptTokens: rawUsage.promptTokenCount ?? 0,
            outputTokens: rawUsage.candidatesTokenCount ?? 0,
            totalTokens: rawUsage.totalTokenCount ?? 0,
          }
        : undefined;

      return {
        text,
        model: MODEL_NAME,
        usageMetadata,
      };
    },
    onUsageLogged: ({ boutiqueId, model, usage }) => {
      if (usage) {
        console.info(
          `[assistant] boutique=${boutiqueId} model=${model} tokens=${usage.totalTokens} (in=${usage.promptTokens}, out=${usage.outputTokens})`,
        );
      }
    },
  });

  app.post('/api/assistant', async (req: Request, res: Response) => {
    const adapterRes = {
      statusCode: 200,
      headers: {} as Record<string, string>,
      status(code: number) {
        res.status(code);
        return adapterRes;
      },
      setHeader(name: string, value: string) {
        res.setHeader(name, value);
      },
      json(payload: unknown) {
        res.json(payload);
      },
    };

    await assistantHandler(
      {
        headers: req.headers,
        body: req.body,
      },
      adapterRes,
    );
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    process.env.DISABLE_HMR = 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        watch: null,
        ws: {
          server: httpServer,
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(import.meta.dirname, 'dist');
    const indexPath = path.resolve(distDir, 'index.html');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build introuvable. Lancez npm run build.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`BOUTIKA AI server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();

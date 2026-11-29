import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import {
  buildShopAssistantContext,
  validateAssistantPayload,
} from './src/utils/assistantContext.ts';

const PORT = Number(process.env.PORT) || 3000;
const MODEL_NAME = 'gemini-4-hydrogen';

function isAllowedOrigin(origin: string): boolean {
  if (
    origin === 'capacitor://localhost' ||
    origin === 'https://localhost' ||
    origin === 'http://localhost' ||
    origin.startsWith('http://localhost:') ||
    origin.startsWith('http://127.0.0.1:')
  ) {
    return true;
  }
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl && origin.startsWith(appUrl)) {
    return true;
  }
  return origin.endsWith('.run.app') || origin.endsWith('.web.app');
}

function apiCorsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && isAllowedOrigin(origin)) {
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

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use('/api', apiCorsMiddleware);
  app.use('/api', express.json({ limit: '2mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    const aiConfigured = Boolean(getGeminiClient());
    res.json({
      ok: true,
      aiConfigured,
      model: MODEL_NAME,
    });
  });

  app.post('/api/assistant', async (req: Request, res: Response) => {
    const validated = validateAssistantPayload(req.body);
    if (validated.ok === false) {
      res.status(400).json({ ok: false, error: validated.error });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        ok: false,
        error:
          'Clé serveur GEMINI_API_KEY absente ou non configurée. Configurez GEMINI_API_KEY côté serveur pour activer l’IA en ligne illimitée.',
      });
      return;
    }

    const { query, snapshot, history } = validated.value;
    const shopContext = buildShopAssistantContext(snapshot);

    const systemInstruction = [
      `Tu es BOUTIKA AI, l'assistant commercial personnel de la boutique "${snapshot.boutique.name}" (ID ${snapshot.boutique.id}).`,
      `Tu es connecté à l'ensemble des données temps réel de CETTE boutique uniquement (catalogue, stock, ventes, crédits clients, commandes, dépenses, fournisseurs, mémoire métier, abonnement).`,
      `RÈGLES STRICTES :`,
      `1. Réponds en français clair, direct et utile pour un commerçant (phrases courtes, listes structurées, montants en F CFA).`,
      `2. N'invente JAMAIS un chiffre, un produit, un client, une dette ou une vente qui ne figure pas dans le contexte ci-dessous. Si une information manque ou vaut 0, dis-le clairement.`,
      `3. Isolation absolue : tu ne connais et ne mentionnes jamais d'autres boutiques.`,
      `4. Donne des recommandations concrètes et actionnables quand la question porte sur l'analyse, la stratégie commerciale, le réapprovisionnement ou le recouvrement des crédits clients.`,
      ``,
      shopContext,
    ].join('\n');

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

    try {
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents,
        config: {
          systemInstruction,
        },
      });
      const text = typeof response.text === 'string' ? response.text.trim() : '';
      if (!text) {
        res.status(502).json({
          ok: false,
          error: 'Le modèle IA a renvoyé une réponse vide.',
        });
        return;
      }
      res.json({
        ok: true,
        text,
        model: MODEL_NAME,
        sources: [
          `IA en ligne · ${snapshot.boutique.name}`,
          `Produits (${snapshot.products.length})`,
          `Ventes (${snapshot.sales.length})`,
          `Clients (${snapshot.clients.length})`,
        ],
      });
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Erreur lors de la génération IA côté serveur.';
      res.status(502).json({
        ok: false,
        error: `Service IA temporairement indisponible : ${message}`,
      });
    }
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

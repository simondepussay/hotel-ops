import { app } from '@azure/functions';
import { alarm } from './alarm.js';

export class HttpError extends Error {
  constructor(status, code, extra) {
    super(code);
    this.status = status;
    this.code = code;
    this.extra = extra; // détails renvoyés avec l'erreur (ex. colonnes manquantes d'un CSV)
  }
}

// Toutes les routes enregistrées : les tests les appellent sans lancer Azure Functions (api/test/).
export const routes = [];

// Enregistre une route HTTP avec gestion d'erreurs commune.
export function route(name, methods, path, handler) {
  const options = {
    methods,
    route: path,
    authLevel: 'anonymous',
    handler: async (request, context) => {
      // Les routes passent `context.log` seul (« { log: context.log } ») : sans ce bind, l'appeler
      // plante (champ privé d'Azure Functions), et une simple panne de traduction devenait une erreur 500.
      context.log = context.log.bind(context);
      try {
        const body = ['POST', 'PATCH', 'PUT'].includes(request.method)
          ? await request.json().catch(() => ({}))
          : {};
        const result = await handler({ request, context, body, params: request.params });
        // `raw` : réponse déjà prête (ex. une photo), renvoyée telle quelle.
        if (result?.raw) return result.raw;
        return { status: 200, jsonBody: result ?? { ok: true } };
      } catch (e) {
        if (e instanceof HttpError) return { status: e.status, jsonBody: { error: e.code, ...(e.extra || {}) } };
        context.error(e);
        await alarm(name, e);
        return { status: 500, jsonBody: { error: 'server_error' } };
      }
    },
  };
  routes.push({ name, ...options });
  app.http(name, options);
}

export function need(value, code = 'bad_request') {
  if (value === undefined || value === null || value === '') throw new HttpError(400, code);
  return value;
}

export function str(v, max = 500) {
  return String(v ?? '').trim().slice(0, max);
}

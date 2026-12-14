import {digest,headers} from './worker.mjs';

// Begrenzt die öffentlichen Formulare je Absender und Stunde.
// Gespeichert wird nur ein Hash aus Formular, IP-Adresse und Zeitfenster; Einträge verfallen nach zwei Stunden.
const hour = 3600000;
const publicLimits = {
  '/api/requests': 10,
  '/api/status/revise': 20,
  '/api/defect-report': 10,
  '/api/defect-observation': 30,
  '/api/checklist-run': 30,
  '/api/checklist-refill': 60
};
// Ohne erkennbare IP-Adresse teilen sich alle Absender einen gemeinsamen, entsprechend größeren Topf.
const sharedFactor = 10;

function clientAddress(request) {
  const direct = request.headers.get('CF-Connecting-IP');
  if (direct) return direct.trim();
  const forwarded = request.headers.get('X-Forwarded-For');
  return forwarded ? forwarded.split(',')[0].trim() : '';
}

async function rateLimited(db, request, path, now = Date.now()) {
  const perHour = publicLimits[path];
  if (!perHour) return null;
  const address = clientAddress(request);
  const limit = address ? perHour : perHour * sharedFactor;
  const window = Math.floor(now / hour);
  const bucket = await digest('rate:' + path + ':' + (address || 'shared') + ':' + window);
  const [, counted] = await db.batch([
    db.prepare('DELETE FROM rate_limits WHERE expires<?').bind(now),
    db.prepare('INSERT INTO rate_limits(bucket,count,expires) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=count+1 RETURNING count')
      .bind(bucket, (window + 2) * hour)
  ]);
  if (counted.results[0].count <= limit) return null;
  const retryAfter = Math.max(60, Math.ceil(((window + 1) * hour - now) / 1000));
  return Response.json({error: 'Zu viele Meldungen in kurzer Zeit. Bitte versuche es später erneut.'},
    {status: 429, headers: {...headers, 'Retry-After': String(retryAfter)}});
}

export {publicLimits, sharedFactor, clientAddress, rateLimited};

// Crée api/local.settings.json (ignoré par git) avec un secret aléatoire et des clés VAPID
// (notifications push), propres à cette machine.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes, createECDH } from 'node:crypto';

const target = new URL('../api/local.settings.json', import.meta.url);
if (existsSync(target)) {
  console.log('api/local.settings.json existe déjà');
} else {
  const example = JSON.parse(readFileSync(new URL('../api/local.settings.example.json', import.meta.url)));
  example.Values.AUTH_SECRET = randomBytes(32).toString('hex');
  // Clés VAPID : une paire P-256, encodée en base64url comme l'attend Web Push.
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  example.Values.VAPID_PUBLIC_KEY = ecdh.getPublicKey().toString('base64url');
  const priv = ecdh.getPrivateKey(); // peut faire moins de 32 octets (zéros de tête retirés)
  example.Values.VAPID_PRIVATE_KEY = Buffer.concat([Buffer.alloc(32 - priv.length), priv]).toString('base64url');
  writeFileSync(target, JSON.stringify(example, null, 2) + '\n');
  console.log('api/local.settings.json créé');
}

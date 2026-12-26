// Photos (objets trouvés) dans Azure Blob Storage, sur le même compte de stockage que les tables
// (même chaîne de connexion ; Azurite en local). Conteneur privé : les photos passent par l'API,
// qui vérifie les droits, jamais par une adresse publique.
import { BlobServiceClient } from '@azure/storage-blob';
import { HttpError } from './http.js';

const conn = process.env.TABLES_CONNECTION || 'UseDevelopmentStorage=true';
const CONTAINER = 'photos';
const MAX_BYTES = 2 * 1024 * 1024; // l'app réduit déjà la photo (≈ 200 Ko) ; ceci est une limite de sécurité
let ready = null;

function container() {
  const c = BlobServiceClient.fromConnectionString(conn).getContainerClient(CONTAINER);
  ready ??= c.createIfNotExists().catch((e) => {
    ready = null;
    throw e;
  });
  return ready.then(() => c);
}

// Type réel du fichier, lu dans ses premiers octets (on ne se fie pas à ce que dit le navigateur).
function sniff(buf) {
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  return null;
}

/** Enregistre une photo reçue en « data URL » (data:image/jpeg;base64,…). Renvoie son nom. */
export async function savePhoto(name, dataUrl) {
  const m = /^data:image\/[a-z]+;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw new HttpError(400, 'bad_photo');
  const buf = Buffer.from(m[1], 'base64');
  if (!buf.length || buf.length > MAX_BYTES) throw new HttpError(400, 'photo_too_big');
  const type = sniff(buf);
  if (!type) throw new HttpError(400, 'bad_photo');
  const c = await container();
  await c.getBlockBlobClient(name).uploadData(buf, { blobHTTPHeaders: { blobContentType: type } });
  return name;
}

export async function readPhoto(name) {
  const c = await container();
  try {
    const buf = await c.getBlockBlobClient(name).downloadToBuffer();
    return { buf, type: sniff(buf) || 'application/octet-stream' };
  } catch (e) {
    if (e.statusCode === 404) throw new HttpError(404, 'not_found');
    throw e;
  }
}

export async function deletePhoto(name) {
  if (!name) return;
  const c = await container();
  await c.getBlockBlobClient(name).deleteIfExists();
}

/** Efface toutes les photos dont le nom commence par `prefix` (ex. celles d'un séjour, au départ). */
export async function deletePrefix(prefix) {
  if (!prefix) return 0;
  const c = await container();
  let n = 0;
  for await (const b of c.listBlobsFlat({ prefix })) {
    await c.getBlockBlobClient(b.name).deleteIfExists();
    n++;
  }
  return n;
}

/** Copie une photo sous un autre nom (ex. la photo d'une demande reprise dans une panne). */
export async function copyPhoto(from, to) {
  const { buf, type } = await readPhoto(from);
  const c = await container();
  await c.getBlockBlobClient(to).uploadData(buf, { blobHTTPHeaders: { blobContentType: type } });
  return to;
}

// Photos d'un séjour (chat et demandes du client) : effacées au départ, comme le chat (APPI).
export const stayPhotoPrefix = (hotelId, stayId) => `${hotelId}/stay/${stayId}/`;

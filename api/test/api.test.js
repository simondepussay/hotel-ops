// Ce qui ne doit jamais casser dans un vrai hôtel : le code séjour, les demandes, le chat,
// les droits de chacun, et l'effacement des données au départ du client.
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { start, call, ok, hotel, checkin, PHOTO } from './helpers.js';

let stop, a, b; // deux hôtels sans aucun lien
before(async () => {
  stop = await start();
  a = await hotel();
  b = await hotel();
});
after(() => stop?.());

const refused = async (status, ...args) => {
  const res = await call(...args);
  assert.equal(res.status, status, `${args[0]} ${args[1]} : ${res.status} ${JSON.stringify(res.body)} au lieu de ${status}`);
  return res.body;
};

describe('comptes', () => {
  test('un mauvais mot de passe est refusé', () => refused(401, 'POST', 'auth/login', { body: { username: `${a.prefix}.dir`, password: 'non' } }));

  test('un jeton modifié ne marche pas', () => refused(401, 'GET', 'auth/me', { as: a.director.slice(0, -2) + 'xx' }));

  test('changer le mot de passe déconnecte l’employé partout', async () => {
    const h = await hotel();
    await ok('GET', 'auth/me', { as: h.front });
    await ok('PATCH', `hotels/${h.id}/staff/${h.prefix}.front`, { as: h.director, body: { password: 'nouveau-mot-de-passe' } });
    await refused(401, 'GET', 'auth/me', { as: h.front });
  });

  test('un compte supprimé est coupé tout de suite', async () => {
    const h = await hotel();
    await ok('DELETE', `hotels/${h.id}/staff/${h.prefix}.manager`, { as: h.director });
    await refused(401, 'GET', `hotels/${h.id}`, { as: h.manager });
  });
});

describe('code séjour', () => {
  test('sans code, le client ne voit que le nom de l’hôtel et le numéro de chambre', async () => {
    const page = await ok('GET', `r/${a.room.code}`);
    assert.equal(page.view, 'guest');
    assert.deepEqual(Object.keys(page.room).sort(), ['number', 'occupied']);
    assert.ok(!JSON.stringify(page).includes(a.pin));
  });

  test('cinq codes faux bloquent la chambre, même avec le bon code ensuite', async () => {
    const h = await hotel();
    const wrong = h.pin === '0000' ? '1111' : '0000';
    for (let i = 0; i < 5; i++) await refused(401, 'POST', `r/${h.room.code}/join`, { body: { pin: wrong } });
    await refused(429, 'POST', `r/${h.room.code}/join`, { body: { pin: h.pin } });
  });

  test('une chambre libre refuse tout code', () => refused(409, 'POST', `r/${a.other.code}/join`, { body: { pin: '' } }));

  test('le ménage ne voit pas le code séjour, la réception oui', async () => {
    const see = async (as) => (await ok('GET', `hotels/${a.id}`, { as })).rooms.find((r) => r.id === a.room.id).stayPin;
    assert.equal(await see(a.housekeeping), null);
    assert.equal(await see(a.front), a.pin);
  });
});

describe('demandes et chat', () => {
  test('une demande du client arrive à la réception et peut être traitée', async () => {
    const { request } = await ok('POST', `r/${a.room.code}/requests`, { guest: a.guest, body: { kind: 'towels', text: '2 towels', lang: 'en' } });
    const seen = (await ok('GET', `hotels/${a.id}/requests`, { as: a.housekeeping })).requests.find((r) => r.id === request.id);
    assert.equal(seen.roomNumber, '101');
    assert.equal(seen.status, 'open');
    await ok('PATCH', `hotels/${a.id}/requests/${request.id}`, { as: a.front, body: { status: 'done' } });
    const mine = (await ok('GET', `r/${a.room.code}/requests`, { guest: a.guest })).requests.find((r) => r.id === request.id);
    assert.equal(mine.status, 'done');
  });

  test('sans traduction disponible, le message passe quand même', async () => {
    await ok('POST', `r/${a.room.code}/messages`, { guest: a.guest, body: { text: 'Hello!', lang: 'en' } });
    const unread = (await ok('GET', `hotels/${a.id}`, { as: a.front })).rooms.find((r) => r.id === a.room.id).chatUnread;
    assert.equal(unread, 1);
    const { messages } = await ok('GET', `r/${a.room.code}/messages`, { as: a.front });
    assert.equal(messages.at(-1).text, 'Hello!');
    await ok('POST', `r/${a.room.code}/messages`, { as: a.front, body: { text: 'こんにちは' } });
    assert.equal((await ok('GET', `r/${a.room.code}/messages`, { guest: a.guest })).messages.at(-1).text, 'こんにちは');
  });

  test('un faux fichier image est refusé', async () => {
    const photo = 'data:image/png;base64,' + Buffer.from('<script>').toString('base64');
    await refused(400, 'POST', `r/${a.room.code}/messages`, { guest: a.guest, body: { photo } });
  });

  test('le client d’une chambre ne peut rien lire dans une autre', async () => {
    for (const path of ['requests', 'messages', 'bill', 'info', 'products']) await refused(401, 'GET', `r/${b.room.code}/${path}`, { guest: a.guest });
  });
});

describe('départ du client', () => {
  test('le chat, les photos et l’accès sont effacés ; la chambre repasse à faire', async () => {
    const h = await hotel();
    const url = `r/${h.room.code}`;
    const { message } = await ok('POST', `${url}/messages`, { guest: h.guest, body: { text: 'Bye', photo: PHOTO, lang: 'en' } });
    const { request } = await ok('POST', `${url}/requests`, { guest: h.guest, body: { kind: 'problem', text: 'Broken', photo: PHOTO, lang: 'en' } });
    assert.equal((await call('GET', `${url}/messages/${message.id}/photo`, { as: h.front })).status, 200);
    assert.equal((await call('GET', `hotels/${h.id}/requests/${request.id}/photo`, { as: h.front })).status, 200);

    // On regarde directement dans la base : l'API ne montre de toute façon jamais un séjour fini.
    const { get, list } = await import('../src/lib/db.js');
    const { readPhoto } = await import('../src/lib/photos.js');
    const { stayId } = await get('rooms', h.id, h.room.id);
    const saved = await list('messages', stayId);
    assert.equal(saved.length, 1);

    const { room } = await ok('POST', `${url}/checkout`, { as: h.front });
    assert.equal(room.occupied, false);
    assert.equal(room.status, 'todo');
    assert.deepEqual(await list('messages', stayId), []);
    await assert.rejects(readPhoto(saved[0].photo));
    await refused(401, 'GET', `${url}/messages`, { guest: h.guest });
    await refused(401, 'GET', `${url}/requests`, { guest: h.guest });
    await refused(404, 'GET', `hotels/${h.id}/requests/${request.id}/photo`, { as: h.front });

    // Le client suivant, même chambre, ne voit rien du précédent.
    const next = await checkin(h.room, h.front);
    assert.deepEqual((await ok('GET', `${url}/messages`, { guest: next.guest })).messages, []);
    assert.deepEqual((await ok('GET', `${url}/requests`, { guest: next.guest })).requests, []);
    await refused(401, 'GET', `${url}/messages`, { guest: h.guest });
  });
});

describe('droits', () => {
  // Chaque route réservée au staff, avec le métier le plus bas qui y a droit.
  const RIGHTS = {
    front: [['POST', (h) => `r/${h.room.code}/checkin`], ['POST', (h) => `r/${h.room.code}/checkout`], ['GET', (h) => `r/${h.room.code}/messages`], ['GET', (h) => `hotels/${h.id}/bookings`], ['PUT', (h) => `hotels/${h.id}/alert`], ['POST', (h) => `hotels/${h.id}/arrivals/import`]],
    manager: [['GET', (h) => `hotels/${h.id}/stats`], ['GET', (h) => `hotels/${h.id}/requests-stats`], ['GET', (h) => `hotels/${h.id}/requests-export`], ['GET', (h) => `hotels/${h.id}/surveys`], ['POST', (h) => `hotels/${h.id}/info`], ['POST', (h) => `hotels/${h.id}/products`], ['PUT', (h) => `hotels/${h.id}/map`]],
    director: [['PATCH', (h) => `hotels/${h.id}`], ['POST', (h) => `hotels/${h.id}/rooms`], ['POST', (h) => `hotels/${h.id}/staff`], ['DELETE', (h) => `hotels/${h.id}/rooms/x`], ['DELETE', (h) => `hotels/${h.id}/staff/x`]],
  };
  const LOWER = { front: ['housekeeping'], manager: ['housekeeping', 'front'], director: ['housekeeping', 'front', 'manager'] };
  for (const [needs, list] of Object.entries(RIGHTS)) {
    test(`ce qui demande « ${needs} » est refusé aux autres métiers`, async () => {
      for (const [method, path] of list) for (const job of LOWER[needs]) await refused(403, method, path(a), { as: a[job], body: {} });
    });
  }

  test('aucune route d’hôtel ne répond sans connexion, ni avec un jeton client', async () => {
    const { routes } = await import('../src/lib/http.js');
    for (const r of routes.filter((x) => x.route.startsWith('hotels'))) {
      const path = r.route.replace('{hotelId}', a.id).replace(/\{\w+\}/g, 'x');
      for (const method of r.methods) {
        await refused(401, method, path, { body: {} });
        await refused(401, method, path, { guest: a.guest, body: {} });
      }
    }
  });

  test('aucune route d’un hôtel ne répond au director d’un autre', async () => {
    const { routes } = await import('../src/lib/http.js');
    for (const r of routes.filter((x) => x.route.startsWith('hotels/{hotelId}'))) {
      const path = r.route.replace('{hotelId}', a.id).replace(/\{\w+\}/g, 'x');
      for (const method of r.methods) await refused(403, method, path, { as: b.director, body: {} });
    }
  });
});

describe('ménage et réservations', () => {
  test('avec le contrôle, une chambre faite attend l’accord de la réception', async () => {
    const h = await hotel();
    const url = `r/${h.other.code}`;
    await ok('PATCH', `hotels/${h.id}`, { as: h.director, body: { inspection: true } });
    assert.equal((await ok('POST', `${url}/status`, { as: h.housekeeping, body: { status: 'done' } })).room.inspection, 'pending');
    await refused(403, 'POST', `${url}/inspect`, { as: h.housekeeping, body: { result: 'ok' } });
    await refused(400, 'POST', `${url}/inspect`, { as: h.front, body: { result: 'redo' } });
    assert.equal((await ok('POST', `${url}/inspect`, { as: h.front, body: { result: 'redo', text: '浴室' } })).room.status, 'todo');
  });

  test('deux clients ne peuvent pas prendre le même créneau, même au même instant', async () => {
    const h = await hotel();
    await ok('PATCH', `hotels/${h.id}`, { as: h.director, body: { features: ['bookings'] } });
    const { facility } = await ok('POST', `hotels/${h.id}/facilities`, {
      as: h.manager,
      body: { name: '貸切風呂', from: '10:00', to: '20:00', slotMin: 30, capacity: 1 },
    });
    const second = await checkin(h.other, h.front);
    const { days } = await ok('GET', `r/${h.room.code}/bookings`, { guest: h.guest });
    const date = days.at(-1).date; // demain : le créneau est toujours à venir
    const body = { facilityId: facility.id, date, start: '12:00' };
    const both = await Promise.all([
      call('POST', `r/${h.room.code}/bookings`, { guest: h.guest, body }),
      call('POST', `r/${h.other.code}/bookings`, { guest: second.guest, body }),
    ]);
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  });
});

describe('fonctions au choix', () => {
  test('un nouvel hôtel commence en simple ; éteindre cache sans rien effacer', async () => {
    const h = await hotel();
    const url = `r/${h.room.code}`;
    const set = (features) => ok('PATCH', `hotels/${h.id}`, { as: h.director, body: { features } });
    assert.deepEqual((await ok('GET', `hotels/${h.id}`, { as: h.front })).hotel.features, []);
    const { product } = await ok('POST', `hotels/${h.id}/products`, { as: h.manager, body: { name: 'ビール', price: 600 } });
    assert.deepEqual((await ok('GET', `${url}/products`, { guest: h.guest })).products, []);
    await refused(409, 'POST', `${url}/orders`, { guest: h.guest, body: { items: [{ id: product.id, qty: 1 }] } });
    assert.deepEqual((await set(['shop', 'game', 'inconnu'])).hotel.features, ['shop', 'game']);
    assert.equal((await ok('GET', `${url}/products`, { guest: h.guest })).products.length, 1);
    assert.equal((await ok('GET', url)).hotel.game, true);
    await set([]);
    assert.deepEqual((await ok('GET', `${url}/products`, { guest: h.guest })).products, []);
    await set(['shop']);
    assert.equal((await ok('GET', `${url}/products`, { guest: h.guest })).products.length, 1);
  });

  test('un hôtel créé avant ce réglage garde toutes ses fonctions', async () => {
    const h = await hotel();
    const { get, put } = await import('../src/lib/db.js');
    const { FEATURES } = await import('../src/lib/features.js');
    const { features, ...old } = await get('hotels', 'hotel', h.id);
    await put('hotels', old);
    assert.deepEqual((await ok('GET', `hotels/${h.id}`, { as: h.front })).hotel.features, FEATURES);
  });

  test('sans la fonction IA, aucune réponse automatique même si elle était réglée', async () => {
    const { readAi } = await import('../src/lib/ai.js');
    const ai = JSON.stringify({ mode: 'auto' });
    assert.equal(readAi({ ai }).mode, 'auto');
    assert.equal(readAi({ ai, features: '[]' }).mode, 'off');
  });
});

describe('démo en ligne', () => {
  const KEY = 'demo/cle-de-demo-pour-les-tests';
  test('une mauvaise clé ne crée rien', () => refused(404, 'POST', 'demo/autre'));

  test('chaque visite a son hôtel, limité et effaçable', async () => {
    const { get, list, merge } = await import('../src/lib/db.js');
    const { deleteDemo } = await import('../src/functions/demo.js');
    const { DEMO_WRITES } = await import('../src/lib/demo.js');
    const one = await ok('POST', KEY);
    const two = await ok('POST', KEY);
    await refused(403, 'GET', `hotels/${one.hotelId}`, { as: two.token });
    await refused(403, 'GET', `hotels/${a.id}`, { as: one.token });
    await refused(403, 'POST', 'hotels', { as: one.token, body: { name: 'x' } });

    const url = `r/${one.guest.code}`;
    const { token } = await ok('POST', `${url}/join`, { body: { pin: one.guest.pin, lang: 'en' } });
    await ok('POST', `${url}/messages`, { guest: token, body: { text: 'Hi', photo: PHOTO, lang: 'en' } });
    assert.equal((await ok('GET', `${url}/messages`, { as: one.token })).messages.length, 1);

    await merge('hotels', { partitionKey: 'hotel', rowKey: one.hotelId, writes: DEMO_WRITES });
    await refused(429, 'POST', `${url}/messages`, { guest: token, body: { text: 'encore', lang: 'en' } });
    await ok('GET', `${url}/messages`, { guest: token });

    // Expirée : plus d'accès. Effacée : plus rien dans la base.
    const user = await get('users', 'user', one.user.username);
    await merge('users', { partitionKey: 'user', rowKey: user.rowKey, demoUntil: 1 });
    await refused(401, 'GET', `hotels/${one.hotelId}`, { as: one.token });
    const room = (await list('rooms', one.hotelId)).find((r) => r.stayId);
    assert.equal(await deleteDemo(one.hotelId), true);
    for (const t of ['rooms', 'requests', 'hotelinfo']) assert.deepEqual(await list(t, one.hotelId), []);
    assert.deepEqual(await list('messages', room.stayId), []);
    assert.equal(await get('users', 'user', user.rowKey), null);
    await refused(404, 'GET', url);
    await ok('GET', `hotels/${two.hotelId}`, { as: two.token });
  });

  test('un vrai hôtel ne peut pas être effacé comme une démo', async () => {
    const { deleteDemo } = await import('../src/functions/demo.js');
    assert.equal(await deleteDemo(a.id), false);
    await ok('GET', `hotels/${a.id}`, { as: a.director });
  });
});

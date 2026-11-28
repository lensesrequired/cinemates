import { ConditionalCheckFailedException, TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { afterEach, mock, test } from 'node:test';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('@/')) {
      return next(new URL(`../${specifier.slice(2)}.ts`, import.meta.url).href, context);
    }
    return next(specifier === 'next/server' ? 'next/server.js' : specifier, context);
  },
});

const { NextRequest } = await import('next/server.js');
const { GET, PUT, DELETE } = await import('../app/api/watchlist/[id]/movie/[movieId]/details/route.ts');
const { dbclient, TABLE_NAME } = await import('../server/dynamodb.ts');

const key = (pk, sk) => ({ PK: { S: pk }, SK: { S: sk } });
const context = (id = 'family', movieId = '550') => ({ params: Promise.resolve({ id, movieId }) });
const request = (method = 'GET', query = '', body, username = 'anna') => new NextRequest(`http://localhost/details${query}`, {
  method,
  headers: { cookie: `info=${encodeURIComponent(JSON.stringify({ username }))}` },
  body: body === undefined ? undefined : JSON.stringify(body),
});
afterEach(() => mock.restoreAll());

function fixture(initial, roster = ['lee', 'sam']) {
  const rows = new Map(initial.map((item) => [`${item.PK.S}\n${item.SK.S}`, item]));
  const find = (item) => `${item.PK.S}\n${item.SK.S}`;
  const conflicts = (put) => put.ConditionExpression &&
    rows.get(find(put.Item))?.revision?.S !== put.ExpressionAttributeValues?.[':revision']?.S;
  mock.method(dbclient, 'send', async (command) => {
    const input = command.input;
    switch (command.constructor.name) {
      case 'GetItemCommand': return { Item: rows.get(find(input.Key)) };
      case 'PutItemCommand':
        if (conflicts(input)) throw new ConditionalCheckFailedException({ $metadata: {} });
        rows.set(find(input.Item), input.Item);
        return {};
      case 'TransactWriteItemsCommand': {
        const puts = input.TransactItems.map(({ Put }) => Put);
        const reasons = puts.map((put) => ({ Code: conflicts(put) ? 'ConditionalCheckFailed' : 'None' }));
        if (reasons.some(({ Code }) => Code !== 'None')) {
          throw new TransactionCanceledException({ $metadata: {}, CancellationReasons: reasons });
        }
        for (const put of puts) rows.set(find(put.Item), put.Item);
        return {};
      }
      case 'DeleteItemCommand': rows.delete(find(input.Key)); return {};
      case 'BatchGetItemCommand': {
        const keys = input.RequestItems[TABLE_NAME].Keys;
        if (keys.length > 20) throw new Error('Read budget exceeded');
        return { Responses: { [TABLE_NAME]: keys.map((item) => rows.get(find(item))).filter(Boolean) } };
      }
      case 'QueryCommand': {
        const values = input.ExpressionAttributeValues;
        if (input.IndexName) {
          const list = values[':list'].S;
          return { Items: roster.slice(0, input.Limit).map((name) => key(`USER#${name}`, list)) };
        }
        return { Items: [...rows.values()].filter((row) =>
          row.PK.S === (values[':partition'] ?? values[':movie']).S && row.SK.S.startsWith(values[':prefix'].S),
        ) };
      }
      default: throw new Error(`Unexpected ${command.constructor.name}`);
    }
  });
}

const anna = key('USER#anna', 'LIST#family');
const movie = key('MOVIE#550', 'LIST#family');
const sam = key('USER#sam', 'LIST#family');

test('saves half-star ratings and rejects invalid increments and bounds', async () => {
  fixture([anna, movie]);
  for (const rating of [0, 0.25, 1.1, 5.5, '3.5']) {
    assert.equal((await PUT(request('PUT', '', { revision: null, rating, shared: [] }), context())).status, 400);
  }
  const save = await PUT(request('PUT', '', { revision: null, rating: 0.5, shared: ['rating'] }), context());
  assert.equal(save.status, 200);
  assert.equal((await save.json()).rating, 0.5);
  assert.equal((await (await GET(request(), context())).json()).own.rating, 0.5);
});

test('stores TV show details separately from a movie with the same TMDB ID', async () => {
  fixture([anna, movie, key('MOVIE#tv:550', 'LIST#family')]);
  const show = context('family', 'tv:550');
  assert.equal((await PUT(request('PUT', '', { revision: null, notes: 'show', shared: [] }), show)).status, 200);
  assert.equal((await (await GET(request(), show)).json()).own.notes, 'show');
  assert.equal((await (await GET(request(), context())).json()).own.notes, undefined);
  assert.equal((await GET(request(), context('family', 'tv:550/invalid'))).status, 400);
});
test('saves, shares, and clears TV episode progress without accepting invalid values', async () => {
  const show = context('family', 'tv:550');
  fixture([anna, sam, movie, key('MOVIE#tv:550', 'LIST#family')], ['anna', 'sam']);
  for (const progress of [{ season: -1, episode: 1 }, { season: 1, episode: 0 }, { season: 1.5, episode: 1 }]) {
    assert.equal((await PUT(request('PUT', '', { revision: null, progress, shared: [] }), show)).status, 400);
  }
  assert.equal((await PUT(request('PUT', '', { revision: null, progress: { season: 1, episode: 2 }, shared: [] }), context())).status, 400);
  const saved = await (await PUT(request('PUT', '', { revision: null, progress: { season: 0, episode: 2 }, shared: ['progress'] }), show)).json();
  assert.deepEqual((await (await GET(request(), show)).json()).own.progress, { season: 0, episode: 2 });
  assert.deepEqual((await (await GET(request('GET', '', undefined, 'sam'), show)).json()).members[0].progress, { season: 0, episode: 2 });
  await PUT(request('PUT', '', { revision: saved.revision, shared: [] }), show);
  assert.equal((await (await GET(request(), show)).json()).own.progress, undefined);
});

test('keeps personal data across lists and never returns private or former-member fields', async () => {
  fixture([
    anna, movie, sam, key('USER#anna', 'LIST#friends'), key('MOVIE#550', 'LIST#friends'),
    { ...key('MOVIE#550', 'USER#sam'), rating: { N: '4' }, notes: { S: 'private' }, shared: { SS: ['rating'] } },
    { ...key('MOVIE#550', 'USER#lee'), notes: { S: 'left the list' }, shared: { SS: ['notes'] } },
  ]);
  assert.deepEqual((await (await GET(request(), context())).json()).own.shared, [
    'rating', 'notes', 'priority', 'watched', 'progress', 'history',
  ]);
  const save = await PUT(request('PUT', '', { revision: null, username: 'sam', notes: 'mine', watched: false, shared: [] }), context());
  assert.equal(save.status, 200);
  const { revision } = await save.json();
  assert.deepEqual(await (await GET(request(), context())).json(), {
    own: { username: 'anna', notes: 'mine', watched: false, shared: [], revision },
    members: [{ username: 'sam', rating: 4, history: false }],
  });
  assert.equal((await (await GET(request(), context('friends'))).json()).own.notes, 'mine');
  assert.equal((await GET(request(), context('unjoined'))).status, 403);
});

test('keeps viewing history private, validates dates, and only removes the caller’s entries', async () => {
  const samId = '2025-12-01#00000000-0000-4000-8000-000000000000';
  fixture([
    anna, movie, sam,
    { ...key('MOVIE#550', `VIEWING#sam#${samId}`), date: { S: '2025-12-01' } },
  ]);
  assert.equal((await GET(request('GET', '?history=sam'), context())).status, 403);
  assert.ok(!(await (await GET(request('GET', '', undefined, 'sam'), context())).json()).own.shared.includes('history'));
  const save = (body) => PUT(request('PUT', '', body), context());
  assert.equal((await save({ shared: ['history'], revision: null, viewingDate: '2026-02-29' })).status, 400);
  const first = await save({ shared: ['history'], revision: null, viewingDate: '2024-02-29' });
  assert.equal(first.status, 200);
  const { revision } = await first.json();
  const { viewings: [viewing] } = await (await GET(request('GET', '?history=anna'), context())).json();
  assert.equal(viewing.date, '2024-02-29');
  assert.deepEqual((await (await GET(request('GET', '?history=anna', undefined, 'sam'), context())).json()).viewings, [viewing]);
  assert.equal((await save({ shared: [], revision, viewingDate: '2025-10-01' })).status, 200);
  assert.equal((await save({ shared: ['history'], revision, viewingDate: '2025-11-01' })).status, 409);
  assert.equal((await GET(request('GET', '?history=anna', undefined, 'sam'), context())).status, 403);
  await DELETE(request('DELETE', `?${new URLSearchParams({ viewing: samId })}`), context());
  const shared = await PUT(request('PUT', '', { shared: ['history'], revision: null }, 'sam'), context());
  assert.deepEqual((await (await GET(request('GET', '?history=sam'), context())).json()).viewings, [
    { id: samId, date: '2025-12-01' },
  ]);
  await PUT(request('PUT', '', { shared: [], revision: (await shared.json()).revision }, 'sam'), context());
  assert.equal((await GET(request('GET', '?history=sam'), context())).status, 403);
  await DELETE(request('DELETE', `?${new URLSearchParams({ viewing: viewing.id })}`), context());
  assert.deepEqual((await (await GET(request('GET', '?history=anna'), context())).json()).viewings.map(({ date }) => date), ['2025-10-01']);
});

test('rejects a stale rating save that would share a note again', async () => {
  fixture([anna, movie, sam], ['anna', 'sam']);
  const save = async (body) => PUT(request('PUT', '', body), context());
  const initial = await save({ notes: 'my note', shared: ['notes'], revision: null });
  const before = await initial.json();
  assert.equal((await save({ ...before, shared: [] })).status, 200);
  assert.equal((await save({ ...before, rating: 4 })).status, 409);
  const result = await (await GET(request('GET', '', undefined, 'sam'), context())).json();
  assert.deepEqual(result.members, []);
});

test('pages a full roster and omits contributors with no shared viewings', async () => {
  const roster = ['anna', ...Array.from({ length: 49 }, (_, i) => `member${i}`)];
  fixture([
    anna, movie,
    ...roster.slice(1).map((name) => key(`USER#${name}`, 'LIST#family')),
    { ...key('MOVIE#550', 'USER#member0'), notes: { S: 'private' }, shared: { SS: ['history'] } },
    { ...key('MOVIE#550', 'USER#member9'), shared: { SS: ['history'] } },
    { ...key('MOVIE#550', 'VIEWING#member9#2025-12-01#00000000-0000-4000-8000-000000000000'), date: { S: '2025-12-01' } },
  ], roster);
  let next;
  const visible = [];
  for (let page = 0; page < 5; page++) {
    const response = await GET(request('GET', next === undefined ? '' : `?offset=${next}`), context());
    assert.equal(response.status, 200);
    const data = await response.json();
    next = data.next;
    visible.push(...data.members);
    assert.equal(next, page < 4 ? (page + 1) * 10 : undefined);
  }
  assert.deepEqual(visible, [{ username: 'member9', history: true }]);
  const history = await (await GET(request('GET', '?history=member9'), context())).json();
  const query = `?${new URLSearchParams({ viewing: history.viewings[0].id })}`;
  assert.equal((await DELETE(request('DELETE', query, undefined, 'member9'), context())).status, 200);
  const after = await (await GET(request('GET', '?offset=10'), context())).json();
  assert.deepEqual(after.members, []);
});

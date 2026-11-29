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
const { GET, POST, PUT, DELETE } = await import('../app/api/watchlist/[id]/movie/[movieId]/details/route.ts');
const { dbclient, TABLE_NAME } = await import('../server/dynamodb.ts');

const key = (pk, sk) => ({ PK: { S: pk }, SK: { S: sk } });
const context = (id = 'family', movieId = '550') => ({ params: Promise.resolve({ id, movieId }) });
const request = (method = 'GET', query = '', body, username = 'anna') => new NextRequest(`http://localhost/details${query}`, {
  method,
  headers: { cookie: `info=${encodeURIComponent(JSON.stringify({ username }))}` },
  body: body === undefined ? undefined : JSON.stringify(body),
});
afterEach(() => mock.restoreAll());

function fixture(initial, roster = ['lee', 'sam'], options = {}) {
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
        await options.onTransaction?.(input, rows);
        const reasons = input.TransactItems.map(({ Put, ConditionCheck }) => ({
          Code: (Put ? conflicts(Put) : !rows.has(find(ConditionCheck.Key))) ? 'ConditionalCheckFailed' : 'None',
        }));
        if (reasons.some(({ Code }) => Code !== 'None')) {
          throw new TransactionCanceledException({ $metadata: {}, CancellationReasons: reasons });
        }
        for (const { Put } of input.TransactItems) if (Put) rows.set(find(Put.Item), Put.Item);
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
          await options.onRosterQuery?.(input, rows);
          const start = input.ExclusiveStartKey
            ? roster.indexOf(input.ExclusiveStartKey.PK.S.slice('USER#'.length)) + 1 : 0;
          const names = roster.slice(start, start + input.Limit);
          return {
            Items: names.map((name) => key(`USER#${name}`, list)),
            ...(start + names.length < roster.length ? { LastEvaluatedKey: key(`USER#${names.at(-1)}`, list) } : {}),
          };
        }
        return { Items: [...rows.values()].filter((row) =>
          row.PK.S === (values[':partition'] ?? values[':movie']).S && row.SK.S.startsWith(values[':prefix'].S),
        ) };
      }
      default: throw new Error(`Unexpected ${command.constructor.name}`);
    }
  });
  return rows;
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

test('group watch pages the roster, preserves details, and changes revisions without exposing them', async () => {
  const roster = ['anna', 'sam', ...Array.from({ length: 101 }, (_, i) => `member${i}`), 'departed'];
  const history = { ...key('MOVIE#550', 'VIEWING#member0#2025-12-01#00000000-0000-4000-8000-000000000000'), date: { S: '2025-12-01' } };
  const rows = fixture([
    movie, ...roster.filter((name) => name !== 'departed').map((name) => key(`USER#${name}`, 'LIST#family')),
    { ...key('MOVIE#550', 'USER#anna'), notes: { S: 'private' }, rating: { N: '3' }, shared: { SS: ['rating'] }, revision: { S: '00000000-0000-4000-8000-000000000000' } },
    { ...key('MOVIE#550', 'USER#sam'), watched: { BOOL: true }, revision: { S: 'already-watched' } },
    history,
  ], roster);
  const response = await POST(request('POST', '', { groupWatch: true }), context());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await response.json(), { updated: 102, skipped: 2, failed: 0 });
  const own = rows.get('MOVIE#550\nUSER#anna');
  assert.deepEqual(own.notes, { S: 'private' });
  assert.deepEqual(own.rating, { N: '3' });
  assert.deepEqual(own.shared, { SS: ['rating'] });
  assert.deepEqual(own.watched, { BOOL: true });
  assert.notEqual(own.revision.S, '00000000-0000-4000-8000-000000000000');
  assert.equal(rows.get('MOVIE#550\nUSER#sam').revision.S, 'already-watched');
  assert.deepEqual(rows.get('MOVIE#550\nUSER#member0').shared.SS, ['rating', 'notes', 'priority', 'watched', 'progress']);
  assert.ok(rows.get('MOVIE#550\nUSER#member100').shared.SS.includes('history'));
  assert.equal(rows.get('MOVIE#550\nVIEWING#member0#2025-12-01#00000000-0000-4000-8000-000000000000'), history);
  assert.equal((await PUT(request('PUT', '', { revision: '00000000-0000-4000-8000-000000000000', shared: [] }), context())).status, 409);
  assert.equal((await PUT(request('PUT', '', { revision: null, shared: [] }, 'member1'), context())).status, 409);
});

test('group TV watch advances only behind progress and preserves private data', async () => {
  const show = context('family', 'tv:550');
  const showKey = 'MOVIE#tv:550';
  const progress = (season, episode) => ({ M: { season: { N: String(season) }, episode: { N: String(episode) } } });
  const roster = ['anna', 'sam', 'behind', 'equal', 'ahead'];
  const rows = fixture([
    key(showKey, 'LIST#family'), ...roster.map((name) => key(`USER#${name}`, 'LIST#family')),
    { ...key(showKey, 'USER#sam'), progress: progress(1, 9), notes: { S: 'secret' }, shared: { SS: ['notes'] }, revision: { S: 'old' } },
    { ...key(showKey, 'USER#behind'), progress: progress(2, 2) },
    { ...key(showKey, 'USER#equal'), progress: progress(2, 3), revision: { S: 'equal' } },
    { ...key(showKey, 'USER#ahead'), progress: progress(3, 1), revision: { S: 'ahead' } },
  ], roster);
  const response = await POST(request('POST', '', { groupWatch: true, progress: { season: 2, episode: 3 } }), show);
  assert.deepEqual(await response.json(), { updated: 3, skipped: 2, failed: 0 });
  for (const name of ['anna', 'sam', 'behind']) {
    assert.deepEqual(rows.get(`${showKey}\nUSER#${name}`).progress, progress(2, 3));
    assert.ok(rows.get(`${showKey}\nUSER#${name}`).revision.S);
  }
  assert.deepEqual(rows.get(`${showKey}\nUSER#sam`).notes, { S: 'secret' });
  assert.deepEqual(rows.get(`${showKey}\nUSER#sam`).shared, { SS: ['notes'] });
  assert.equal(rows.get(`${showKey}\nUSER#equal`).revision.S, 'equal');
  assert.equal(rows.get(`${showKey}\nUSER#ahead`).revision.S, 'ahead');
});

test('group watch rejects invalid requests and applies existing access checks', async () => {
  fixture([anna, movie, key('MOVIE#tv:550', 'LIST#family')], ['anna']);
  const show = context('family', 'tv:550');
  for (const body of [null, {}, { groupWatch: false }, { groupWatch: true, progress: {} }]) {
    assert.equal((await POST(request('POST', '', body), context())).status, 400);
  }
  for (const progress of [undefined, { season: -1, episode: 1 }, { season: 1, episode: 0 }, { season: 1.5, episode: 1 }]) {
    assert.equal((await POST(request('POST', '', { groupWatch: true, progress }), show)).status, 400);
  }
  assert.equal((await POST(request('POST', '', { groupWatch: true }, 'outsider'), context())).status, 403);
  assert.equal((await POST(request('POST', '', { groupWatch: true }), context('family', '551'))).status, 404);
  assert.equal((await POST(request('POST', '', { groupWatch: true }, ''), context())).status, 401);
});

test('group watch rechecks membership and retries concurrent changes without reducing progress', async () => {
  const showKey = 'MOVIE#tv:550';
  const show = context('family', 'tv:550');
  let raced = false;
  let removed = false;
  let edited = false;
  const rows = fixture([
    anna, sam, key('USER#lee', 'LIST#family'), key('USER#changed', 'LIST#family'), key(showKey, 'LIST#family'),
    { ...key(showKey, 'USER#sam'), progress: { M: { season: { N: '1' }, episode: { N: '1' } } }, revision: { S: 'before' } },
  ], ['anna', 'sam', 'lee', 'changed'], {
    onTransaction(input, items) {
      const author = input.TransactItems[0].ConditionCheck.Key.PK.S;
      if (author === 'USER#sam' && !raced) {
        raced = true;
        items.set(`${showKey}\nUSER#sam`, {
          ...key(showKey, 'USER#sam'), progress: { M: { season: { N: '5' }, episode: { N: '1' } } },
          notes: { S: 'concurrent' }, revision: { S: 'after' },
        });
      }
      if (author === 'USER#changed' && !edited) {
        edited = true;
        items.set(`${showKey}\nUSER#changed`, {
          ...key(showKey, 'USER#changed'), notes: { S: 'concurrent' }, revision: { S: 'edit' },
        });
      }
      if (author === 'USER#lee' && !removed) {
        removed = true;
        items.delete('USER#lee\nLIST#family');
      }
    },
  });
  const response = await POST(request('POST', '', { groupWatch: true, progress: { season: 2, episode: 1 } }), show);
  assert.deepEqual(await response.json(), { updated: 2, skipped: 2, failed: 0 });
  assert.equal(rows.get(`${showKey}\nUSER#sam`).revision.S, 'after');
  assert.equal(rows.get(`${showKey}\nUSER#sam`).progress.M.season.N, '5');
  assert.equal(rows.has(`${showKey}\nUSER#lee`), false);
  assert.deepEqual(rows.get(`${showKey}\nUSER#changed`).notes, { S: 'concurrent' });
  assert.notEqual(rows.get(`${showKey}\nUSER#changed`).revision.S, 'edit');
});

test('group watch reports member failures and does not write before roster pagination finishes', async () => {
  const roster = ['anna', ...Array.from({ length: 100 }, (_, i) => `member${i}`)];
  let rosterQueries = 0;
  let writes = 0;
  const rows = fixture([anna, movie, ...roster.slice(1).map((name) => key(`USER#${name}`, 'LIST#family'))], roster, {
    onRosterQuery() {
      if (++rosterQueries === 2) throw new Error('roster unavailable');
    },
    onTransaction() { writes++; },
  });
  assert.equal((await POST(request('POST', '', { groupWatch: true }), context())).status, 503);
  assert.equal(writes, 0);
  assert.equal(rows.has('MOVIE#550\nUSER#anna'), false);
  mock.restoreAll();
  fixture([anna, sam, movie], ['anna', 'sam'], {
    onTransaction(input) {
      if (input.TransactItems[0].ConditionCheck.Key.PK.S === 'USER#sam') throw new Error('write unavailable');
    },
  });
  const response = await POST(request('POST', '', { groupWatch: true }), context());
  assert.deepEqual(await response.json(), { updated: 1, skipped: 0, failed: 1 });
});

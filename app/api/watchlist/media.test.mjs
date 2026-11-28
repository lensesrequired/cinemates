import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module, { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const load = createRequire(import.meta.url);

// Load the project's TypeScript routes and path aliases without a test runner.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const resolveFilename = Module._resolveFilename;
Module._resolveFilename = function (request, parent, ...args) {
  return resolveFilename.call(this, request.startsWith('@/') ? path.join(root, request.slice(2)) : request, parent, ...args);
};
load.extensions['.ts'] = (module, filename) => {
  const source = fs.readFileSync(filename, 'utf8');
  module._compile(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  }).outputText, filename);
};

const { NextRequest } = load('next/server');
const { dbclient, TABLE_NAME } = load('../../../server/dynamodb.ts');
const { PUT: add } = load('./[id]/movie/route.ts');
const { GET: list } = load('./[id]/movies/route.ts');
const { POST: remove } = load('./[id]/movies/delete/route.ts');
const { PUT: vote, GET: readVotes } = load('./[id]/pick/[pickId]/vote/route.ts');
const { PickOption } = load('../../../constants.ts');

const request = (method, body, username = 'alice') => new NextRequest('http://localhost/api', {
  method,
  headers: { cookie: `info=${encodeURIComponent(JSON.stringify({ username }))}` },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

test('same-number movie and show remain distinct through add, vote, and delete', async () => {
  const items = new Map();
  const originalSend = dbclient.send;
  const success = { $metadata: { httpStatusCode: 200 } };
  const key = ({ PK, SK }) => `${PK.S}|${SK.S}`;
  let deferSummary = true;
  dbclient.send = async (command) => {
    const input = command.input;
    if (command.constructor.name === 'QueryCommand') {
      const values = input.ExpressionAttributeValues;
      if (values[':username']) return { Items: [{}] };
      if (values[':moviePrefix']) return { Items: [...items.values()].filter(item => item.PK.S.startsWith('MOVIE#') && item.SK.S === values[':watchlist'].S) };
      if (values[':watchlistId']) return { Items: [{ pickType: { S: PickOption.VOTING_RANKED }, ttl: { N: '4102444800' }, votingExpiry: { N: '4102444800' } }] };
      if (values[':userPrefix']) return { Items: [...items.values()].filter(item => item.SK.S === values[':pickId'].S && item.PK.S.startsWith(values[':userPrefix'].S)) };
    }
    if (command.constructor.name === 'BatchGetItemCommand') {
      const batch = input.RequestItems[TABLE_NAME];
      if (deferSummary) {
        deferSummary = false;
        return { UnprocessedKeys: { [TABLE_NAME]: batch } };
      }
      return { Responses: { [TABLE_NAME]: batch.Keys.map(item => items.get(key(item))).filter(Boolean) } };
    }
    if (command.constructor.name === 'PutItemCommand') {
      items.set(key(input.Item), input.Item);
      return success;
    }
    if (command.constructor.name === 'BatchWriteItemCommand') {
      for (const operation of input.RequestItems[TABLE_NAME]) {
        if (operation.PutRequest) items.set(key(operation.PutRequest.Item), operation.PutRequest.Item);
        if (operation.DeleteRequest) items.delete(key(operation.DeleteRequest.Key));
      }
      return success;
    }
    throw new Error(`Unexpected database command: ${command.constructor.name}`);
  };
  try {
    const params = { params: Promise.resolve({ id: 'list', pickId: 'pick' }) };
    for (const [id, title] of [[70793, 'Movie'], ['tv:70793', 'Show']]) {
      const response = await add(request('PUT', { id, title, posterPath: '' }), params);
      assert.equal(response.status, 200);
      assert.equal((await response.json()).success, true);
    }
    items.set('MOVIE#70793|USER#alice', { PK: { S: 'MOVIE#70793' }, SK: { S: 'USER#alice' }, watched: { BOOL: true } });
    items.set('MOVIE#tv:70793|USER#alice', { PK: { S: 'MOVIE#tv:70793' }, SK: { S: 'USER#alice' }, watched: { BOOL: false } });
    items.get('MOVIE#tv:70793|LIST#list').watched = { BOOL: true };
    const response = await list(request('GET'), params);
    assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
    const { movies, watchedStatusesUnavailable } = await response.json();
    assert.equal(watchedStatusesUnavailable, false);
    assert.deepEqual(movies.map(movie => [movie.tmdbId, movie.title]), [['70793', 'Movie'], ['tv:70793', 'Show']]);
    assert.deepEqual(movies.map(movie => movie.personalWatched), [true, false]);
    const otherViewer = await list(request('GET', undefined, 'bob'), params);
    assert.ok((await otherViewer.json()).movies.every(movie => !('personalWatched' in movie)));

    const selected = [movies[1].tmdbId, movies[0].tmdbId];
    assert.equal((await vote(request('PUT', { votes: selected }), params)).status, 200);
    assert.deepEqual((await (await readVotes(request('GET'), params)).json()).votes, selected);

    assert.equal((await remove(request('POST', { movies: [selected[0]] }), params)).status, 200);
    assert.deepEqual((await (await list(request('GET'), params)).json()).movies.map(movie => movie.tmdbId), ['70793']);
  } finally {
    dbclient.send = originalSend;
  }
});

test('watchlist stays available when personal watched statuses fail to load', async () => {
  const originalSend = dbclient.send;
  dbclient.send = async (command) => {
    if (command.constructor.name === 'BatchGetItemCommand') {
      throw new Error('Watched status reads temporarily unavailable');
    }
    if (command.input.ExpressionAttributeValues[':username']) return { Items: [{}] };
    return { Items: [{
      PK: { S: 'MOVIE#70793' },
      SK: { S: 'LIST#list' },
      addedBy: { S: 'USER#alice' },
      title: { S: 'Movie' },
      watched: { BOOL: true },
    }] };
  };
  try {
    const response = await list(request('GET'), { params: Promise.resolve({ id: 'list' }) });
    assert.equal(response.status, 200);
    const { movies, watchedStatusesUnavailable } = await response.json();
    assert.deepEqual(movies.map(({ tmdbId, title }) => [tmdbId, title]), [['70793', 'Movie']]);
    assert.ok(!('personalWatched' in movies[0]));
    assert.equal(watchedStatusesUnavailable, true);
  } finally {
    dbclient.send = originalSend;
  }
});

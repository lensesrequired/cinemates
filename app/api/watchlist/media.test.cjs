const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

// Load the project's TypeScript routes and path aliases without a test runner.
const root = path.resolve(__dirname, '../../..');
const resolveFilename = Module._resolveFilename;
Module._resolveFilename = function (request, parent, ...args) {
  return resolveFilename.call(this, request.startsWith('@/') ? path.join(root, request.slice(2)) : request, parent, ...args);
};
require.extensions['.ts'] = (module, filename) => {
  const source = fs.readFileSync(filename, 'utf8');
  module._compile(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  }).outputText, filename);
};

const { NextRequest } = require('next/server');
const { dbclient, TABLE_NAME } = require('../../../server/dynamodb.ts');
const { PUT: add } = require('./[id]/movie/route.ts');
const { GET: list } = require('./[id]/movies/route.ts');
const { POST: remove } = require('./[id]/movies/delete/route.ts');
const { PUT: vote, GET: readVotes } = require('./[id]/pick/[pickId]/vote/route.ts');
const { PickOption } = require('../../../constants.ts');

const request = (method, body) => new NextRequest('http://localhost/api', {
  method,
  headers: { cookie: `info=${encodeURIComponent(JSON.stringify({ username: 'alice' }))}` },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

test('same-number movie and show remain distinct through add, vote, and delete', async () => {
  const items = new Map();
  const originalSend = dbclient.send;
  const success = { $metadata: { httpStatusCode: 200 } };
  const key = ({ PK, SK }) => `${PK.S}|${SK.S}`;
  dbclient.send = async (command) => {
    const input = command.input;
    if (command.constructor.name === 'QueryCommand') {
      const values = input.ExpressionAttributeValues;
      if (values[':username']) return { Items: [{}] };
      if (values[':moviePrefix']) return { Items: [...items.values()].filter(item => item.PK.S.startsWith('MOVIE#') && item.SK.S === values[':watchlist'].S) };
      if (values[':watchlistId']) return { Items: [{ pickType: { S: PickOption.VOTING_RANKED }, ttl: { N: '4102444800' }, votingExpiry: { N: '4102444800' } }] };
      if (values[':userPrefix']) return { Items: [...items.values()].filter(item => item.SK.S === values[':pickId'].S && item.PK.S.startsWith(values[':userPrefix'].S)) };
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
    const response = await list(request('GET'), params);
    const movies = (await response.json()).movies;
    assert.deepEqual(movies.map(movie => [movie.tmdbId, movie.title]), [['70793', 'Movie'], ['tv:70793', 'Show']]);

    const selected = [movies[1].tmdbId, movies[0].tmdbId];
    assert.equal((await vote(request('PUT', { votes: selected }), params)).status, 200);
    assert.deepEqual((await (await readVotes(request('GET'), params)).json()).votes, selected);

    assert.equal((await remove(request('POST', { movies: [selected[0]] }), params)).status, 200);
    assert.deepEqual((await (await list(request('GET'), params)).json()).movies.map(movie => movie.tmdbId), ['70793']);
  } finally {
    dbclient.send = originalSend;
  }
});

import { setTimeout as delay } from 'node:timers/promises';
import { isMediaId } from '@/helpers/tmdb';
import { createParams, dbclient, TABLE_NAME } from '@/server/dynamodb';
import type { MovieDetails, MovieShareField, MovieSummary } from '@/types';
import {
  type AttributeValue,
  BatchGetItemCommand,
  ConditionalCheckFailedException,
  DeleteItemCommand,
  GetItemCommand,
  PutItemCommand,
  QueryCommand,
  TransactionCanceledException,
  TransactWriteItemsCommand,
} from '@aws-sdk/client-dynamodb';
import { NextRequest, NextResponse } from 'next/server';

const summaryFields = ['rating', 'notes', 'priority', 'watched', 'progress'] as const;
const shareFields = [...summaryFields, 'history'] as const;
const memberPageSize = 10;
const viewingId = /^\d{4}-\d{2}-\d{2}#[\da-f-]{36}$/;
type Item = Record<string, AttributeValue>;
type Context = { params: Promise<{ id: string; movieId: string }> };
type Movie = { pk: string; list: string; username: string };

type GroupWatchParams = {
  id: string; // Watchlist ID
  movieId: string; // TMDB movie ID (550) or TV ID (tv:550)
};
type GroupWatchBody = {
  groupWatch: true;
  progress?: { season: number; episode: number };
};
type GroupWatchResult = {
  updated: number; // Member records changed
  skipped: number; // Already watched, at or ahead of the requested progress, or no longer a member
  failed: number; // Member records that could not be updated
};

const error = (_message: string, status: number) =>
  NextResponse.json({ _message }, { status });

const privateResponse = (body: unknown) =>
  NextResponse.json(body, { headers: { 'Cache-Control': 'private, no-store' } });

const key = (pk: string, sk: string) => ({ PK: { S: pk }, SK: { S: sk } });
const userKey = (username: string) => `USER#${username}`;
const historyPrefix = (username: string) => `VIEWING#${encodeURIComponent(username)}#`;

async function hasHistory(pk: string, username: string) {
  const existing = await dbclient.send(new QueryCommand(createParams({
    KeyConditionExpression: 'PK = :movie AND begins_with(SK, :prefix)',
    ExpressionAttributeValues: {
      ':movie': { S: pk },
      ':prefix': { S: historyPrefix(username) },
    },
    ConsistentRead: true,
    Limit: 1,
  })));
  return Boolean(existing.Items?.length);
}

async function defaultSharing(pk: string, username: string): Promise<MovieShareField[]> {
  // Dates logged before a summary existed were private under the previous default.
  return await hasHistory(pk, username) ? [...summaryFields] : [...shareFields];
}

const get = (pk: string, sk: string) =>
  dbclient.send(new GetItemCommand(createParams({ Key: key(pk, sk), ConsistentRead: true })));

async function withMovie(
  request: NextRequest,
  { params }: Context,
  run: (movie: Movie) => Promise<NextResponse>,
) {
  const { id, movieId } = await params;
  if (!isMediaId(movieId)) return error('Invalid movie', 400);
  try {
    const { username } = JSON.parse(decodeURIComponent(request.cookies.get('info')?.value || '{}'));
    if (typeof username !== 'string' || !username) return error('Login required', 401);
    const pk = `MOVIE#${movieId}`;
    const list = `LIST#${id}`;
    const [membership, movie] = await Promise.all([get(userKey(username), list), get(pk, list)]);
    if (!membership.Item) return error('You do not have access to this watchlist', 403);
    if (!movie.Item) return error('This movie is not in the watchlist', 404);
    return await run({ pk, list, username });
  } catch (err) {
    console.error('Movie details', err);
    return error('Movie details are unavailable. Please try again.', 503);
  }
}

function summary(item: Item): MovieSummary {
  return {
    rating: item.rating?.N === undefined ? undefined : Number(item.rating.N),
    notes: item.notes?.S,
    priority: item.priority?.S as MovieSummary['priority'],
    watched: item.watched?.BOOL,
    progress: item.progress?.M ? {
      season: Number(item.progress.M.season.N),
      episode: Number(item.progress.M.episode.N),
    } : undefined,
  };
}

const sharing = (item: Item) => shareFields.filter((field) => item.shared?.SS?.includes(field));

async function memberPage(list: string, offset: number) {
  // The roster index can lag a removal; authorization still uses base-table items.
  let cursor: Item | undefined;
  const members: string[] = [];
  const end = offset + memberPageSize;
  let seen = 0;
  do {
    const result = await dbclient.send(new QueryCommand(createParams({
      IndexName: 'GSI1',
      ProjectionExpression: 'PK',
      KeyConditionExpression: 'SK = :list AND begins_with(PK, :user)',
      ExpressionAttributeValues: { ':list': { S: list }, ':user': { S: 'USER#' } },
      ExclusiveStartKey: cursor,
      Limit: end + 1 - seen,
    })));
    for (const item of result.Items ?? []) {
      if (seen++ >= offset) members.push(item.PK.S!);
    }
    cursor = result.LastEvaluatedKey;
  } while (cursor && seen <= end);
  return { keys: members.slice(0, memberPageSize), next: seen > end ? end : undefined };
}

async function readMembers(movie: Movie, authors: string[]) {
  const keys = authors.flatMap((author) => [key(author, movie.list), key(movie.pk, author)]);
  const summaries = new Map<string, Item>();
  const members = new Set<string>();
  if (!keys.length) return [];
  let pending: Item[] = keys;
  for (let attempt = 0; ; attempt++) {
    const page = await dbclient.send(new BatchGetItemCommand({
      RequestItems: { [TABLE_NAME]: { Keys: pending, ConsistentRead: true } },
    }));
    for (const item of page.Responses?.[TABLE_NAME] ?? []) {
      if (item.PK.S === movie.pk) summaries.set(item.SK.S!, item);
      else members.add(item.PK.S!);
    }
    pending = page.UnprocessedKeys?.[TABLE_NAME]?.Keys ?? [];
    if (!pending.length) break;
    if (attempt === 2) throw new Error('Could not confirm movie contributors');
    await delay(50 * 2 ** attempt);
  }
  const visible = await Promise.all(authors.map(async (author) => {
    const item = summaries.get(author);
    if (!item || !members.has(author)) return;
    const username = author.slice('USER#'.length);
    const fields = summary(item);
    const shared = sharing(item);
    const values = Object.fromEntries(summaryFields
      .filter((field) => shared.includes(field) && fields[field] !== undefined)
      .map((field) => [field, fields[field]]));
    const history = shared.includes('history') && await hasHistory(movie.pk, username);
    if (history || Object.keys(values).length) return { ...values, username, history };
  }));
  return visible.filter((entry): entry is NonNullable<typeof entry> => entry !== undefined);
}

async function getHistory(movie: Movie, author: string, before: string | null) {
  if (before !== null && !viewingId.test(before)) return error('Invalid viewing cursor', 400);
  if (movie.username !== author) {
    const [member, details] = await Promise.all([
      get(userKey(author), movie.list), get(movie.pk, userKey(author)),
    ]);
    if (!member.Item || !details.Item?.shared?.SS?.includes('history')) {
      return error('Viewing history is not shared with this watchlist', 403);
    }
  }
  const prefix = historyPrefix(author);
  const page = await dbclient.send(new QueryCommand(createParams({
    KeyConditionExpression: 'PK = :movie AND begins_with(SK, :prefix)',
    ExpressionAttributeValues: { ':movie': { S: movie.pk }, ':prefix': { S: prefix } },
    ExclusiveStartKey: before ? key(movie.pk, prefix + before) : undefined,
    ConsistentRead: true,
    ScanIndexForward: false,
    Limit: 25,
  })));
  return privateResponse({
    viewings: (page.Items ?? []).map((item) => ({ id: item.SK.S?.slice(prefix.length), date: item.date.S })),
    next: page.LastEvaluatedKey?.SK.S?.slice(prefix.length),
  });
}

export function GET(request: NextRequest, context: Context) {
  return withMovie(request, context, async (movie) => {
    const params = request.nextUrl.searchParams;
    const author = params.get('history');
    if (author !== null) {
      if (!author || Buffer.byteLength(author) > 900) return error('Invalid history author', 400);
      return getHistory(movie, author, params.get('before'));
    }

    const offset = Number(params.get('offset') ?? 0);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 10_000 || offset % memberPageSize !== 0) {
      return error('Invalid member page', 400);
    }
    const ownKey = userKey(movie.username);
    const [page, own] = await Promise.all([memberPage(movie.list, offset), get(movie.pk, ownKey)]);
    const result: MovieDetails = {
      own: {
        ...(own.Item && summary(own.Item)),
        username: movie.username,
        shared: own.Item ? sharing(own.Item) : await defaultSharing(movie.pk, movie.username),
        revision: own.Item?.revision?.S ?? null,
      },
      members: await readMembers(movie, page.keys.filter((author) => author !== ownKey)),
      next: page.next,
    };
    return privateResponse(result);
  });
}

export function PUT(request: NextRequest, context: Context) {
  return withMovie(request, context, async ({ pk, username }) => {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') return error('Invalid movie details', 400);
    const { rating, notes, priority, watched, progress, shared, revision, viewingDate } = body;
    if (
      (rating !== undefined && (typeof rating !== 'number' || !Number.isInteger(rating * 2) || rating < 0.5 || rating > 5)) ||
      (notes !== undefined && (typeof notes !== 'string' || notes.length > 500)) ||
      (priority !== undefined && !['low', 'medium', 'high'].includes(priority)) ||
      (watched !== undefined && typeof watched !== 'boolean') ||
      (progress !== undefined && (!pk.startsWith('MOVIE#tv:') || !progress || typeof progress !== 'object' ||
        !Number.isSafeInteger(progress.season) || progress.season < 0 ||
        !Number.isSafeInteger(progress.episode) || progress.episode < 1)) ||
      (revision !== null && (typeof revision !== 'string' || revision.length !== 36)) ||
      !Array.isArray(shared) || shared.some((field: MovieShareField) => !shareFields.includes(field))
    ) return error('Invalid rating, note, priority, watched status, progress, or sharing settings', 400);

    if (viewingDate !== undefined) {
      if (typeof viewingDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(viewingDate)) {
        return error('Enter a valid viewing date', 400);
      }
      const parsed = new Date(viewingDate);
      if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== viewingDate) {
        return error('Enter a valid viewing date', 400);
      }
    }

    const item: Item = key(pk, userKey(username));
    if (rating !== undefined) item.rating = { N: String(rating) };
    if (notes?.trim()) item.notes = { S: notes.trim() };
    if (priority !== undefined) item.priority = { S: priority };
    if (watched !== undefined) item.watched = { BOOL: watched };
    if (progress !== undefined) item.progress = { M: { season: { N: String(progress.season) }, episode: { N: String(progress.episode) } } };
    if (shared.length) item.shared = { SS: [...new Set<MovieShareField>(shared)] };
    item.revision = { S: crypto.randomUUID() };
    const put = {
      TableName: TABLE_NAME,
      Item: item,
      ConditionExpression: revision === null ? 'attribute_not_exists(#revision)' : '#revision = :revision',
      ExpressionAttributeNames: { '#revision': 'revision' },
      ...(revision === null ? {} : { ExpressionAttributeValues: { ':revision': { S: revision } } }),
    };
    try {
      if (viewingDate !== undefined) {
        const sk = `${historyPrefix(username)}${viewingDate}#${crypto.randomUUID()}`;
        await dbclient.send(new TransactWriteItemsCommand({
          TransactItems: [
            { Put: put },
            { Put: { TableName: TABLE_NAME, Item: { ...key(pk, sk), date: { S: viewingDate } } } },
          ],
        }));
      } else {
        await dbclient.send(new PutItemCommand(put));
      }
    } catch (err) {
      if (err instanceof ConditionalCheckFailedException ||
          (err instanceof TransactionCanceledException && err.CancellationReasons?.[0]?.Code === 'ConditionalCheckFailed')) {
        return error('Details changed in another tab. Reopen this movie before saving again.', 409);
      }
      throw err;
    }
    return privateResponse({ ...summary(item), username, shared: sharing(item), revision: item.revision.S });
  });
}

/**
 * Mark a movie watched or advance TV progress for the watchlist
 * @description Requires a signed-in watchlist member. Updates personal records across lists without changing notes, privacy settings, or viewing history. TV progress never moves backwards. Recently joined members may be missing from the roster.
 * @pathParams GroupWatchParams
 * @body GroupWatchBody
 * @bodyDescription For movies, send `{"groupWatch":true}`. For TV, send `{"groupWatch":true,"progress":{"season":1,"episode":2}}`. Season must be a safe integer of at least 0 and episode a safe integer of at least 1. Omit progress for movies; null is not accepted.
 * @response 200:GroupWatchResult:Group watch finished. A nonzero failed count means some members could not be updated; successful updates are not rolled back.
 * @responseSet none
 * @add 400:GroupWatchError,401:GroupWatchError,403:GroupWatchError,404:GroupWatchError,503:GroupWatchError
 */
export function POST(request: NextRequest, context: Context) {
  return withMovie(request, context, async (movie) => {
    const body = await request.json().catch(() => null);
    const progress = body?.progress;
    const isTV = movie.pk.startsWith('MOVIE#tv:');
    if (!body || typeof body !== 'object' || Array.isArray(body) || body.groupWatch !== true ||
        (isTV ? (!progress || typeof progress !== 'object' || Array.isArray(progress) ||
          !Number.isSafeInteger(progress.season) || progress.season < 0 ||
          !Number.isSafeInteger(progress.episode) || progress.episode < 1) : progress !== undefined)) {
      return error('Invalid group watch details', 400);
    }

    const counts: GroupWatchResult = { updated: 0, skipped: 0, failed: 0 };
    async function updateMember(author: string) {
      try {
        for (let attempt = 0; attempt < 3; attempt++) {
          const [member, current] = await Promise.all([
            get(author, movie.list), get(movie.pk, author),
          ]);
          if (!member.Item) return 'skipped';
          const old = current.Item;
          if (isTV) {
            const previous = old?.progress?.M;
            if (previous &&
                (Number(previous.season.N) > progress.season ||
                 (Number(previous.season.N) === progress.season && Number(previous.episode.N) >= progress.episode))) {
              return 'skipped';
            }
          } else if (old?.watched?.BOOL === true) {
            return 'skipped';
          }

          const item: Item = old ? { ...old } : key(movie.pk, author);
          if (!old) {
            const shared = await defaultSharing(movie.pk, author.slice('USER#'.length));
            if (shared.length) item.shared = { SS: shared };
          }
          if (isTV) item.progress = { M: { season: { N: String(progress.season) }, episode: { N: String(progress.episode) } } };
          else item.watched = { BOOL: true };
          item.revision = { S: crypto.randomUUID() };
          const revision = old?.revision?.S;
          try {
            await dbclient.send(new TransactWriteItemsCommand({
              TransactItems: [
                { ConditionCheck: {
                  TableName: TABLE_NAME,
                  Key: key(author, movie.list),
                  ConditionExpression: 'attribute_exists(PK)',
                } },
                { Put: {
                  TableName: TABLE_NAME,
                  Item: item,
                  ConditionExpression: revision === undefined ? 'attribute_not_exists(#revision)' : '#revision = :revision',
                  ExpressionAttributeNames: { '#revision': 'revision' },
                  ...(revision === undefined ? {} : { ExpressionAttributeValues: { ':revision': { S: revision } } }),
                } },
              ],
            }));
            return 'updated';
          } catch (err) {
            if (!(err instanceof TransactionCanceledException) ||
                !err.CancellationReasons?.some((reason) => reason.Code === 'ConditionalCheckFailed')) throw err;
          }
        }
      } catch (err) {
        console.error('Group watch member update', err);
      }
      return 'failed';
    }

    const authors: string[] = [];
    let cursor: Item | undefined;
    do {
      const page = await dbclient.send(new QueryCommand(createParams({
        IndexName: 'GSI1',
        ProjectionExpression: 'PK',
        KeyConditionExpression: 'SK = :list AND begins_with(PK, :user)',
        ExpressionAttributeValues: { ':list': { S: movie.list }, ':user': { S: 'USER#' } },
        ExclusiveStartKey: cursor,
        Limit: 100,
      })));
      authors.push(...(page.Items ?? []).map((item) => item.PK.S!));
      cursor = page.LastEvaluatedKey;
    } while (cursor);
    for (let i = 0; i < authors.length; i += 10) {
      const results = await Promise.all(authors.slice(i, i + 10).map(updateMember));
      for (const result of results) counts[result]++;
    }
    return privateResponse(counts);
  });
}

export function DELETE(request: NextRequest, context: Context) {
  return withMovie(request, context, async ({ pk, username }) => {
    const id = request.nextUrl.searchParams.get('viewing');
    if (!id || !viewingId.test(id)) return error('Invalid viewing', 400);
    await dbclient.send(new DeleteItemCommand(createParams({ Key: key(pk, historyPrefix(username) + id) })));
    return privateResponse({ success: true });
  });
}

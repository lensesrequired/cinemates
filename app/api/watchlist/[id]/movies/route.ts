import { setTimeout as delay } from 'node:timers/promises';
import { MAX_MOVIES } from '@/constants';
import { itemsToWatchlistMovies } from '@/helpers/watchlist';
import { createParams, dbclient, TABLE_NAME } from '@/server/dynamodb';
import { checkHasAccess } from '@/server/watchlist';
import { type AttributeValue, BatchGetItemCommand, QueryCommand } from '@aws-sdk/client-dynamodb';
import { NextRequest, NextResponse } from 'next/server';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { username } = JSON.parse(
    decodeURIComponent(request.cookies.get('info')?.value || '{}'),
  );
  const { id } = await params;

  if (typeof username !== 'string' || !username) {
    return NextResponse.json({ _message: 'Login required' }, { status: 401 });
  }

  if (!(await checkHasAccess(id, username))) {
    return NextResponse.json(
      { _message: 'Watchlist does not exist or you do not have access' },
      { status: 403 },
    );
  }

  return dbclient
    .send(
      new QueryCommand(
        createParams({
          Limit: MAX_MOVIES,
          IndexName: 'GSI1',
          KeyConditionExpression:
            'SK = :watchlist AND begins_with(PK, :moviePrefix)',
          ExpressionAttributeValues: {
            ':watchlist': { S: `LIST#${id}` },
            ':moviePrefix': { S: 'MOVIE' },
          },
        }),
      ),
    )
    .then(async ({ Items }) => {
      if (Items) {
        const watched = new Map<string, boolean>();
        let watchedStatusesUnavailable = false;
        try {
          const userKey = { S: `USER#${username}` };
          for (let offset = 0; offset < Items.length; offset += 100) {
            let pending: Record<string, AttributeValue>[] = Items.slice(offset, offset + 100)
              .map(({ PK }) => ({ PK, SK: userKey }));
            for (let attempt = 0; pending.length; attempt++) {
              const batch = await dbclient.send(new BatchGetItemCommand({
                RequestItems: {
                  [TABLE_NAME]: {
                    Keys: pending,
                    ConsistentRead: true,
                    ProjectionExpression: 'PK, #w',
                    ExpressionAttributeNames: { '#w': 'watched' },
                  },
                },
              }));
              for (const item of batch.Responses?.[TABLE_NAME] ?? []) {
                if (item.PK.S && item.watched?.BOOL !== undefined) {
                  watched.set(item.PK.S, item.watched.BOOL);
                }
              }
              pending = batch.UnprocessedKeys?.[TABLE_NAME]?.Keys ?? [];
              if (!pending.length) break;
              if (attempt === 2) throw new Error('Could not load personal watched statuses');
              await delay(50 * 2 ** attempt);
            }
          }
        } catch (err) {
          console.warn(`watchlist watched status lookup ${id}`, err);
          watchedStatusesUnavailable = true;
        }
        return NextResponse.json({
          movies: itemsToWatchlistMovies(Items).map((movie, index) => ({
            ...movie,
            personalWatched: watched.get(Items[index].PK.S!),
          })),
          watchedStatusesUnavailable,
        }, { headers: { 'Cache-Control': 'private, no-store' } });
      }

      console.log(`watchlist lookup movies ${id}: no items returned`);
      return NextResponse.json(
        { _message: 'Watchlist movies could not be retrieved' },
        { status: 500 },
      );
    })
    .catch((err) => {
      console.log(`watchlist lookup movies ${id}`, err);
      return NextResponse.json(
        { _message: 'Watchlist movies could not be retrieved' },
        { status: 500 },
      );
    });
}

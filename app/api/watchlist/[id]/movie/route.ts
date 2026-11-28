import { MAX_MOVIES } from '@/constants';
import { isMediaId } from '@/helpers/tmdb';
import {
  TABLE_NAME,
  createParams,
  dbclient,
  simplifyItem,
} from '@/server/dynamodb';
import { checkHasAccess } from '@/server/watchlist';
import { TMDBMovieLookup, WatchlistMovie } from '@/types';
import {
  PutItemCommand,
  QueryCommand,
  UpdateItemCommand,
} from '@aws-sdk/client-dynamodb';
import { AttributeValue } from '@aws-sdk/client-dynamodb/dist-types/models/models_0';
import { NextRequest, NextResponse } from 'next/server';

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { username } = JSON.parse(
    decodeURIComponent(request.cookies.get('info')?.value || '{}'),
  );
  const { id } = await params;

  if (!(await checkHasAccess(id, username))) {
    return NextResponse.json(
      { _message: 'Watchlist does not exist or you do not have access' },
      { status: 403 },
    );
  }

  const {
    id: inputId,
    title,
    posterPath,
    releaseDate,
  }: Omit<TMDBMovieLookup, 'id'> & { id: unknown } = await request.json();

  const tmdbId =
    typeof inputId === 'number' && Number.isSafeInteger(inputId)
      ? String(inputId)
      : inputId;

  if (!isMediaId(tmdbId)) {
    return NextResponse.json(
      { _message: 'Valid movie ID is required' },
      { status: 400 },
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
    .then((response) => {
      if (response.Items) {
        if (response.Items.length === MAX_MOVIES) {
          return NextResponse.json(
            {
              _message: `This watchlist has reached its maximum movie capacity (${MAX_MOVIES})`,
            },
            { status: 400 },
          );
        }
        if (
          response.Items.some(
            (item) => simplifyItem(item).PK === `MOVIE#${tmdbId}`,
          )
        ) {
          return NextResponse.json(
            { _message: 'This movie is already in this watchlist' },
            { status: 400 },
          );
        }
      }

      const item: Record<string, AttributeValue> = {
        PK: { S: `MOVIE#${tmdbId}` },
        SK: { S: `LIST#${id}` },
        title: { S: title },
        posterPath: { S: posterPath },
        addedBy: { S: `USER#${username}` },
        dateAdded: { N: new Date().getTime().toString() },
      };
      if (releaseDate) {
        item.releaseDate = {
          N: new Date(releaseDate).getTime().toString(),
        };
      }

      return dbclient
        .send(
          new PutItemCommand(
            createParams({
              Item: item,
            }),
          ),
        )
        .then(() => {
          return NextResponse.json({ success: true });
        })
        .catch(async (err) => {
          // log error
          console.log('watchlist add movie', err);
          return NextResponse.json(
            { _message: 'Movie could not be added' },
            { status: 500 },
          );
        });
    })
    .catch((err) => {
      console.log('watchlist add movie lookup', err);
      return NextResponse.json(
        { _message: 'Movie could not be added' },
        { status: 500 },
      );
    });
}

// Only handles updating the watched status of a movie for now
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { username } = JSON.parse(
    decodeURIComponent(request.cookies.get('info')?.value || '{}'),
  );
  const { id } = await params;

  if (!(await checkHasAccess(id, username))) {
    return NextResponse.json(
      { _message: 'Watchlist does not exist or you do not have access' },
      { status: 403 },
    );
  }

  const { movie }: { movie: Partial<WatchlistMovie> } = await request.json();

  if (!isMediaId(movie?.tmdbId)) {
    return NextResponse.json(
      { _message: 'Valid movie ID is required' },
      { status: 400 },
    );
  }

  return dbclient
    .send(
      new UpdateItemCommand({
        TableName: TABLE_NAME,
        Key: {
          PK: { S: `MOVIE#${movie.tmdbId}` },
          SK: { S: `LIST#${id}` },
        },
        UpdateExpression: `SET #watched = :watched`,
        ExpressionAttributeNames: {
          '#watched': 'watched',
        },
        ExpressionAttributeValues: {
          ':watched': { BOOL: movie.watched || false },
        },
      }),
    )
    .then(() => {
      return NextResponse.json({ success: true });
    })
    .catch((err) => {
      console.log('watchlist update movie', err);
      return NextResponse.json(
        { _message: 'Movie could not be updated' },
        { status: 500 },
      );
    });
}

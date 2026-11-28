import assert from 'node:assert/strict';
import { test } from 'node:test';
import { convertTMDBResults, isMediaId } from './tmdb.ts';
import type { TMDBMovie, TMDBTV } from '../types/index.ts';

test('movie and TV identities remain distinct and map their own fields', () => {
  const movie = { id: 70793, title: 'Movie', overview: '', release_date: '2010-01-01', poster_path: null } as TMDBMovie;
  const show: TMDBTV = { id: 70793, name: 'Show', overview: '', first_air_date: '2020-01-01', poster_path: null };
  assert.deepEqual(convertTMDBResults([movie])[0], {
    id: '70793', title: 'Movie', overview: '', releaseDate: '2010-01-01', posterPath: '',
  });
  assert.deepEqual(convertTMDBResults([show], 'tv')[0], {
    id: 'tv:70793', title: 'Show', overview: '', releaseDate: '2020-01-01', posterPath: '',
  });
  for (const id of ['70793', 'tv:70793']) assert.equal(isMediaId(id), true);
  for (const id of [70793, 'tv:0', 'tv:70793/../../movie/1', 'movie:70793', '']) assert.equal(isMediaId(id), false);
});

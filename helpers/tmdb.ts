import type { TMDBMovie, TMDBMovieLookup, TMDBTV } from '@/types';

export const isMediaId = (id: unknown): id is string =>
  typeof id === 'string' && /^(?:tv:)?[1-9]\d*$/.test(id);

export const convertTMDBResults = (
  results: (TMDBMovie | TMDBTV)[],
  mediaType: 'movie' | 'tv' = 'movie',
): TMDBMovieLookup[] => {
  return results.map((result) => ({
    id: mediaType === 'tv' ? `tv:${result.id}` : String(result.id),
    title: 'name' in result ? result.name : result.title,
    overview: result.overview,
    releaseDate:
      ('first_air_date' in result ? result.first_air_date : result.release_date) || '',
    posterPath: result.poster_path || '',
  }));
};

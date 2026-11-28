import { convertTMDBResults, isMediaId } from '@/helpers/tmdb';
import { NextRequest, NextResponse } from 'next/server';

export async function GET(request: NextRequest) {
  const searchText = request.nextUrl.searchParams.get('search');
  const year = request.nextUrl.searchParams.get('year');
  const movieId = request.nextUrl.searchParams.get('movieId');

  if (!searchText && !movieId) {
    return NextResponse.json(
      { _message: 'Search value or Movie ID is required' },
      { status: 400 },
    );
  }

  if (movieId && !isMediaId(movieId)) {
    return NextResponse.json({ _message: 'Invalid movie ID' }, { status: 400 });
  }

  const headers = {
    accept: 'application/json',
    Authorization: `Bearer ${process.env.TMDB_READ_ACCESS_TOKEN}`,
  };

  try {
    if (movieId) {
      const mediaType = movieId.startsWith('tv:') ? 'tv' : 'movie';
      const id = mediaType === 'tv' ? movieId.slice(3) : movieId;
      const response = await fetch(`https://api.themoviedb.org/3/${mediaType}/${id}`, { headers });
      if (!response.ok) {
        return NextResponse.json({ _message: 'Movie lookup failed' }, { status: response.status });
      }
      return NextResponse.json({
        results: convertTMDBResults([await response.json()], mediaType),
      });
    }

    const query = new URLSearchParams({
      query: searchText || '',
      include_adult: 'false',
      language: 'en-US',
      page: '1',
    });
    const tvQuery = new URLSearchParams(query);
    if (year) {
      query.set('year', year);
      tvQuery.set('first_air_date_year', year);
    }
    const responses = await Promise.all([
      fetch(`https://api.themoviedb.org/3/search/movie?${query}`, { headers }),
      fetch(`https://api.themoviedb.org/3/search/tv?${tvQuery}`, { headers }),
    ]);
    if (responses.some((response) => !response.ok)) {
      throw new Error('TMDB search failed');
    }
    const [movies, shows] = await Promise.all(responses.map((response) => response.json()));
    return NextResponse.json({
      results: [
        ...convertTMDBResults(movies.results, 'movie'),
        ...convertTMDBResults(shows.results, 'tv'),
      ],
    });
  } catch (err) {
    console.log('movie search', err);
    return NextResponse.json(
      { _message: 'Movie search failed' },
      { status: 500 },
    );
  }
}

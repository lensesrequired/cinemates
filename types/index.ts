import { DurationOption, MoviePoolOption, PickOption } from '@/constants';

export type AuthProps = {
  authed: boolean;
  username: string;
  displayName: string;
};

export type Watchlist = {
  id: string;
  title: string;
  description?: string;
  manager: string;
  allowInvites?: boolean;
};

export type WatchlistMovie = {
  tmdbId: string;
  title: string;
  posterPath: string;
  addedBy: string;
  releaseDate?: number;
  dateAdded: number;
  watched?: boolean;
  personalWatched?: boolean;
};

export type MovieSummary = {
  rating?: number;
  notes?: string;
  priority?: 'low' | 'medium' | 'high';
  watched?: boolean;
  progress?: { season: number; episode: number };
};

export type MovieShareField = 'rating' | 'notes' | 'priority';

export type MovieDetails = {
  own: MovieSummary & { shared: MovieShareField[]; username: string; revision: string | null };
  members: (MovieSummary & { username: string; history: boolean })[];
  next?: number;
};

export type MovieViewing = { id: string; date: string };

export type TMDBMovieLookup = {
  id: string;
  overview: string;
  title: string;
  posterPath: string;
  releaseDate: string; // Can be an empty string or a date string
};

export type TMDBMovie = {
  id: number;
  overview: string;
  title: string;
  poster_path: string | null;
  release_date: string; // Can be an empty string or a date string
  adult: boolean;
  backdrop_path: string | null;
  genre_ids: number[];
  original_language: string;
  original_title: string;
  popularity: number;
  video: boolean;
  vote_average: number;
  vote_count: number;
};

export type TMDBTV = {
  id: number;
  overview: string;
  name: string;
  poster_path: string | null;
  first_air_date: string;
};

export type TMDBMovieResponse = {
  page: number;
  results: TMDBMovie[];
  total_pages: number;
  total_results: number;
};

export type InviteCode = {
  code: string;
  expiresAt: string;
};

export type WatchlistPick = {
  name: string;
  expiresAt: number;
  votingExpiresAt: number;
  watchlistId: string;
  pickType: PickOption;
  moviePool: MoviePoolOption;
  movie?: string;
};

export type PickExpiryOptions = { count: number; type: DurationOption };

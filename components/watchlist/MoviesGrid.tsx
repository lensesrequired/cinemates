import { MovieDetailsDialog } from '@/components/movie/DetailsDialog';
import { MediaTypeIcon } from '@/components/movie/MediaTypeIcon';
import { MovieModal } from '@/components/movie/Modal';
import { PosterDisplay } from '@/components/movie/PosterDisplay';
import { MOVIE_POSTER_DIMENSIONS } from '@/constants';
import { apiFetch } from '@/helpers/fetch';
import { WatchlistMovie } from '@/types';
import { useState } from 'react';
import AddIcon from '@mui/icons-material/Add';
import CheckBoxIcon from '@mui/icons-material/CheckBox';
import CheckBoxOutlineBlankIcon from '@mui/icons-material/CheckBoxOutlineBlank';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import DeleteIcon from '@mui/icons-material/Delete';
import RadioButtonUncheckedIcon from '@mui/icons-material/RadioButtonUnchecked';
import { Box, Button, Chip, Fab, Grid, Link, Skeleton, Typography } from '@mui/material';

type MoviesGridProps = {
  isLoading?: boolean;
  watchlistId: string;
  movies: WatchlistMovie[];
  reloadMovies: () => void;
  onWatchedChange: (tmdbId: string, watched: boolean | undefined) => void;
  setError: (error: string) => void;
};

export const MoviesGrid = ({
  isLoading,
  watchlistId,
  movies,
  reloadMovies,
  onWatchedChange,
  setError,
}: MoviesGridProps) => {
  const [selected, setSelected] = useState<string[]>([]);
  const [selecting, setSelecting] = useState(false);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [showMovieModal, setShowMovieModal] = useState<boolean>(false);
  const [detailsMovie, setDetailsMovie] = useState<WatchlistMovie>();

  const toggleSelection = (id: string) => {
    setSelected((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  const cancelSelection = () => {
    setSelected([]);
    setSelecting(false);
  };

  const onRemove = () => {
    if (!window.confirm(`Remove ${selected.length} selected ${selected.length === 1 ? 'title' : 'titles'} from this watchlist?`)) return;
    setIsDeleting(true);
    apiFetch(`/api/watchlist/${watchlistId}/movies/delete`, {
      method: 'POST',
      body: JSON.stringify({ movies: selected }),
    }).then(({ ok, data, error }) => {
      if (ok && data.success) {
        reloadMovies();
        cancelSelection();
      } else if (error) {
        setError(error);
      }
      setIsDeleting(false);
    });
  };

  return (
    <Box sx={{ pt: 3, pb: selecting ? 24 : 12, width: '100%' }}>
      {showMovieModal && (
        <MovieModal
          watchlistId={watchlistId}
          onClose={() => {
            setShowMovieModal(false);
          }}
          onSuccess={reloadMovies}
        />
      )}
      {detailsMovie && (
        <MovieDetailsDialog
          watchlistId={watchlistId}
          movie={detailsMovie}
          onClose={() => setDetailsMovie(undefined)}
          onWatchedChange={(watched) => onWatchedChange(detailsMovie.tmdbId, watched)}
        />
      )}
      <Box
        sx={{
          position: 'fixed',
          bottom: 20,
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 1000,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexWrap: 'wrap',
          gap: 1,
          width: 'max-content',
          maxWidth: 'calc(100% - 32px)',
          px: 2,
          py: 1,
          bgcolor: '#555',
          borderRadius: 3,
          boxShadow: 6,
        }}
      >
        {selecting ? (
          <>
            <Typography color="white" aria-live="polite" sx={{ mr: 1 }}>
              {selected.length} selected
            </Typography>
            <Button color="inherit" sx={{ color: 'white' }} disabled={!movies.length || isDeleting} onClick={() => setSelected(movies.map(({ tmdbId }) => tmdbId))}>
              Select all
            </Button>
            <Button color="inherit" sx={{ color: 'white' }} disabled={!selected.length || isDeleting} onClick={() => setSelected([])}>
              Clear selection
            </Button>
            <Fab
              size="small"
              color="error"
              aria-label="Remove selected titles"
              disabled={!selected.length || isDeleting}
              onClick={onRemove}
            >
              <DeleteIcon />
            </Fab>
            <Button color="inherit" sx={{ color: 'white' }} disabled={isDeleting} onClick={cancelSelection}>
              Cancel
            </Button>
          </>
        ) : (
          <>
            <Fab size="small" color="primary" aria-label="Add title" onClick={() => setShowMovieModal(true)}>
              <AddIcon />
            </Fab>
            <Button color="inherit" sx={{ color: 'white' }} disabled={!movies.length || isLoading} onClick={() => setSelecting(true)}>
              Select
            </Button>
          </>
        )}
      </Box>
      <Grid id="movie-grid" container spacing={2} mt={1}>
        {(isLoading ? Array(6).fill(null) : movies).map((movie, index) => (
          <Grid key={`watchlist-${movie?.tmdbId || index}`}>
            {movie ? (
              <Box sx={{ position: 'relative', width: MOVIE_POSTER_DIMENSIONS.width + 16 }}>
                <Button
                  aria-label={selecting ? `Select ${movie.title}` : `${movie.tmdbId.startsWith('tv:') ? 'TV show' : 'Movie'} details: ${movie.title}`}
                  aria-pressed={selecting ? selected.includes(movie.tmdbId) : undefined}
                  disabled={isDeleting}
                  onClick={() => selecting ? toggleSelection(movie.tmdbId) : setDetailsMovie(movie)}
                  sx={{ width: '100%', display: 'block', textTransform: 'none' }}
                >
                  <PosterDisplay
                    src={`https://image.tmdb.org/t/p/w500/${movie.posterPath}`}
                    altTitle={`${movie.title} poster image`}
                  />
                </Button>
                <Box sx={{ textAlign: 'center', pt: 0.5 }}>
                  <MediaTypeIcon id={movie.tmdbId} />
                  <Link
                    href={`https://www.themoviedb.org/${movie.tmdbId.startsWith('tv:') ? `tv/${movie.tmdbId.slice(3)}` : `movie/${movie.tmdbId}`}`}
                    target="_blank"
                  >
                    <Typography component="span">{movie.title}</Typography>
                  </Link>
                </Box>
                {selecting && (
                  <Box
                    aria-hidden="true"
                    sx={{ position: 'absolute', top: 8, left: 8, bgcolor: 'background.paper', borderRadius: '50%', p: 1, display: 'flex', pointerEvents: 'none' }}
                  >
                    {selected.includes(movie.tmdbId) ? <CheckBoxIcon color="secondary" /> : <CheckBoxOutlineBlankIcon />}
                  </Box>
                )}
                {movie.personalWatched !== undefined && (
                  <Chip
                    size="small"
                    icon={movie.personalWatched ? <CheckCircleIcon /> : <RadioButtonUncheckedIcon />}
                    label={movie.personalWatched ? 'Watched' : 'Not watched'}
                    color={movie.personalWatched ? 'secondary' : 'default'}
                    sx={{ position: 'absolute', top: 14, right: 14, pointerEvents: 'none', ...(!movie.personalWatched && { bgcolor: 'background.paper' }) }}
                  />
                )}
              </Box>
            ) : (
              <Box sx={{ p: 1 }}>
                <Skeleton
                  variant="rounded"
                  width={MOVIE_POSTER_DIMENSIONS.width}
                  height={MOVIE_POSTER_DIMENSIONS.height}
                />
                <Skeleton />
              </Box>
            )}
          </Grid>
        ))}
      </Grid>
    </Box>
  );
};

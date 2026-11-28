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
import VisibilityIcon from '@mui/icons-material/Visibility';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import { Box, Button, Fab, Grid, Link, Skeleton, Typography } from '@mui/material';

type MoviesGridProps = {
  isLoading?: boolean;
  watchlistId: string;
  movies: WatchlistMovie[];
  reloadMovies: () => void;
  setError: (error: string) => void;
};

export const MoviesGrid = ({
  isLoading,
  watchlistId,
  movies,
  reloadMovies,
  setError,
}: MoviesGridProps) => {
  const [selected, setSelected] = useState<string[]>([]);
  const [selecting, setSelecting] = useState(false);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [isUpdating, setIsUpdating] = useState<boolean>(false);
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

  const onWatch = () => {
    const selectedMovie = movies.find(({ tmdbId }) => tmdbId === selected[0]);
    if (!selectedMovie) return;
    setIsUpdating(true);
    apiFetch(`/api/watchlist/${watchlistId}/movie`, {
      method: 'PATCH',
      body: JSON.stringify({
        movie: { ...selectedMovie, watched: !selectedMovie.watched },
      }),
    }).then(({ ok, data, error }) => {
      if (ok && data.success) {
        reloadMovies();
        cancelSelection();
      } else if (error) {
        setError(error);
      }
      setIsUpdating(false);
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
        />
      )}
      <Box
        sx={{
          display: 'flex',
          position: 'fixed',
          left: 0,
          width: '100%',
          bottom: 20,
          zIndex: 1000,
          justifyContent: 'center',
          px: 1,
        }}
      >
        <Box
          sx={{
            display: 'flex',
            backgroundColor: '#555',
            padding: '8px',
            borderRadius: 10,
            gap: '10px',
            alignItems: 'center',
            flexWrap: 'wrap',
            justifyContent: 'center',
          }}
        >
          {selecting ? (
            <>
              <Typography color="white" aria-live="polite">{selected.length} selected</Typography>
              <Button color="inherit" sx={{ color: 'white' }} disabled={!movies.length || isDeleting || isUpdating} onClick={() => setSelected(movies.map(({ tmdbId }) => tmdbId))}>
                Select all
              </Button>
              <Button color="inherit" sx={{ color: 'white' }} disabled={!selected.length || isDeleting || isUpdating} onClick={() => setSelected([])}>
                Clear selection
              </Button>
              <Fab
                color="error"
                aria-label="Remove selected titles"
                disabled={!selected.length || isDeleting || isUpdating}
                onClick={onRemove}
              >
                <DeleteIcon />
              </Fab>
              <Fab
                aria-label="Toggle shared watched status"
                color="secondary"
                disabled={selected.length !== 1 || isDeleting || isUpdating}
                onClick={onWatch}
              >
                {movies.find(({ tmdbId }) => tmdbId === selected[0])?.watched ? (
                  <VisibilityOffIcon />
                ) : (
                  <VisibilityIcon />
                )}
              </Fab>
              <Button color="inherit" sx={{ color: 'white' }} disabled={isDeleting || isUpdating} onClick={cancelSelection}>
                Cancel
              </Button>
            </>
          ) : (
            <>
              <Fab color="primary" aria-label="Add title" onClick={() => setShowMovieModal(true)}>
                <AddIcon />
              </Fab>
              <Fab variant="extended" disabled={!movies.length || isLoading} onClick={() => setSelecting(true)}>
                Select
              </Fab>
            </>
          )}
        </Box>
      </Box>
      <Grid id="movie-grid" container spacing={2} mt={1}>
        {(isLoading ? Array(6).fill(null) : movies).map((movie, index) => (
          <Grid key={`watchlist-${movie?.tmdbId || index}`}>
            {movie ? (
              <Box sx={{ position: 'relative', width: MOVIE_POSTER_DIMENSIONS.width + 16 }}>
                <Button
                  aria-label={selecting ? `Select ${movie.title}` : `${movie.tmdbId.startsWith('tv:') ? 'TV show' : 'Movie'} details: ${movie.title}`}
                  aria-pressed={selecting ? selected.includes(movie.tmdbId) : undefined}
                  disabled={isDeleting || isUpdating}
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
                {movie.watched && (
                  <CheckCircleIcon
                    role="img"
                    aria-label="Marked watched for this list"
                    color="secondary"
                    sx={{ position: 'absolute', top: 14, right: 14, pointerEvents: 'none', bgcolor: 'background.paper', borderRadius: '50%' }}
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

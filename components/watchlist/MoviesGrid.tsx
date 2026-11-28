import { MovieDetailsDialog } from '@/components/movie/DetailsDialog';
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
import { Box, Button, Fab, Grid, IconButton, Skeleton, Typography } from '@mui/material';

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
  const [selected, setSelected] = useState<number[]>([]);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [isUpdating, setIsUpdating] = useState<boolean>(false);
  const [showMovieModal, setShowMovieModal] = useState<boolean>(false);
  const [detailsMovie, setDetailsMovie] = useState<WatchlistMovie>();

  const toggleSelection = (index: number) => {
    setSelected((current) =>
      current.includes(index) ? current.filter((i) => i !== index) : [...current, index],
    );
  };

  const onSelect = () => {
    setSelected(selected.length ? [] : movies.map((_, i) => i));
  };

  const onRemove = () => {
    setIsDeleting(true);
    apiFetch(`/api/watchlist/${watchlistId}/movies/delete`, {
      method: 'POST',
      body: JSON.stringify({ movies: selected.map((i) => movies[i].tmdbId) }),
    }).then(({ ok, data, error }) => {
      if (ok && data.success) {
        reloadMovies();
        setSelected([]);
      } else if (error) {
        setError(error);
      }
      setIsDeleting(false);
    });
  };

  const onWatch = () => {
    setIsUpdating(true);
    const selectedMovie = movies[selected[0]];
    apiFetch(`/api/watchlist/${watchlistId}/movie`, {
      method: 'PATCH',
      body: JSON.stringify({
        movie: { ...selectedMovie, watched: !selectedMovie.watched },
      }),
    }).then(({ ok, data, error }) => {
      if (ok && data.success) {
        reloadMovies();
        setSelected([]);
      } else if (error) {
        setError(error);
      }
      setIsUpdating(false);
    });
  };

  return (
    <Box sx={{ pt: 3, width: '100%' }}>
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
          width: '100%',
          bottom: 20,
          zIndex: 1000,
          justifyContent: 'center',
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
          }}
        >
          <Fab
            color="primary"
            aria-label="edit"
            onClick={() => setShowMovieModal(true)}
          >
            <AddIcon />
          </Fab>
          <Fab variant="extended" onClick={onSelect}>
            {selected.length ? 'Unselect All' : 'Select All'}
          </Fab>
          <Fab
            color="error"
            aria-label="delete"
            disabled={!selected.length || isDeleting}
            onClick={onRemove}
          >
            <DeleteIcon />
          </Fab>
          <Fab
            aria-label="Toggle shared watched status"
            color="secondary"
            disabled={selected.length !== 1 || isUpdating}
            onClick={onWatch}
          >
            {movies?.[selected?.[0]]?.watched ? (
              <VisibilityOffIcon />
            ) : (
              <VisibilityIcon />
            )}
          </Fab>
        </Box>
      </Box>
      <Grid id="movie-grid" container spacing={2} mt={1}>
        {(isLoading ? Array(6).fill(null) : movies).map((movie, index) => (
          <Grid key={`watchlist-${movie?.tmdbId || index}`}>
            {movie ? (
              <Box sx={{ position: 'relative', width: MOVIE_POSTER_DIMENSIONS.width + 16 }}>
                <Button
                  aria-label={`Movie details: ${movie.title}`}
                  onClick={() => setDetailsMovie(movie)}
                  sx={{ width: '100%', display: 'block', textTransform: 'none' }}
                >
                  <PosterDisplay
                    src={`https://image.tmdb.org/t/p/w500/${movie.posterPath}`}
                    altTitle={`${movie.title} poster image`}
                  />
                  <Typography component="span">{movie.title}</Typography>
                </Button>
                <IconButton
                  aria-label={`Select ${movie.title}`}
                  aria-pressed={selected.includes(index)}
                  onClick={() => toggleSelection(index)}
                  color={selected.includes(index) ? 'secondary' : 'default'}
                  sx={{ position: 'absolute', top: 8, left: 8, bgcolor: 'background.paper' }}
                >
                  {selected.includes(index) ? <CheckBoxIcon /> : <CheckBoxOutlineBlankIcon />}
                </IconButton>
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

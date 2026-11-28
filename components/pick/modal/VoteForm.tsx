import { MediaTypeIcon } from '@/components/movie/MediaTypeIcon';
import { usePickContext } from '@/components/pick/Context';
import { FormPage } from '@/components/pick/modal/index';
import { PickOption } from '@/constants';
import { apiFetch } from '@/helpers/fetch';
import { WatchlistMovie } from '@/types';
import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Autocomplete,
  AutocompleteProps,
  AutocompleteRenderInputParams,
  Box,
  Button,
  DialogActions,
  DialogContent,
  TextField,
} from '@mui/material';

type VoteFormProps = {
  onClose: () => void;
  watchlistId: string;
  movies: WatchlistMovie[];
  setFormPage: (page: FormPage) => void;
};

export const VoteForm = ({
  onClose,
  watchlistId,
  movies,
  setFormPage,
}: VoteFormProps) => {
  const {
    pickType,
    existingPick,
    setVotes: setSubmittedVotes,
  } = usePickContext();
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [disabled, setDisabled] = useState<boolean>(false);
  const [votes, setVotes] = useState<string[]>(['', '', '']);

  const availableMovies = useMemo(
    () =>
      movies.filter((movie: WatchlistMovie) => !votes.includes(movie.tmdbId)),
    [movies, votes],
  );

  const getMovieLabel = (id: string) => {
    const movie = movies.find(({ tmdbId }) => tmdbId === id);
    return movie?.title || '';
  };

  const renderOption: AutocompleteProps<string, false, false, false>['renderOption'] = (
    { key, ...props },
    id,
  ) => (
    <li key={key} {...props}>
      <MediaTypeIcon id={id} />
      {getMovieLabel(id)}
    </li>
  );

  const renderInput = (params: AutocompleteRenderInputParams, label: string, id: string) => (
    <TextField
      {...params}
      inputProps={{
        ...params.inputProps,
        'aria-label': id ? `${label}, ${id.startsWith('tv:') ? 'TV Show' : 'Movie'}` : label,
      }}
      slotProps={{
        input: {
          ...params.InputProps,
          startAdornment: <>{id && <MediaTypeIcon id={id} />}{params.InputProps.startAdornment}</>,
          type: 'search',
        },
      }}
      label={label}
    />
  );

  useEffect(() => {
    setDisabled(
      !availableMovies.length || pickType === PickOption.VOTING_RANKED
        ? votes.some((v) => !v)
        : !votes[0],
    );
  }, []);

  useEffect(() => {
    setDisabled(
      !availableMovies.length || pickType === PickOption.VOTING_RANKED
        ? votes.some((v) => !v)
        : !votes[0],
    );
  }, [availableMovies.length, pickType, setDisabled, votes]);

  const onSubmit = async () => {
    setIsLoading(true);
    const moviesIds = votes.filter((v) => v);
    apiFetch(`/api/watchlist/${watchlistId}/pick/${existingPick?.name}/vote`, {
      method: 'PUT',
      body: JSON.stringify({
        votes: moviesIds,
      }),
    }).then(({ ok, data, error }) => {
      if (ok && data.success) {
        setSubmittedVotes(moviesIds);
        setFormPage(FormPage.SUBMITTED_VOTES);
      } else {
        setError(error || 'Something went wrong. Please try again.');
      }
      setIsLoading(false);
    });
  };

  return (
    <>
      <DialogContent>
        <Box
          sx={{
            pt: 2,
            display: 'flex',
            flexDirection: 'column',
            gap: '1rem',
          }}
        >
          {error && <Alert severity="error">{error}</Alert>}
          {pickType === PickOption.VOTING_RANKED
            ? 'Vote for your top three choices (in order)'
            : 'Vote for your top movie or TV show for this pick'}
          <Autocomplete
            id="first-choice"
            value={votes[0]}
            onChange={(_, newValue: string | null) => {
              const newVotes = [...votes] as string[];
              newVotes[0] = newValue || '';
              setVotes(newVotes);
            }}
            options={[...availableMovies.map(({ tmdbId }) => tmdbId), ...votes.slice(0, 1).filter(Boolean)]}
            getOptionLabel={getMovieLabel}
            getOptionKey={(id) => id}
            renderOption={renderOption}
            renderInput={(params) => renderInput(params, 'First choice', votes[0])}
          />
          {pickType === PickOption.VOTING_RANKED && (
            <>
              <Autocomplete
                id="second-choice"
                value={votes[1]}
                onChange={(_, newValue: string | null) => {
                  const newVotes = [...votes] as string[];
                  newVotes[1] = newValue || '';
                  setVotes(newVotes);
                }}
                options={[...availableMovies.map(({ tmdbId }) => tmdbId), ...votes.slice(1, 2).filter(Boolean)]}
                getOptionLabel={getMovieLabel}
                getOptionKey={(id) => id}
                renderOption={renderOption}
                renderInput={(params) => renderInput(params, 'Second choice', votes[1])}
              />
              <Autocomplete
                id="third-choice"
                value={votes[2]}
                onChange={(_, newValue: string | null) => {
                  const newVotes = [...votes] as string[];
                  newVotes[2] = newValue || '';
                  setVotes(newVotes);
                }}
                options={[...availableMovies.map(({ tmdbId }) => tmdbId), ...votes.slice(2, 3).filter(Boolean)]}
                getOptionLabel={getMovieLabel}
                getOptionKey={(id) => id}
                renderOption={renderOption}
                renderInput={(params) => renderInput(params, 'Third choice', votes[2])}
              />
            </>
          )}
        </Box>
      </DialogContent>
      <DialogActions>
        <Button
          variant="contained"
          onClick={onSubmit}
          loading={isLoading}
          disabled={disabled}
        >
          Submit Votes
        </Button>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </>
  );
};

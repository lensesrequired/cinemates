import { apiFetch } from '@/helpers/fetch';
import type { MovieDetails, MovieShareField, MovieSummary, MovieViewing, WatchlistMovie } from '@/types';
import {
  Alert,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControl,
  FormGroup,
  FormControlLabel,
  FormLabel,
  Link,
  Radio,
  RadioGroup,
  Rating,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { FormEvent, useEffect, useState } from 'react';

const privacyLabels = {
  rating: 'Rating',
  notes: 'Note',
  priority: 'Priority',
  watched: 'Watched status',
  history: 'Viewing history',
} satisfies Record<MovieShareField, string>;

function History({ url, username, editable, privacyPending = false }: {
  url: string;
  username: string;
  editable: boolean;
  privacyPending?: boolean;
}) {
  const [viewings, setViewings] = useState<MovieViewing[]>([]);
  const [next, setNext] = useState<string>();
  const [date, setDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const read = async (before?: string) => {
    const params = new URLSearchParams({ history: username });
    if (before) params.set('before', before);
    const response = await apiFetch(`${url}?${params}`);
    if (!response.ok) {
      setError(response.error ?? 'Could not load viewing history');
      return;
    }
    setViewings((current) => before ? [...current, ...response.data.viewings] : response.data.viewings);
    setNext(response.data.next);
    setLoaded(true);
  };

  const load = async (before?: string) => {
    setBusy(true);
    setError('');
    await read(before);
    setBusy(false);
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (privacyPending) return;
    setBusy(true);
    setError('');
    const response = await apiFetch(url, { method: 'POST', body: JSON.stringify({ date }) });
    if (!response.ok) setError(response.error ?? 'Could not log viewing');
    else {
      setDate('');
      await read();
    }
    setBusy(false);
  };

  const remove = async (id: string) => {
    setBusy(true);
    setError('');
    const response = await apiFetch(`${url}?${new URLSearchParams({ viewing: id })}`, { method: 'DELETE' });
    if (!response.ok) setError(response.error ?? 'Could not remove viewing');
    else setViewings((current) => current.filter((viewing) => viewing.id !== id));
    setBusy(false);
  };

  return (
    <Stack alignItems="flex-start" spacing={1}>
      <Button
        aria-expanded={open}
        aria-label={`${open ? 'Hide' : 'Show'} ${editable ? 'your' : `${username}’s`} viewing history`}
        disabled={busy}
        onClick={() => {
          setOpen(!open);
          if (!open) void load();
        }}
      >
        {open ? 'Hide viewing history' : 'Show viewing history'}
      </Button>
      {open && (
        <>
          {error && <Alert severity="error">{error}</Alert>}
          {busy && <Typography role="status">Updating history…</Typography>}
          {loaded && !viewings.length && !next && <Typography>No viewing dates logged.</Typography>}
          {viewings.map(({ id, date }) => (
            <Stack key={id} direction="row" spacing={1} alignItems="center">
              <Typography component="time" dateTime={date}>{date}</Typography>
              {editable && <Button disabled={busy} aria-label={`Remove viewing on ${date}`} onClick={() => void remove(id)}>Remove</Button>}
            </Stack>
          ))}
          {next && <Button disabled={busy} onClick={() => void load(next)}>Load older viewings</Button>}
          {!loaded && error && <Button disabled={busy} onClick={() => void load()}>Retry</Button>}
          {privacyPending && <Typography>Save your history privacy change before logging a viewing.</Typography>}
          {editable && (
            <Stack component="form" direction="row" spacing={1} onSubmit={save}>
              <TextField type="date" label="Viewing date" slotProps={{ inputLabel: { shrink: true } }} required value={date} onChange={(event) => setDate(event.target.value)} />
              <Button type="submit" disabled={busy || !date || privacyPending}>Log viewing</Button>
            </Stack>
          )}
        </>
      )}
    </Stack>
  );
}

export function MovieDetailsDialog({ watchlistId, movie, onClose }: { watchlistId: string; movie: WatchlistMovie; onClose: () => void }) {
  const url = `/api/watchlist/${encodeURIComponent(watchlistId)}/movie/${encodeURIComponent(movie.tmdbId)}/details`;
  const [details, setDetails] = useState<MovieDetails>();
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [memberError, setMemberError] = useState('');

  const [draft, setDraft] = useState<MovieDetails['own']>();
  useEffect(() => {
    const controller = new AbortController();
    apiFetch(url, { signal: controller.signal }).then((response) => {
      if (controller.signal.aborted) return;
      if (response.ok) setDetails(response.data);
      else setError(response.error ?? 'Could not load movie details');
    });
    return () => controller.abort();
  }, [url]);

  const own = draft ?? details?.own;
  const change = (fields: Partial<MovieDetails['own']>) => {
    setSaved(false);
    if (own) setDraft({ ...own, ...fields });
  };
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!own) return;
    setSaving(true);
    setSaved(false);
    setError('');
    const response = await apiFetch(url, { method: 'PUT', body: JSON.stringify(own) });
    if (response.ok) {
      setDetails((current) => current && { ...current, own: response.data });
      setDraft(undefined);
      setSaved(true);
    } else setError(response.error ?? 'Could not save movie details');
    setSaving(false);
  };

  const loadMembers = async () => {
    if (details?.next === undefined || loadingMembers) return;
    setLoadingMembers(true);
    setMemberError('');
    const response = await apiFetch(`${url}?offset=${details.next}`);
    if (response.ok) {
      const page: MovieDetails = response.data;
      setDetails((current) => {
        if (!current) return current;
        const members = new Map(current.members.map((member) => [member.username, member]));
        for (const member of page.members) members.set(member.username, member);
        return { ...current, members: [...members.values()], next: page.next };
      });
    } else setMemberError(response.error ?? 'Could not load more member details');
    setLoadingMembers(false);
  };

  return (
    <Dialog open onClose={saving ? undefined : onClose} fullWidth maxWidth="sm" aria-labelledby="movie-details-title">
      <DialogTitle id="movie-details-title">{movie.title} — {movie.tmdbId.startsWith('tv:') ? 'TV show' : 'Movie'} details</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <Link href={`https://www.themoviedb.org/${movie.tmdbId.startsWith('tv:') ? `tv/${movie.tmdbId.slice(3)}` : `movie/${movie.tmdbId}`}`} target="_blank" rel="noreferrer">View on TMDB</Link>
          {error && <Alert severity="error">{error}</Alert>}
          {!details && !error && <Typography role="status">Loading movie details…</Typography>}
          {details && own && (
            <>
              <Stack component="form" spacing={1} onSubmit={save}>
                <Typography variant="h6" component="h3">Your details</Typography>
                <Typography variant="body2">Shared with members of watchlists containing this title unless marked private.</Typography>
                <FormControl component="fieldset">
                  <FormLabel component="legend">Rating</FormLabel>
                  <Stack direction="row" spacing={1} alignItems="center">
                    <Rating
                      name="movie-rating"
                      value={own.rating ?? null}
                      emptyLabelText="Not rated"
                      disabled={saving}
                      onChange={(_, rating) => change({ rating: rating ?? undefined })}
                    />
                    <Button size="small" disabled={saving || own.rating === undefined} onClick={() => change({ rating: undefined })}>
                      Clear rating
                    </Button>
                  </Stack>
                </FormControl>
                <FormControl component="fieldset" disabled={saving}>
                  <FormLabel component="legend">Priority</FormLabel>
                  <RadioGroup row name="priority" value={own.priority ?? ''} onChange={(event) => change({ priority: (event.target.value || undefined) as MovieSummary['priority'] })}>
                    <FormControlLabel value="" control={<Radio />} label="Not set" />
                    <FormControlLabel value="low" control={<Radio />} label="Low" />
                    <FormControlLabel value="medium" control={<Radio />} label="Medium" />
                    <FormControlLabel value="high" control={<Radio />} label="High" />
                  </RadioGroup>
                </FormControl>
                <FormControl component="fieldset" disabled={saving}>
                  <FormLabel component="legend">Watched status</FormLabel>
                  <RadioGroup row name="watched" value={own.watched === undefined ? '' : String(own.watched)} onChange={(event) => change({ watched: event.target.value ? event.target.value === 'true' : undefined })}>
                    <FormControlLabel value="" control={<Radio />} label="Not set" />
                    <FormControlLabel value="true" control={<Radio />} label="Watched" />
                    <FormControlLabel value="false" control={<Radio />} label="Not watched" />
                  </RadioGroup>
                </FormControl>
                <TextField label="Note" multiline minRows={2} value={own.notes ?? ''} disabled={saving} slotProps={{ htmlInput: { maxLength: 500 } }} onChange={(event) => change({ notes: event.target.value })} />
                <FormControl component="fieldset">
                  <FormLabel component="legend">Keep private</FormLabel>
                  <FormGroup row>
                    {(Object.keys(privacyLabels) as MovieShareField[]).map((field) => (
                      <FormControlLabel key={field} label={privacyLabels[field]} control={
                        <Checkbox size="small" checked={!own.shared.includes(field)} disabled={saving} onChange={(_, checked) => change({
                          shared: checked ? own.shared.filter((value) => value !== field) : [...own.shared, field],
                        })} />
                      } />
                    ))}
                  </FormGroup>
                </FormControl>
                <Button type="submit" variant="contained" disabled={saving} sx={{ alignSelf: 'flex-start' }}>Save details</Button>
                {saved && <Alert severity="success">Details saved.</Alert>}
              </Stack>
              <History
                url={url}
                username={own.username}
                editable
                privacyPending={own.shared.includes('history') !== details.own.shared.includes('history')}
              />
              <Divider />
              <Typography variant="h6" component="h3">Shared by watchlist members</Typography>
              {!details.members.length && (
                <Typography>{details.next === undefined ? 'No other members have shared details yet.' : 'No shared details on this page.'}</Typography>
              )}
              {details.members.map((member) => (
                <Stack key={member.username} spacing={0.5}>
                  <Typography variant="subtitle1" component="h4">{member.username}</Typography>
                  {member.rating !== undefined && <Typography>Rating: {member.rating} / 5</Typography>}
                  {member.notes !== undefined && <Typography sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{member.notes}</Typography>}
                  {member.priority !== undefined && <Typography>Priority: {member.priority}</Typography>}
                  {member.watched !== undefined && <Typography>{member.watched ? 'Watched' : 'Not watched'}</Typography>}
                  {member.history && <History url={url} username={member.username} editable={false} />}
                </Stack>
              ))}
              {memberError && <Alert severity="error">{memberError}</Alert>}
              {details.next !== undefined && (
                <Button disabled={loadingMembers} onClick={() => void loadMembers()}>
                  {loadingMembers ? 'Loading member details…' : 'Load more member details'}
                </Button>
              )}
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions><Button onClick={onClose} disabled={saving}>Close</Button></DialogActions>
    </Dialog>
  );
}

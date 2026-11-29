import { apiFetch } from '@/helpers/fetch';
import type { MovieDetails, MovieShareField, MovieSummary, MovieViewing, WatchlistMovie } from '@/types';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import RadioButtonUncheckedIcon from '@mui/icons-material/RadioButtonUnchecked';
import {
  Alert,
  Button,
  Checkbox,
  Chip,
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
  progress: 'TV progress',
  history: 'Viewing history',
} satisfies Record<MovieShareField, string>;

function History({ url, username, editable }: { url: string; username: string; editable: boolean }) {
  const [viewings, setViewings] = useState<MovieViewing[]>([]);
  const [next, setNext] = useState<string>();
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
        </>
      )}
    </Stack>
  );
}

export function MovieDetailsDialog({ watchlistId, movie, onClose, onWatchedChange }: { watchlistId: string; movie: WatchlistMovie; onClose: () => void; onWatchedChange: (watched: boolean | undefined) => void }) {
  const url = `/api/watchlist/${encodeURIComponent(watchlistId)}/movie/${encodeURIComponent(movie.tmdbId)}/details`;
  const [details, setDetails] = useState<MovieDetails>();
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [memberError, setMemberError] = useState('');

  const [draft, setDraft] = useState<MovieDetails['own']>();
  const [season, setSeason] = useState('');
  const [episode, setEpisode] = useState('');
  const [editingProgress, setEditingProgress] = useState(false);
  const [viewingDate, setViewingDate] = useState('');
  const [lastViewingRevision, setLastViewingRevision] = useState<string>();
  const [groupSeason, setGroupSeason] = useState('');
  const [groupEpisode, setGroupEpisode] = useState('');
  const [groupResult, setGroupResult] = useState<{ updated: number; skipped: number; failed: number }>();
  useEffect(() => {
    const controller = new AbortController();
    apiFetch(url, { signal: controller.signal }).then((response) => {
      if (controller.signal.aborted) return;
      if (response.ok) {
        setDetails(response.data);
        const progress = response.data.own.progress;
        setSeason(progress ? String(progress.season) : '');
        setEpisode(progress ? String(progress.episode) : '');
        setEditingProgress(Boolean(progress));
      }
      else setError(response.error ?? 'Could not load movie details');
    });
    return () => controller.abort();
  }, [url]);

  const own = draft ?? details?.own;
  const change = (fields: Partial<MovieDetails['own']>) => {
    setSaved(false);
    if (own) setDraft({ ...own, ...fields });
  };
  const dirty = Boolean(draft || viewingDate ||
    editingProgress !== Boolean(details?.own.progress) ||
    (editingProgress && (season !== String(details?.own.progress?.season ?? '') || episode !== String(details?.own.progress?.episode ?? ''))));
  const groupWatch = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (dirty || saving || loadingMembers) return;
    const isTv = movie.tmdbId.startsWith('tv:');
    const progress = { season: Number(groupSeason), episode: Number(groupEpisode) };
    if (isTv && (!Number.isSafeInteger(progress.season) || progress.season < 0 || !Number.isSafeInteger(progress.episode) || progress.episode < 1)) {
      setError('Enter a valid season and episode.');
      return;
    }
    if (!window.confirm(isTv
      ? `Advance every current watchlist member's personal progress to Season ${progress.season}, Episode ${progress.episode}? This affects their records across lists and never moves progress backwards.`
      : "Mark this movie watched in every current watchlist member's personal record? This affects their records across lists.")) return;
    setSaving(true);
    setError('');
    setSaved(false);
    setGroupResult(undefined);
    const response = await apiFetch(url, {
      method: 'POST',
      body: JSON.stringify(isTv ? { groupWatch: true, progress } : { groupWatch: true }),
    });
    if (response.ok) setGroupResult(response.data);
    else setError(response.error ?? 'Could not update group watch status.');
    const refreshed = await apiFetch(url);
    if (refreshed.ok) {
      setDetails(refreshed.data);
      onWatchedChange(refreshed.data.own.watched);
      const currentProgress = refreshed.data.own.progress;
      setSeason(currentProgress ? String(currentProgress.season) : '');
      setEpisode(currentProgress ? String(currentProgress.episode) : '');
      setEditingProgress(Boolean(currentProgress));
      setMemberError('');
    } else {
      setError('Could not refresh details after the group action. Close and reopen this panel before editing.');
      setDetails(undefined);
    }
    setSaving(false);
  };
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!own) return;
    setSaving(true);
    setSaved(false);
    setError('');
    const response = await apiFetch(url, {
      method: 'PUT',
      body: JSON.stringify({
        ...own,
        progress: editingProgress ? { season: Number(season), episode: Number(episode) } : undefined,
        viewingDate: viewingDate || undefined,
      }),
    });
    if (response.ok) {
      setDetails((current) => current && { ...current, own: response.data });
      onWatchedChange(response.data.watched);
      setDraft(undefined);
      if (viewingDate) setLastViewingRevision(response.data.revision);
      setViewingDate('');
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
          {groupResult && (
            <Alert severity={groupResult.failed ? 'warning' : 'success'} role="status">
              Updated: {groupResult.updated}. Skipped: {groupResult.skipped}. Failed: {groupResult.failed}.
              {groupResult.failed > 0 && ' Some members could not be updated.'}
            </Alert>
          )}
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
                      precision={0.5}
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
                {movie.tmdbId.startsWith('tv:') && (
                  <Stack spacing={1}>
                    <Typography component="h4">Last episode watched</Typography>
                    <Stack direction="row" spacing={1}>
                      <TextField label="Season" type="number" value={season} disabled={saving} required={editingProgress}
                        slotProps={{ htmlInput: { min: 0, step: 1 } }}
                        onChange={(event) => { setSeason(event.target.value); setEditingProgress(true); setSaved(false); }} />
                      <TextField label="Episode" type="number" value={episode} disabled={saving} required={editingProgress}
                        slotProps={{ htmlInput: { min: 1, step: 1 } }}
                        onChange={(event) => { setEpisode(event.target.value); setEditingProgress(true); setSaved(false); }} />
                      <Button disabled={saving || !editingProgress} onClick={() => { setSeason(''); setEpisode(''); setEditingProgress(false); setSaved(false); }}>Clear</Button>
                    </Stack>
                  </Stack>
                )}
                <TextField
                  type="date"
                  label="Viewing date (optional)"
                  helperText="Leave blank if you’re not logging a viewing."
                  slotProps={{ inputLabel: { shrink: true } }}
                  value={viewingDate}
                  disabled={saving}
                  onChange={(event) => {
                    setViewingDate(event.target.value);
                    setSaved(false);
                  }}
                />
                <TextField label="Note" multiline minRows={2} value={own.notes ?? ''} disabled={saving} slotProps={{ htmlInput: { maxLength: 500 } }} onChange={(event) => change({ notes: event.target.value })} />
                <FormControl component="fieldset">
                  <FormLabel component="legend">Keep private</FormLabel>
                  <FormGroup row>
                    {(Object.keys(privacyLabels) as MovieShareField[]).filter((field) => field !== 'progress' || movie.tmdbId.startsWith('tv:')).map((field) => (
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
              <History key={lastViewingRevision} url={url} username={own.username} editable />
              <Divider />
              <Stack component="form" spacing={1} onSubmit={groupWatch}>
                <Typography variant="h6" component="h3">Group watch</Typography>
                <Typography variant="body2">
                  Update every current watchlist member&apos;s personal record across lists.
                  {movie.tmdbId.startsWith('tv:') ? ' TV progress only advances; it never moves backwards.' : ' This marks the movie watched for everyone.'}
                  {' '}Notes, privacy choices and viewing history are unchanged.
                  {' '}Recently joined members may not appear immediately; retry shortly after they join.
                </Typography>
                {movie.tmdbId.startsWith('tv:') && (
                  <Stack direction="row" spacing={1}>
                    <TextField label="Group season" type="number" value={groupSeason} required disabled={saving}
                      slotProps={{ htmlInput: { min: 0, step: 1 } }} onChange={(event) => setGroupSeason(event.target.value)} />
                    <TextField label="Group episode" type="number" value={groupEpisode} required disabled={saving}
                      slotProps={{ htmlInput: { min: 1, step: 1 } }} onChange={(event) => setGroupEpisode(event.target.value)} />
                  </Stack>
                )}
                {dirty && <Typography variant="body2">Save your details before using the group action, or close and reopen to discard your changes.</Typography>}
                <Button type="submit" variant="outlined" disabled={saving || dirty || loadingMembers} sx={{ alignSelf: 'flex-start' }}>
                  {movie.tmdbId.startsWith('tv:') ? 'Update group progress' : 'Mark watched for group'}
                </Button>
              </Stack>
              <Divider />
              <Stack spacing={1}>
                <Typography variant="subtitle2" component="h3" color="text.secondary">Member details</Typography>
                {!details.members.length && (
                  <Typography variant="body2" color="text.secondary">
                    {details.next === undefined ? 'No other members have shared details yet.' : 'No shared details on this page.'}
                  </Typography>
                )}
                <Stack spacing={1.5} divider={<Divider />}>
                  {details.members.map((member) => (
                    <Stack key={member.username} spacing={0.5}>
                      <Stack direction="row" alignItems="center" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
                        <Typography variant="subtitle2" component="h4" sx={{ overflowWrap: 'anywhere' }}>{member.username}</Typography>
                        {member.watched !== undefined && (
                          <Chip
                            size="small"
                            variant="outlined"
                            color={member.watched ? 'success' : 'default'}
                            icon={member.watched ? <CheckCircleIcon /> : <RadioButtonUncheckedIcon />}
                            label={member.watched ? 'Watched' : 'Not watched'}
                          />
                        )}
                      {member.progress && <Typography variant="body2">Last watched: Season {member.progress.season}, Episode {member.progress.episode}</Typography>}
                      </Stack>
                      {(member.rating !== undefined || member.priority !== undefined) && (
                        <Stack direction="row" spacing={2} useFlexGap sx={{ flexWrap: 'wrap' }}>
                          {member.rating !== undefined && <Typography variant="body2" color="text.secondary">Rating: {member.rating} / 5</Typography>}
                          {member.priority !== undefined && <Typography variant="body2" color="text.secondary">Priority: {member.priority}</Typography>}
                        </Stack>
                      )}
                      {member.notes !== undefined && <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{member.notes}</Typography>}
                      {member.history && <History url={url} username={member.username} editable={false} />}
                    </Stack>
                  ))}
                </Stack>
                {memberError && <Alert severity="error">{memberError}</Alert>}
                {details.next !== undefined && (
                  <Button disabled={loadingMembers || saving} onClick={() => void loadMembers()} sx={{ alignSelf: 'flex-start' }}>
                    {loadingMembers ? 'Loading member details…' : 'Load more member details'}
                  </Button>
                )}
              </Stack>
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions><Button onClick={onClose} disabled={saving}>Close</Button></DialogActions>
    </Dialog>
  );
}

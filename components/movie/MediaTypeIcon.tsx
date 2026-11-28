import MovieOutlinedIcon from '@mui/icons-material/MovieOutlined';
import LiveTvOutlinedIcon from '@mui/icons-material/LiveTvOutlined';
import { Tooltip } from '@mui/material';

export const MediaTypeIcon = ({ id }: { id: string }) => {
  const isTv = id.startsWith('tv:');
  const Icon = isTv ? LiveTvOutlinedIcon : MovieOutlinedIcon;
  const label = isTv ? 'TV Show' : 'Movie';

  return (
    <Tooltip title={label}>
      <Icon fontSize="small" titleAccess={label} sx={{ verticalAlign: 'middle', mr: 1, flexShrink: 0 }} />
    </Tooltip>
  );
};

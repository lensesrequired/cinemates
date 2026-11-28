'use client';

import announcements from '@/announcements.json';
import CampaignIcon from '@mui/icons-material/Campaign';
import { Badge, Box, IconButton, Popover, Typography } from '@mui/material';
import { MouseEvent, useEffect, useState } from 'react';

const announcementVersion = JSON.stringify(announcements.map(({ date, title }) => [date, title]));
const storageKey = 'cinemates-announcements-seen';

export function Announcements() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [seenDate, setSeenDate] = useState('');

  useEffect(() => {
    try {
      setSeenDate(localStorage.getItem(storageKey) || '');
    } catch {
      // The menu remains usable when browser storage is unavailable.
    }
  }, []);

  const open = (event: MouseEvent<HTMLElement>) => {
    setAnchor(event.currentTarget);
    setSeenDate(announcementVersion);
    try {
      localStorage.setItem(storageKey, announcementVersion);
    } catch {
      // The announcement will be unread again on the next visit.
    }
  };

  const unread = announcements.length > 0 && announcementVersion !== seenDate;
  return (
    <>
      <IconButton
        onClick={open}
        aria-label={unread ? 'Announcements, new updates' : 'Announcements'}
        aria-haspopup="dialog"
        aria-expanded={Boolean(anchor)}
      >
        <Badge color="error" variant="dot" invisible={!unread}>
          <CampaignIcon />
        </Badge>
      </IconButton>
      <Popover
        open={Boolean(anchor)}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { role: 'dialog', 'aria-label': 'Announcements' } }}
      >
        <Box sx={{ p: 2, width: 320, maxWidth: '80vw' }}>
          <Typography variant="h6" gutterBottom>Announcements</Typography>
          {[...announcements].sort((a, b) => b.date.localeCompare(a.date)).map((announcement) => (
            <Box key={`${announcement.date}-${announcement.title}`} sx={{ mt: 2 }}>
              <Typography variant="subtitle1">{announcement.title}</Typography>
              <Typography variant="caption" color="text.secondary">{announcement.date}</Typography>
              <Typography variant="body2">{announcement.message}</Typography>
            </Box>
          ))}
        </Box>
      </Popover>
    </>
  );
}

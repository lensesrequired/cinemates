# Next.js Project

This project is built with [Next.js](https://nextjs.org), [React](https://react.dev), and [TypeScript](https://www.typescriptlang.org/).

## Setup Instructions

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Run the development server:**
   ```bash
   npm run dev
   ```
   - If you run into an error about requiring a canary version of `next`, also run
     ```bash
     npm install next@canary
     ```

3. **Set up environment variables:**

Create a `.env` file at the top-level and ask the repo owner for the secrets

4. **Open your browser:**
   Visit [http://localhost:3000](http://localhost:3000) to view the app.
   - You can also see the `swagger` for API testing at [http://localhost:3000/doc](http://localhost:3000/doc) 

Watchlists support both movies and TV shows. Search for either and add the
desired title; picks and votes can include both. Existing movie watchlists
remain available without a database migration.

Use **Select** on a watchlist to select titles by clicking their posters. Select
all, clear the selection, or remove selected titles. **Cancel** exits selection
mode without changes.

## Announcements

Add entries to `announcements.json` with a `date` in `YYYY-MM-DD` format, a
`title`, and a `message`. New entries trigger the unread indicator, including
multiple releases on the same day. Read status is stored locally in each browser.

## Basic File Structure

```
├── app/                # Main application pages and components
│   └── page.tsx        # Root page component
├── components/         # Reusable React components
├── public/             # Static assets (images, fonts, etc.)
├── styles/             # Global and modular CSS/SCSS files
├── types/              # TypeScript type definitions
├── package.json        # Project metadata and scripts
├── tsconfig.json       # TypeScript configuration
└── README.md           # Project documentation
```
Read more about the structure of the `app` directory [here](https://nextjs.org/docs/app/api-reference/file-conventions)

## Personal movie and TV show details

Open **Movie details** or **TV show details** from a watchlist poster to rate it from half a star to five
stars in half-star increments, add a note, set priority or watched status, or log viewing dates. These details follow
you across lists. New details are shared with current members of watchlists
that contain the title by default. Select rating, note, or priority under **Keep private**
and save to hide them. Watched status, TV progress, and viewing history are always
visible to those members, including previously recorded values. Watchlist posters show only your own watched status:
**Watched**, **Not watched**, or no badge if unset. Edit it in the details panel.
If some watched statuses cannot be loaded, the titles remain visible and
the watchlist shows a warning.
For TV shows, record the last season and episode watched in the details panel.
Progress can be cleared independently of watched status.

Any watchlist member can use **Group watch** in a title's details to mark a
movie watched for all current members, or enter a TV season and episode to
advance their progress. Confirm the action after reviewing its effect on
personal records across lists. TV progress never moves backwards. Notes, privacy
choices, and viewing history are unchanged. Save your own edits first, or close
and reopen the panel to discard them. The result reports updated, skipped, and
failed members; failures mean the action was only partially completed.
Recently joined members may be missed until the membership index catches up;
retry the action shortly after they join.

Enter an optional **Viewing date** before clicking **Save details** to log a
viewing and save your details and privacy choices together.

Summaries use `PK=MOVIE#<tmdbId>`, `SK=USER#<username>`. The watchlist loads only
your watched status; the details panel loads the remaining fields. Large lists
show member details in groups of ten; use **Load more member details** to see
the next group. Viewing dates are separate items loaded
on demand. If another tab saved your details first, reopen the panel before
saving. No new index or backfill is required.

## Additional Resources

- [Next.js Documentation](https://nextjs.org/docs)
- [React Documentation](https://react.dev)
- [TypeScript Handbook](https://www.typescriptlang.org/docs/)


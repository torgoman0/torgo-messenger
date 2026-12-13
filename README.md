# TorGo Messenger

Web chat app on the classic-messenger pattern: sign-in, buddy list with statuses, IM windows, Buzz, sounds, offline messages.

- Front end: static files (this folder) served by GitHub Pages.
- Backend: Supabase Postgres + REST (RPC functions only). Passwords are hashed in the browser with PBKDF2-SHA256 (150k rounds) and stored as hashes; the anon key can only call the `tg_*` functions and never reads the tables directly.
- Presence: the client heartbeats every 2s; a user counts as online while their last heartbeat is under 75s old.
- Offline messages: every message is stored; on sign-in the client pulls everything since the last message id, so messages sent while you were offline arrive when you open the app.

## Files
- `index.html` — markup (login window, buddy list, IM layer)
- `style.css` — the classic look
- `app.js` — all logic
- `config.js` — Supabase project URL + anon key

## Notes
- Polling interval is 2s; presence heartbeat rides on the same call.
- Change the app name in `index.html` (title, logo text) and in `app.js` (document.title).

## Backup and restore

`.relay/backup.py` writes a plain-SQL dump of the whole database (tables, constraints, indexes, sequences, functions, policies, triggers, data) to `/downloads/torgo-backups/torgo-YYYY-MM-DD.sql.gz`, then can prove it:

```
python3 .relay/backup.py                # dump only
python3 .relay/backup.py --restore-test # dump, restore into a scratch database, compare row counts, drop it
```

The database password comes from `TG_DB_PASSWORD` or `.relay/dbpass.txt` (mode 600, gitignored). The dump is plain SQL because the box's `pg_dump` is older than the server (14 vs 17) and refuses to run; `psql` replays it fine.

## Security notes

- Passwords: PBKDF2-SHA256 in the browser, only hashes stored.
- Sessions: 30 days when "remember" is checked, 12 hours otherwise; `tg_logout_all` closes every session for a user (Settings → Sessions).
- Limits: 60 messages/minute and 3 Buzz/minute per user, 10 friend requests/hour plus 20/day, 5 registrations/hour per username, login throttled and locked for 15 minutes after 5 failures.
- CSP meta tag in `index.html`: scripts only from the site and jsDelivr, connections only to the Supabase project.

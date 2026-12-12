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

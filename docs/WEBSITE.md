# Website

The site the server serves is the React app in `frontend/src`, built to `frontend/dist`. Routes are declared in `frontend/src/App.tsx`. The shell around the music pages is `frontend/src/components/Shell.tsx`.

## Gate

| Path | Screen | Who sees it |
| --- | --- | --- |
| `/welcome` | Landing with links to sign in and create an account | Anyone. Signed-in users are sent onward by later routes. |
| `/login` | Username, password, and an authenticator code when the account has TOTP | Anyone |
| `/signup` | Username, display name, password, optional email and avatar URL, optional invitation | Anyone, subject to registration settings |
| `/subscription` | Membership status, request button, history | Signed in, including people without Premium |
| `/account` | Display name, email, avatar | Signed in |
| `/admin` and `/admin/:section` | Administration | Signed in. The API rejects non-admins even if the page is opened. |
| `/` and the music routes below | The player shell | Signed in and allowed to hear music |

Anything else redirects to `/`.

While `GET /api/me` is in flight the screen shows the Muify mark and “Opening Muify…”. A stored session lets the shell appear before that call returns. A 401 drops the stored session.

## Music shell

`Shell` is the frame for every Premium route except admin, subscription, and account.

**Desktop sidebar:** Home, Explore, Library, Downloads, playlist list, recent plays, profile menu.

**Phone bottom bar:** the same four destinations, hidden while the search field has the keyboard open.

**Search** opens over the current page at `/search` and closes back to the page underneath.

**Player:** `PlayerBar` sits at the bottom on a wide screen. `MiniPlayer` sits above the phone navigation. Both open `/now`. Opening Now Playing from inside the shell keeps the previous page mounted underneath, so closing the player returns you to the same scroll position.

Space toggles play and pause unless focus is in a text field.

An offline banner appears when the browser reports `offline`. The Downloads badge counts active plus queued server jobs and refreshes about every eight seconds while the tab is visible.

A maintenance announcement from `/api/playback-settings` is shown in the shell when an administrator has set one.

## Pages

### Home — `/`

`pages/Home.tsx`. Loads `/api/home`.

- Greeting and display name
- Hero card for the first album or song on the shelf
- Weekly cards that group the library by album, or by artist when a song has no album
- Daily mix and recently played rows
- Playlist chips and a short stats strip

Play on a row starts that song in the context of the list.

### Explore — `/explore`

`pages/Search.tsx` (`Explore`). Loads `/api/explore`: featured or recently added ready tracks, followed artists, and a few discovery rows drawn from the stored catalog.

### Search — `/search`

Same file, `SearchPage`.

- Empty query shows nothing from the network.
- Typed text calls `/api/search?q=`. Results are split into songs already on the server and external songs, artists, and albums.
- A pasted YouTube link or 11-character id is sent as the query. The server resolves that one video instead of running a catalogue search.
- Choosing an external song enqueues a download and the player waits until the file is ready.
- `scope=local` exists on the API for library-only search. The page uses the combined search.

### Library — `/library`

`pages/Library.tsx`. Loads the user’s shelf from `/api/tracks`. Songs can be grouped by artist or album in the page. Removing a song calls `DELETE /api/tracks/{id}`, which removes it from that user. The file is deleted only when nobody else’s library, playlist, or favourite still points at it and no job is active.

### Favourites — `/favourites`

Same file, `FavouritesPage`. Lists `GET /api/favourites`. The heart on a track row toggles `POST /api/favourites/{id}`.

### Downloads — `/downloads`

`pages/Downloads.tsx`. Polls `/api/downloads` and shows queued, running, failed, and finished jobs with progress, speed, and ETA. Cancel calls `DELETE /api/downloads/{id}`. Retry calls `POST /api/downloads/{id}/retry`.

This page is the server queue. Saving a file onto the device is a separate control on the player and uses the Cache API (`offline.ts`), not this list.

### Playlists — `/playlist/:id`

`pages/More.tsx` (`PlaylistPage`). Shows one playlist, plays it, and removes tracks. Creating a playlist is the plus control in the shell, which `POST`s `/api/playlists`.

### Album — `/album/:name`

`AlbumPage`. The name is the album string stored on the tracks. `GET /api/albums/{name}` returns those tracks.

### Artist — `/artist/:name`

`ArtistPage`. `GET /api/artists/{name}` returns matching tracks and whether the listener follows that artist. Follow and unfollow call `/api/follows`.

### Now playing — `/now`

`NowPlaying`. Large artwork, transport, seek bar with buffered ranges, shuffle, repeat, favourite, save-on-device, and queue entry. The seek bar is `SeekBar` in `PlayerBar.tsx`. Device save uses `offline.ts` and is hidden or rejected when the admin has turned offline saves off.

### Queue — `/queue`

`QueuePage`. Shows `usePlayer` queue order, including the shuffled order, and removes items.

### Stats — `/stats`

`StatsPage`. Uses the stats block from `/api/me` and `/api/home`: plays, listened time, library size, favourites, playlists.

### Settings — `/settings`

`SettingsPage`. Volume and auto-download preference through `GET` and `PATCH /api/settings`. Volume also updates the live player.

### Profile — `/profile`

`ProfilePage` plus the profile menu in `Premium.tsx`. Shows the account, membership badge, links to account and subscription, and log out.

### Subscription and account

`components/Premium.tsx`.

- `SubscriptionPage` reads `/api/subscription/status`, submits `/api/subscription/request`, and lists `/api/subscription/history`.
- `SubscriptionMonitor` listens for a `muify-subscription-required` event. `api.ts` fires that event on a 403 with that exact error, then the monitor refreshes the user and the player stops if access is gone.
- `AccountPage` reads and patches `/api/account`.
- `ProfileMenu` is the header menu. `placeProfileMenu` keeps it on screen.

### Administration — `/admin` and `/admin/:section`

`pages/Admin.tsx` is loaded only when the route is opened. Sections match the sidebar:

| Section | What you do there |
| --- | --- |
| Overview | Health, worker, storage, live counters |
| Analytics | Plays, users, storage, bandwidth, download outcomes |
| Settings | Typed limits, grouped the same way as `admin_settings.SPECS` |
| Imports | Paste up to 50 video URLs |
| Library | Search tracks, edit metadata, hide, feature, delete, reimport |
| Jobs | Queue, priority, cancel, retry |
| Users | Create, role, suspend, ban, quotas, delete |
| Sessions | List and revoke sessions for a user |
| Invitations | Create and revoke single-use invites |
| Catalog | Rename an artist or album string across tracks |
| Playlists | List and delete any playlist |
| Logs | Search audit events |
| Notifications | Read and resolve alerts |
| Storage | Usage, cleanup, integrity |
| Backups | Create, verify, download a database backup |
| Security | TOTP enrollment for the admin |
| Subscribers | `pages/Subscribers.tsx`: grant, approve, reject, revoke, extend, bulk actions |
| Audio scan | Start and read storage scans |

The page polls the section it is showing. Empty, loading, and error states are inline. Destructive actions ask for confirmation in the panel.

## Player behavior the pages share

All of this lives in `frontend/src/player.ts` and is used by every page through `usePlayer`.

- One audio element for the whole visit. Route changes do not recreate it.
- Queue, index, shuffle, repeat, and volume persist in `localStorage` under `muify-player`.
- If a song has no `streamUrl` yet, the player enqueues it and polls the track until it is ready or the job fails.
- A playback error refreshes the track (new stream token) and loads again.
- The next ready song can be prefetched when the admin enables prefetch. The prefetch is a short byte range and counts as a stream lease.
- Lock-screen controls use the Media Session API.
- `stopForAccess` clears the element when Premium access disappears.

## Offline on the device

`offline.ts` stores chosen tracks in the Cache API under a device cache and remembers metadata in `localStorage`. `deviceAudioUrl` returns a blob URL the player can use when the network file is not required. The service worker in `frontend/public/sw.js` caches the app shell and shows a “Muify updated” notification. It does not cache every song by itself. Song files are saved only when the listener asks.

## Updates

`UpdateBar` watches `GET /api/updates` (server-sent events of the frontend asset hash) and `GET /api/version`. When the build changes it can ask for notification permission, subscribe with `POST /api/push/subscribe`, and offer a reload. `version.ts` reads the current page revision and reloads the app.

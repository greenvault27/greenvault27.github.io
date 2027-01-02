# Green Vault

Your own cloud storage for video, with client review. Upload footage and cuts, organise them in projects,
send a link, and get comments pinned to the exact frame.

- A sidebar with home, search across projects, files and comments (press `/`), notifications, settings, and upload from anywhere. On phones it becomes a bar along the bottom.
- Files of any type up to 5 TB each, uploaded in parts. A dropped connection resumes; adding the same file again picks up where it stopped.
- Projects, nested folders, whole-folder upload, drag to move, versions, trash with restore.
- Frame-accurate player with timecode, drawing on the picture, replies, resolved comments, and private notes only you see.
- Share links with a watermark (the first letter of your name, drawn over the picture while watching), an optional password, end date, and separate switches for comments, approval and downloads. Clients need no account.
- Copy link is for people with an account: they log in or sign up, then see it under their own name.
- Duplicate, Move and Copy to, for files and folders. Copies share the stored file, so they take no extra room, and it is only deleted with the last copy.
- Folders, or several things at once, download as one ZIP.
- On the website, the original is always kept byte for byte. Lighter copies (1080p, 720p and 360p, as needed) are made in the browser while it uploads, and the player picks one to suit the screen and connection, or you choose. Links without downloads give out the original only when no copy is as sharp.
- Videos download as the original or as a smaller MP4. Ready copies come down at once; where there are none, they are made when asked for: in the browser on the website, by ffmpeg on your own server.
- A side area in every project with its folders as a tree, and everything in it grouped by type.
- Any picture can be a project cover. It is shrunk to 720 by 720, moves with a sense of depth (`public/js/living.js`), and is deleted once it is no longer the cover.
- Plans on the website: Free 5 GB, Standard 100 GB, Pro 500 GB with room for one invited person, Max 1 TB with room for two. Payments go through Creem, and open once its API key is saved as the secret `CREEM_KEY`; the products and webhook are then made automatically (`supabase/functions/billing`). With a test key only the first account can try it out.
- People invited into a vault use their own login. They can do everything except delete stored files for good, billing, branding and members.
- Settings in one place: branding for client pages (logo, header image, colour), usage, storage, what new share links start with, and more.
- Dark and light, and ten languages. The wording lives in `scripts/words-*.txt`; after changing it, run `node scripts/build-words.js`.
- 1080p copies are made automatically for files browsers can't play (ProRes, HEVC, MXF, 4K). Originals are never changed.

## Try it on a computer

Needs Node 22 or newer and ffmpeg.

```bash
npm ci
cp .env.example .env   # then set ADMIN_PASSWORD
npm start
```

## Put it online

**The quick way.** On a fresh Ubuntu server, run:

```bash
git clone https://github.com/greenvault27/greenvault27.github.io green-vault && cd green-vault && sudo bash deploy/install.sh
```

It sets up https, makes a password, and prints the address. Files are kept on the server's own disk. Allow ports 80 and 443 in your provider's network settings. To update later, run `git pull && sudo bash deploy/install.sh` in the same folder; your files and settings are kept.
Files on one server's disk have no second copy, so keep your originals somewhere else too.

Many providers, Oracle Cloud included, have a "cloud-init script" box when you create the server. Paste this there and you never need a terminal.
Choose your own password first (12 or more letters, numbers, dots, dashes or underscores), and don't use it anywhere else:

```bash
#!/bin/bash
export ADMIN_PASSWORD='change-this-password' OWNER_NAME='Your name'
git clone https://github.com/greenvault27/greenvault27.github.io /opt/green-vault && bash /opt/green-vault/deploy/install.sh
```

The address is `https://` followed by the server's public IP with dashes, then `.sslip.io`: for 203.0.113.7 it is `https://203-0-113-7.sslip.io`.

**The large way**, for terabytes: put the files in a bucket instead.

**1. Bucket.** Cloudflare R2 suits video because it doesn't charge for downloads; any S3-compatible service works.
Create a bucket, keep it private, and create an API token that can read and write it. Fill in the `S3_` settings, then run:

```bash
npm run storage:check
```

It tests the bucket and sets the rule that lets browsers upload to it. If the token isn't allowed to set the rule, it prints the text to paste into the bucket's CORS settings.

**2. Server.** Any host that runs a Docker container with a persistent disk. The disk is mounted at `/data`.

```bash
docker build -t green-vault .
```

```bash
docker run -d --name green-vault --restart unless-stopped --env-file .env -p 3000:3000 -v green-vault-data:/data green-vault
```

Put it behind https (Caddy, or the host's own), set `APP_URL` to the https address, and set `TRUST_PROXY=true`.
Run one copy only: the database is a single file on that disk.

Making 1080p copies is the heavy part. Allow at least 2 CPUs, plus free disk for the copy being made (up to about 5 GB per hour of video), or set `TRANSCODE=false`.

## Good to know

- Keep the `/data` disk. It holds projects, comments and links. With a bucket, a daily copy of the database is saved under `backups/` (the last 14 are kept).
  To restore one, stop the app and put it at `/data/green-vault.db`, deleting any `green-vault.db-wal` and `green-vault.db-shm` beside it.
- Turning downloads off removes the button and blocks the original. Anyone who can watch a video can still record it or save the stream.
- Changing `ADMIN_PASSWORD` signs out every device.
- Trash is deleted forever after 30 days (`TRASH_DAYS`), and unfinished uploads after 7 days without progress.

## Three versions, one interface

`public/` is the interface. What it talks to depends on where it runs:

| Version | Data and files | Built into |
|---|---|---|
| Your own server | `server/` | runs as it is |
| Website with sign-up, no server | Supabase: `cloud/`, `hosted/js/backend.js`, `supabase/` | `dist-cloud/` |
| Page on claude.ai | that page's own storage: `hosted/` | `dist/` |

```bash
npm run build:hosted
```

**The website version** is plain files, so any static host works, such as GitHub Pages. To set it up:

1. Create a Supabase project, run the files in `supabase/migrations/` in order, and deploy the functions in `supabase/functions/` with JWT checking off (`signup` runs before anyone is signed in, and `review` answers clients who have no account and does its own checks).
2. Put the project's URL and publishable key in `cloud/config.js`. Both are meant to be public.
3. In Supabase, set Authentication → URL Configuration → Site URL to the website's address, so links in emails work.
4. Publish `dist-cloud/` to any static host. For GitHub Pages, run `bash scripts/publish-site.sh`, then choose the `gh-pages` branch in the repository's Settings → Pages.

Anyone can make an account, each with a private vault of their own, protected by row level security. The `signup` function emails a code first, and an address only becomes an account once that code comes back; accounts can't be made any other way. This needs the mailbox below. Until it is set up, only the very first account can be made. Storage is shared out in `private.settings`: `room` is what each account gets, `others` what all accounts besides the first get together, and `whole` what there is, all in bytes.

**Google** (optional): make an OAuth client ID (type: web application) in Google Cloud with the site's address as an authorized JavaScript origin, and publish the app there so anyone may use it. Put the ID in `cloud/config.js`, and in the database with `insert into private.settings values ('google_client_id', '...')`. The client secret isn't used. People can then sign up and log in with one tap and no code, review links offer "Continue as", and a link can ask who someone is before it opens. Only Gmail and Google Workspace addresses can sign up this way, because Google doesn't vouch for the owner of any other address.

**Email** (needed for sign-up and forgotten passwords): set two secrets on the Supabase project, `MAIL_USER` (a Gmail address) and `MAIL_PASS` (an app password for it). The owner is told about client comments and decisions, and clients who leave an email are told about replies. Set `SITE_URL` if the site is not at the default address, or `MAIL_SERVER` (`host:465`) to use another mailbox. With a mail service, `MAIL_USER` is the name it gives you and `MAIL_FROM` the address people see. Mail from a domain of your own, with SPF, DKIM and DMARC set up at such a service, is far less likely to land in spam than mail from a new Gmail address.

**Passwords** only change after proof of who someone is: the current password, a code or a link sent by email. A trigger on `auth.users` refuses anything else, so a stolen login can't take over an account.

Clients open review links without an account. They never reach the database: `supabase/functions/review` checks each request against the link.
Turning downloads off hides the button, but anyone who can watch a video can still save the stream.

Without the big storage, big videos upload in two steps: a light 540p copy first, so they can be watched and shared within seconds, then the full-quality file takes its place. A 3-second preview is made for playing on cards.

On Supabase's free plan each file can be up to 50 MB and the vault about 1 GB. With the big storage below, a file can be as large as the room that is left: it goes up in parts, several at once, and a video that needs converting is already on its way while it is being made.

**More room** (optional): new files can go to a private Backblaze B2 bucket instead. In a Backblaze account used only for this, create an application key with Read and Write access to all buckets, then give the Supabase project two secrets: `B2_KEY_ID` and `B2_KEY`. (A key for a single bucket isn't allowed to set the rules below.) The rest happens by itself the next time someone opens the site: the function makes a private bucket whose name starts with `green-vault`, lets the website's address use it, makes deleted files really go after a day, and tries it out. `{"action":"status"}` sent to the `files` function says whether it worked, or which step didn't.

`supabase/functions/files` signs a link for each file and counts its size first, so the total stays under `big_whole` in `private.settings` (9.5 GB, a little below what Backblaze gives for free). `big_room` is each account's share and `big_others` what everyone besides the first account gets together. Files stored before the bucket was added stay where they are and keep working. Take care not to remove the secrets afterwards.

## Tests

```bash
npm test
```

They need ffmpeg and use local disk. With the `S3_` settings present they run against that bucket, so use an empty test bucket.

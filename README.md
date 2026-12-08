# Street Tape

Street Tape is a daily photo log for street-spotted cars. Its GitHub Pages site runs from the `docs/` directory. The starter spots use generated photos and fictional handles.

## Run locally

Run `python3 -m http.server 8000 --directory docs` and visit `http://localhost:8000/`. Demo posts, likes and saves are kept in the browser’s IndexedDB.

## Enable the shared community

1. Create or select a dedicated Supabase project. Run [backend/schema.sql](backend/schema.sql) in its SQL Editor once. This sets up the feed, reactions, upload bucket and daily rule.
2. In Supabase Auth, enable Email sign-in and email confirmation. Set the Pages URL as the Site URL and an allowed redirect URL. Configure a custom SMTP sender before inviting public signups.
3. Add the project URL and **public publishable key** to [docs/config.js](docs/config.js). Commit and push to the Pages source branch. Keep service-role keys and passwords out of the repository.
4. Sign up with two test accounts. With the first account, post a photo and check that a second upload is blocked even on another device. With the second account, verify that the first photo is visible and that the account can post independently.

Posts use the server's Pacific calendar date. A unique database constraint on account and date enforces one post per day, including simultaneous uploads. Images are resized and re-encoded before upload. Posted photos, handles, captions and typed locations appear in the public feed. Account emails and saved spots are private.

The self-hosted Supabase browser bundle is version 2.120.0. Google Fonts license files and the Supabase license are in `docs/assets/`.

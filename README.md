# Street Tape

Street Tape is a daily photo log for street-spotted cars. The [live site](https://alohalegend.github.io/street-tape/) runs from the `docs/` directory on GitHub Pages. The archive features real photographs. Each spot's comments panel links to the original photos and credits their photographers and licenses.

## Run locally

Run `python3 -m http.server 8000 --directory docs` and visit `http://localhost:8000/`. Set `browserTestMode` in [docs/config.js](docs/config.js) to use the camera and test posting without an account. Test posts, likes and saves are stored in IndexedDB.

## Enable the shared community

1. Create or select a dedicated Supabase project. Apply [backend/schema.sql](backend/schema.sql), [backend/carousel.sql](backend/carousel.sql), and [backend/beta.sql](backend/beta.sql) in that order. These set up posts, carousels, reactions, comments, and individual spot links.
2. In Supabase Auth, set the Pages URL as the Site URL and an allowed redirect URL. For the invite-only beta, keep email sign-in enabled and public signup disabled. Create a separate confirmed beta account for each tester and deliver its credentials privately. Beta testers use synthetic login addresses until an email sender is configured.
3. Set `browserTestMode` to false and add the project URL and **public publishable key** to [docs/config.js](docs/config.js). Commit and push to the Pages source branch. Keep service-role keys and passwords out of the repository.
4. Sign in with two confirmed test accounts. With the first account, post a photo and check that a second upload is blocked even on another device. With the second account, verify that the first photo is visible and that the account can post independently.

Public signup can be enabled later through a configured email sender or Discord. For Discord, register the Supabase Auth callback URL with Discord, configure the Discord provider in Supabase, and enable `discordSignIn` in the site config.

Posts use the server's Pacific calendar date and each can have up to four portrait photos. A unique database constraint on account and date enforces one post per day, including simultaneous uploads. Images are resized and re-encoded before upload. Anyone with the site link can read spots and comments. Invited accounts can post, like, and comment. Account emails and saved spots are private.

The self-hosted Supabase browser bundle is version 2.120.0. Google Fonts license files and the Supabase license are in `docs/assets/`.

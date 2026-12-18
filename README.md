# Derrick Kempf — A Daily Record (Sanity edition)

A rebuild of [derrickkempf.art](https://derrickkempf.art) on **Next.js 16 + Sanity**. The old site was a Vite SPA with a Supabase backend and an in-page owner editor. This version keeps the same design (CSS, fonts, layout logic) and moves all editing into an embedded **Sanity Studio at `/studio`**.

| Old | New |
| --- | --- |
| `#/` feed | `/` |
| `#/work` | `/work` |
| `#/p/<slug>` | `/work/<slug>` |
| `#/about` | `/about` |
| `#login` (owner mode) | `/login` (post from the site) and `/studio` (everything else) |

Old hash links redirect automatically (`components/HashRedirect.tsx`).

## Content model (`sanity/schemaTypes`)

- **Day**: one per date. `items[]` can hold:
  - **Image**: caption, tags, linked Work, Fourthwall product
  - **Text** / **Quote**: rich text with bold, italic, and links
  - **Link card**, **Video** (YouTube/Vimeo), **Work card**, **Saved card**

  Each item has an optional **Position** (left/top/width in % of the canvas). Leave it empty and the item is auto-placed in the masonry columns.
- **Work**: title, slug, subtitle, rich body (headings, quotes, inline or floated images, pull quotes), and an image list with `regular | wide | full | gallery | slider` modes.
- **Saved card**: a reusable item you can drop into any day.
- **About** (singleton): photo and body.
- **Site settings** (singleton): wordmark, tagline, feed headline, SEO and share image, footer link, and the Fourthwall shop URL and storefront token.

## Posting from the site

Log in at **`/login`** with `ADMIN_PASSWORD`. While you're logged in, the site shows:

- a large **+** button (bottom right) that opens a file picker
- a **drop zone**: drag images anywhere onto the page, or paste one with ⌘V
- an owner bar (bottom left): **Connections**, **Studio**, **Log out**

Visitors never see any of it.

### The composer

| Field | What it does |
| --- | --- |
| Images | Drag to reorder. Each one has an optional caption, which is also used as alt text. |
| Post | The main text. Shows a live X character count when X is on. |
| Format (2+ images) | **Individual posts**: each image is its own post. **Carousel**: one post with every image. **Thread**: one image per post, chained on X. |
| Tags | Become hashtags on every network and tags on the site. |
| People | Click a name to set that person's X and Instagram handles (saved in this browser for next time). X gets @mentions, Instagram gets real photo tags, and LinkedIn and YouTube list people by name. The site stores the names. |
| Post to | Site, X, Instagram, LinkedIn, YouTube. Your selection is remembered. |

After you hit Publish, each channel shows its own progress and a link to the finished post. A channel that fails can be retried without uploading again. Links to the social posts are saved on the feed item and shown as **Also on** in the image detail view.

How each format lands on each network:

| | Individual | Carousel | Thread |
| --- | --- | --- | --- |
| **Site** | added to today's entry | same | same |
| **X** | one post per image | 4 images per post, extras threaded | one image per post, chained |
| **Instagram** | one post per image | carousel (up to 10 per post) | carousel |
| **LinkedIn** | one post per image | multi-image post | multi-image post |
| **YouTube** | one Short per image | one slideshow Short | one slideshow Short |

YouTube has no API for image posts, so the browser renders a vertical 1080×1920 Short from your images (a slow push-in over a blurred backdrop, 6 s for one image, ~3.5 s each for more) and uploads it straight to YouTube. **Keep the tab open while it renders.**

### One-time setup

1. Add the env vars from `.env.example` to Vercel: `SITE_URL`, `ADMIN_PASSWORD`, `SESSION_SECRET` (`openssl rand -base64 48`) and `SANITY_WRITE_TOKEN` (Editor token).
2. Create a developer app on each network you want (below), using the callback URL `https://derrickkempf.art/api/connect/<network>/callback`, and add its keys to Vercel.
3. Open **/connections** and click **Connect** for each network.

Logins are stored encrypted in Sanity (document `secrets.social`, which isn't publicly readable).

**X** (`x`): [developer.x.com](https://developer.x.com) → Projects & Apps → your app → *User authentication settings*: OAuth 2.0, type **Web App**, permissions **Read and write**. Callback: `…/api/connect/x/callback`. Keys: `X_CLIENT_ID`, `X_CLIENT_SECRET`. Posting through the X API is billed by X under your developer plan.

**Instagram** (`instagram`): the account must be a **Professional** account (Business or Creator). In [developers.facebook.com](https://developers.facebook.com), create an app with the **Instagram API with Instagram login** use case and add the permissions `instagram_business_basic` and `instagram_business_content_publish`. Under *Business login settings*, add the redirect URL `…/api/connect/instagram/callback`. While the app is in development mode, add your Instagram account as an **Instagram tester** (App roles) and accept the invite in Instagram. Keys: `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET`, the *Instagram* app ID and secret shown on that page, not the Facebook ones. Instagram takes JPEGs between 4:5 and 1.91:1, so images are converted and center-cropped to fit.

**LinkedIn** (`linkedin`): at [linkedin.com/developers](https://www.linkedin.com/developers/apps), create an app (LinkedIn requires a Company Page to attach it to) and add the products **Share on LinkedIn** and **Sign In with LinkedIn using OpenID Connect**. Under *Auth*, add the redirect URL `…/api/connect/linkedin/callback`. Keys: `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`. Posts go to your personal profile. LinkedIn logins last 60 days, then reconnect.

**YouTube** (`youtube`): in [Google Cloud Console](https://console.cloud.google.com), create a project and enable **YouTube Data API v3**. On the OAuth consent screen, choose External and add your Google account as a test user. Create an OAuth client of type **Web application** with the redirect URI `…/api/connect/youtube/callback`. Keys: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`. Two Google rules to know:
- Videos uploaded by an **unaudited** API project are locked to **private**. To post publicly, submit the project for YouTube's [API audit](https://support.google.com/youtube/contact/yt_api_form). Until then, uploads land as private and you can switch them to public in YouTube Studio.
- While the consent screen is in *Testing*, Google expires the login after 7 days. Set it to *In production* (you can stay unverified for your own account) so the login keeps working.

### Files

- `components/owner/`: + button, drop zone, composer (client)
- `lib/client/`: image resizing (Vercel caps uploads at 4.5 MB, so larger files are shrunk to JPEG first) and the YouTube Short renderer
- `lib/publish/`: shared types and how each format maps to posts
- `lib/server/`: session, encrypted token store, and one file per network in `social/`
- `app/api/{auth,upload,publish,connect}`: the routes

## Archive import (bulk upload by date)

In either Studio, open **Archive import** in the top bar.

1. Drop in images or whole folders, or use **Choose images…** / **Choose a folder…**. Subfolders are included, and non-image files are ignored.
2. Each photo's date is read from its EXIF data (`DateTimeOriginal`, then `CreateDate` / `DateTimeDigitized`, then `ModifyDate`). Photos without EXIF use the file's modified date and are labeled **file date** in the review list.
3. Review how many images go to each day, choose **Add as drafts** (the default) or **Publish immediately**, and click **Import**.

How it files images:
- Each image goes into the **Day** for its capture date. Days that don't exist yet are created. Existing days get the new images appended after what's already there, so nothing is replaced.
- Within a day, images are ordered by capture time.
- An image already used anywhere in the feed is skipped. Sanity recognizes an identical file even if it has a different name, so re-running the same folder is safe.
- Camera metadata (EXIF, GPS, colour palette) is kept on the asset, and each image's **Taken at** time is saved and shown in the Studio.
- Dates come from the camera's clock, which has no time zone. A photo shot at 00:10 lands on that later day.

Keep the tab open while it runs. Uploads go four at a time.

## Setup

```bash
npm install
cp .env.example .env.local
```

The Sanity project is **`ppc8ofpe`** (dataset `production`), already filled in `.env.example`.

1. In sanity.io/manage → **API → CORS origins**, make sure `http://localhost:3000` (with credentials) and your production URL are listed.
2. Run `npm run dev`, then open http://localhost:3000/studio.
3. Add the Fourthwall storefront token in **Site settings** to turn on one-click checkout.

## Repo layout

- **Repo root**: the Next.js website, with a Studio built in at `/studio`. This is what Vercel deploys.
- **`studio/`**: a standalone copy of the Studio (from `npm create sanity`) that you can host on `*.sanity.studio`:

  ```bash
  cd studio && npm install
  npm run dev      # http://localhost:3333
  npm run deploy   # publish to <name>.sanity.studio
  ```

Both Studios edit the same content. The content types live in `sanity/schemaTypes`. After changing them (or the Studio tools in `sanity/tools`), run `npm run sync-schema` to copy them into `studio/`.

## Migrating the old content

The old Supabase project (`xpkkvpaztnqgzczzflrp`) was **not reachable** when this was built (DNS failure and 503s, so it looks paused). After you restore it in the Supabase dashboard:

```bash
# .env.local needs SANITY_WRITE_TOKEN (Editor) + SUPABASE_ANON_KEY
npm run migrate -- --dry   # preview
npm run migrate            # write
```

Without Supabase access, export the `images`, `notes`, `pages`, and `snippets` tables as JSON into `./export/`, leave `SUPABASE_ANON_KEY` blank, and run the same command. Image files still download from the `daylog` storage bucket. You can also put full URLs in `path`.

The migration:
- uploads every image to Sanity assets
- converts the old markdown-ish bodies (`**bold**`, `[[2>]]` image floats, `>>` pull quotes, `##` headings) to Portable Text
- keeps each item's saved canvas position
- uses deterministic IDs, so re-running it is safe

## Deploying (Vercel)

Set `NEXT_PUBLIC_SANITY_PROJECT_ID`, `NEXT_PUBLIC_SANITY_DATASET`, and `SANITY_REVALIDATE_SECRET` in the Vercel project settings. Pages cache for 5 minutes. For instant updates, add a GROQ webhook in sanity.io/manage → API → Webhooks:

- URL: `https://<your-domain>/api/revalidate`
- Trigger on: create, update, delete. Filter: `_type in ["day","work","snippet","about","settings"]`
- Secret: same value as `SANITY_REVALIDATE_SECRET`

## Not carried over

- **Drag-to-arrange on the live page.** (Posting new images from the live page is supported. See *Posting from the site*.) Positions are now number fields in the Studio. Adding a drag-to-arrange tool would be a good next step.
- `share.jpg` and favicons were missing on the old server (404), so set a share image in Site settings.

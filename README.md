<div align="center">

<img src="web/public/icon-512.png" width="112" alt="Mealtime Picks logo: a steaming golden bowl with a play button" />

# Mealtime Picks

**Three good things to watch, for the time you have.**<br />
Films, series episodes and YouTube specials, picked from what real people keep recommending, not from what everyone has already seen.

[![Test and deploy](https://github.com/Danny0728/mealtime-picks/actions/workflows/deploy.yml/badge.svg)](https://github.com/Danny0728/mealtime-picks/actions/workflows/deploy.yml)
[![Weekly fetch](https://github.com/Danny0728/mealtime-picks/actions/workflows/fetch.yml/badge.svg)](https://github.com/Danny0728/mealtime-picks/actions/workflows/fetch.yml)
![Go](https://img.shields.io/badge/Go-1.24-00ADD8?logo=go&logoColor=white)
![React](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-installable-5A0FC8?logo=pwa&logoColor=white)
![Cost](https://img.shields.io/badge/runs%20on-%E2%82%B90%20a%20month-F2B544)

### [▶ Open the app](https://mealtime-picks-77027.web.app/)

</div>

<p align="center">
  <img src="docs/screenshots/phone-home.png" width="260" alt="Home screen: choose the time you have, a mood and a spice level" />
  &nbsp;&nbsp;
  <img src="docs/screenshots/phone-picks.png" width="260" alt="Three picks, each with where it streams, ratings, a short description and why it was picked" />
</p>

---

## 🍜 Why

Dinner's on the table and the remote is in someone's hand. Twenty minutes of scrolling later, the food is cold and you're rewatching the same sitcom.

Mealtime Picks asks three questions (**how long have we got, what are we in the mood for, how spicy tonight**), says *Itadakimasu!* and puts three different, good options on the screen. One tap opens it on Netflix, Prime Video, JioHotstar or YouTube.

## ✨ What it does

| | |
|---|---|
| 🎯 **Three picks, not three hundred** | Matched to your time, mood and spice level (Sweet 🍯, Tangy 🍋 13+, Masaledar 🌶️ 16+, Spicy 🔥 18+), only from the platforms you have, and deliberately different from each other. |
| 💎 **Hidden gems first** | Titles that people on Reddit and YouTube keep recommending but few have rated, so you find *Gullak*, not *Friends* again. |
| 📺 **Fits the time you have** | 20 minutes gets an episode or two short specials; a series you liked comes back as "continue: episodes 3–4". |
| 🔒 **The Vault** | The owner's hand-picked must-watches. Everyone can browse them, and Vault titles get a small boost in picks. |
| 🔥 **Popular** | What people using the app loved, ranked by a Wilson score so three loves out of three beats one lucky vote. |
| 🔖 **Later** | "Sounds good, not tonight": a watchlist that stays out of your picks until you're ready. |
| ☁️ **Sign in (optional)** | Google sign-in keeps picks, ratings and the watchlist in sync across your phone and laptop. Works fine without it. |
| 📱 **Installable and offline** | Add it to your home screen; last week's list works with no signal. On Android, share an Instagram reel into the app to save what it recommends. |
| 👍 **Learns from you** | 👍 / 👎 / "didn't finish" tune the weights for your family, and next week's search looks for "more like" what you loved. |

<p align="center">
  <img src="docs/screenshots/laptop-picks.png" width="880" alt="Laptop view: three picks side by side with posters, ratings and Open buttons" />
</p>

## 🧠 How it works

It costs nothing to run: a Go pipeline in GitHub Actions does the searching once a week, and a static PWA on Firebase Hosting does the picking on your device.

```mermaid
flowchart LR
  subgraph weekly["⏰ GitHub Actions · every Monday 04:07 IST"]
    T[TMDB<br/>titles + where to watch]
    R[Reddit<br/>threads + comments]
    Y[YouTube<br/>specials + comments]
    E["Go engine<br/>extract → stance → score<br/>→ similar titles + moods"]
    T --> E
    R --> E
    Y --> E
  end
  E -- catalog.json --> P
  subgraph app["📱 Firebase Hosting · React PWA"]
    P["Picker<br/>filters · scoring · MMR"]
  end
  P <--> F[("Firebase<br/>sign-in · sync<br/>Vault · Popular")]
```

<details>
<summary><b>The search, step by step</b></summary>

1. **Discovery** (`fetcher/internal/discover`): queries are built each week from your languages, discovery phrases and the titles you loved ("shows like Panchayat"). Reddit-wide search finds threads in any community, and communities whose threads produce good picks earn extra searches. A rotating slice of the query space is explored each week.
2. **Extraction** (`internal/extract`): comments are matched against a gazetteer of TMDB titles, longest match first. Short or common-word titles ("Up", "Dark") only count with a cue: bold, quotes, a list item, capitals or a nearby year. Same-name titles are told apart by year, movie-vs-series context and language.
3. **Stance** (`internal/stance`): each mention is classified as recommending or warning against, with negation handling, a thread prior ("most overrated…" vs "recommend me…") and Hinglish/Marathi words written in Latin script. It also records aspects (funny, wholesome, slow, dark, not for kids) that feed moods and family safety.
4. **Consensus** (`internal/score`): one vote per person per title, weighted by upvotes, community trust and the commenter's track record with your family. Quality is a Wilson lower bound times breadth across threads. The **gem score** weighs that love against how many people have rated the title on TMDB, compared with other titles in its language. Only a title in the less-rated half of its language, with under 1,000 ratings, is called a hidden gem, like *Gullak* (languages with under 20 titles use under 50 ratings instead).
5. **Similarity and moods** (`internal/similar`): TF-IDF over what people say about each title plus its metadata, combined with co-mentions, into a top-12 neighbour list. Mood chips are scored the same way.
6. **Picking** (`web/src/lib/picker.js`): on the device, the catalog is filtered to your platforms, languages, spice level, time and what you've seen, scored with weights your feedback tunes, and diversified with MMR. The third slot sometimes explores something new.

</details>

## 🚀 Run your own

<details>
<summary><b>1. Repo and hosting</b></summary>

1. Fork or push this repo to GitHub (public repos get free Actions minutes).
2. Create a Firebase project (free Spark plan) and open **Hosting → Get started** once.
3. Create a service account that can deploy: Google Cloud console → **IAM → Service accounts** → create one with the roles **Firebase Hosting Admin**, **API Keys Viewer** and **Cloud Run Viewer** → **Keys → Add key → JSON**. Paste the whole JSON as the Actions secret `FIREBASE_SERVICE_ACCOUNT`, and the project ID as `FIREBASE_PROJECT_ID`.
4. **Settings → Pages → Source: GitHub Actions.** The old `github.io` address only redirects to the new one (bringing each device's saved data along).
5. Push to `main`: the *Test and deploy* workflow publishes the app to `https://<project>.web.app`.

</details>

<details>
<summary><b>2. API keys for the weekly search</b> (all free; a missing one just skips that source)</summary>

Add under **Settings → Secrets and variables → Actions**:

| Secret | Where to get it |
|---|---|
| `TMDB_TOKEN` | themoviedb.org → Settings → API → *API Read Access Token*. Needed for real data. |
| `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET` | reddit.com/prefs/apps → *create app* → type **script**. |
| `REDDIT_USER_AGENT` | e.g. `mealtime-picks/0.1 by u/yourname` |
| `YOUTUBE_API_KEY` | Google Cloud console → enable *YouTube Data API v3* → create an API key. A run uses at most about 2,100 of the 10,000 free daily units. |
| `INSTAGRAM_TOKEN`, `INSTAGRAM_USER_ID` | Optional, only after Meta approves App Review for Hashtag Search. |

A red `signal-check` job means no community source worked (the catalog is still saved and deployed).
The fetch job's summary shows each source's last error: check `YOUTUBE_API_KEY`, `REDDIT_CLIENT_ID` and `REDDIT_CLIENT_SECRET` (plus `INSTAGRAM_TOKEN` and `INSTAGRAM_USER_ID` if Instagram is enabled).

Then run **Actions → Weekly fetch → Run workflow** once. After that it runs every Monday morning IST.

</details>

<details>
<summary><b>3. Sign-in, sync, the Vault and Popular</b> (optional, Firebase free plan)</summary>

1. Create a Firebase project, add a **Web app**, and enable **Authentication → Google** and **Firestore**.
2. Check `<project>.web.app` is listed under **Authentication → Settings → Authorized domains** (it is by default). In Google Cloud console → **APIs & Services → Credentials → Web client (auto created by Google Service)**, add `https://<project>.web.app` to *Authorized JavaScript origins* and `https://<project>.web.app/__/auth/handler` to *Authorized redirect URIs*. Sign-in then runs on the app's own address, which iPhone, iPad and Safari need.
3. Publish [`firestore.rules`](firestore.rules) in **Firestore → Rules**.
4. Add the web app's config as Actions secrets: `FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_PROJECT_ID`, `FIREBASE_STORAGE_BUCKET`, `FIREBASE_MESSAGING_SENDER_ID`, `FIREBASE_APP_ID`.
5. **Vault owner:** add your Firebase User UID as the `ADMIN_UID` secret, and create a document `admins/<your UID>` in Firestore. The rules check that collection, so no UID is ever in the repo.
6. In **Google Auth Platform**, fill in Branding (home page, [privacy policy](https://mealtime-picks-77027.web.app/privacy.html), authorised domain) and **Publish app**, or only test users can sign in.

For local development, put the same values in `web/.env.local` as `VITE_FIREBASE_*` and `VITE_ADMIN_UID` (git-ignored).

</details>

<details>
<summary><b>4. Install on your phone</b></summary>

Open the site in Chrome (Android) or Safari (iPhone) → **Add to Home Screen**. It opens full screen and works offline with last week's list.

On Android the installed app appears in the share sheet: share an Instagram reel to **Mealtime** and confirm the titles it found.

</details>

## 🛠️ Develop

```bash
# the weekly pipeline (Go 1.24, standard library only)
cd fetcher
go test ./...
TMDB_TOKEN=... go run ./cmd/fetcher        # writes ../web/public/catalog.json
go run ./cmd/fetcher -offline              # rebuild the catalog from saved state

# the app (React 19, Vite, Tailwind)
cd web
npm install
npm test                                   # unit tests for the picker, sync, Vault and Popular
npm run dev                                # http://localhost:5173
```

Budgets, languages, seed queries, YouTube channels and hashtags live in [`fetcher/config.json`](fetcher/config.json).

## 📝 Notes

- Title data from [TMDB](https://www.themoviedb.org/); where-to-watch data from JustWatch via TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.
- The pipeline's memory (`state.json`) lives on the `pipeline-state` branch as one force-pushed commit, so `main` stays small.
- What's stored and why: see the [privacy page](web/public/privacy.html).
- Hosting is on Firebase rather than GitHub Pages because Apple's browsers block sign-in when it runs on a different site from the app.

<div align="center">
<sub>Made for dinners that start on time. 🍜 <i>Itadakimasu!</i></sub>
</div>

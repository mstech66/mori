# mori.

A calm, offline-first personal workspace for notes, scrapbooks, tasks, and daily capture. Built with **Next.js (App Router)**, **Tailwind CSS**, **Prisma + PostgreSQL**, **Better Auth**, and optional **Gemini AI** features.

## Features

- **Home & Daily Rituals (`/`)**: Focused daily capture, morning kickoff / evening wind-down journal entries, and quick shortcuts.
- **Notes & Scrapbook (`/notes`)**: Responsive masonry grid, rich block notes, inline link previews, Google Maps place cards, flight ticket cards, and an interactive scrapbook canvas.
- **Tasks (`/tasks`)**: Sectioned task list (`overdue`, `today`, `this_week`, `later`), subtasks, recurrence, natural-language due parsing, swipe actions, and web push reminders.
- **Offline-First Cloud Sync**: Redux Toolkit state persisted in IndexedDB (`idb-keyval`) for instant guest or signed-in use, synced to PostgreSQL via Prisma with Server-Sent Events (`/api/sync/stream`).
- **Auth & Media**: Better Auth (Google OAuth + session cookies) and ImageKit uploads for note images.
- **AI Assistance (Optional)**: Per-user encrypted Gemini API keys (or optional server fallback) for Ask over notes/tasks, tag suggestions, task summaries, flight parsing, voice capture parsing, and weekly recaps.
- **PWA & Reminders**: Installable manifest, service worker caching, iOS splash screens, and Web Push task reminders via cron (`/api/notifications/cron`).
- **Backup & Restore**: Export and import workspace JSON from the Profile modal.

## Environment Variables

Copy `.env.example` to `.env.local` and fill in what you use:

- **Database**: `DATABASE_URL` (pooled), `DIRECT_URL` (direct)
- **Auth**: `BETTER_AUTH_SECRET` (required in production), `BETTER_AUTH_URL`, `NEXT_PUBLIC_APP_URL`
- **Google OAuth**: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
- **ImageKit** *(optional)*: `IMAGEKIT_PUBLIC_KEY`, `IMAGEKIT_PRIVATE_KEY`, `IMAGEKIT_URL_ENDPOINT`
- **Gemini AI** *(optional server fallback)*: `GEMINI_API_KEY`
- **Web Push** *(optional)*: `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `CRON_SECRET`

## Getting Started

```bash
npm install
npx prisma generate
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## Scripts

```bash
npm run dev    # Start development server
npm run build  # Generate Prisma client and build for production
npm run start  # Start production server
npm run lint   # Run ESLint
```

## Project Structure

```
├── prisma/                # Prisma schema and SQL sync triggers
├── public/                # PWA manifest, service worker, icons, splash screens, fonts
└── src/
    ├── app/               # App Router pages (/, /notes, /tasks), API routes, error/not-found
    ├── components/        # UI components (auth, home, modal, note, noteslist, tasks, voice)
    ├── lib/               # Auth, crypto, DB/IndexedDB, sync engine, AI, push, link preview
    ├── providers/         # AppProviders (Redux, MUI theme, sync controller)
    ├── proxy.ts           # Lightweight session-cookie gate for protected API routes
    └── store/             # Redux Toolkit slices
```

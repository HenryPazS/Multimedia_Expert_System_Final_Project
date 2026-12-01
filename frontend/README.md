# Adaptive Child Distraction frontend

Run the C++ backend from the repository root, then start the frontend from this directory. The Vite dev server proxies API and media requests to `http://127.0.0.1:8080` by default.

```sh
# From the repository root; build the backend once.
cmake -S . -B build/cmake
cmake --build build/cmake
.\build\cmake\server.exe --port 8080

# In a second terminal:
Set-Location frontend
npm ci
npm run dev
npm run build
npm run lint
npm run test
```

Open the URL printed by Vite. Set `VITE_BACKEND_URL` in `frontend/.env.local` to use a different backend for Vite's development proxy. For a deployed frontend that calls the API directly, set `VITE_API_BASE_URL` to the backend origin when building. The application uses the live backend by default; consultations are held in backend memory and do not survive a backend restart. Enter sample information only.

## Source layout

| Location | Responsibility |
| --- | --- |
| `src/App.tsx` | Chooses the screen, holds the session, and manages requests and errors |
| `src/pages/ParentSetup.tsx` | Collects age and comma-separated interests, validates input, and ranks selected media |
| `src/pages/PhysicianDashboard.tsx` | Shows the current decision, explanation, fired rules, most recent feedback, and history |
| `src/components/MediaPreview.tsx` | Displays an image or gives playback controls for video and audio. Handles missing media and load failures |
| `src/types/consultation.ts` | Defines profile, feedback, media, decision, and session types |
| `src/services/` | Defines the service, validates input, and provides the backend HTTP adapter and a mock service for tests |
| `src/data/demo.ts`, `public/demo/` | Recorded sample decision fixtures and locally generated media |

Ages can be fractional and must be finite within 0-18. Preferences use the C++ input vocabulary and are sent in the parent's ranked order. The backend includes the bundled moving-circle demo as a playable video; the four additional Pexels clips listed in `database/README.md` are optional downloads. The adapter maps `/api/sessions` responses into the physician dashboard model and loads media through the `/media` proxy. Images, video, audio, and games are supported when the backend catalog returns playable files. Manual category selection still requires a backend capability.

- [Frontend/backend API mapping](../docs/consultation-api.md)
- [QA and demo instructions](../docs/frontend-qa-demo.md)
- [Final report contribution](../docs/frontend-report.md)

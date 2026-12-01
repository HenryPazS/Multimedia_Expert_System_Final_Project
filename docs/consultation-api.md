# Frontend/backend API mapping

The browser uses the C++ API documented in [API.md](./API.md). Vite proxies `/api` and `/media` to `http://127.0.0.1:8080` by default; configure `VITE_BACKEND_URL` in `frontend/.env.local` to change the development proxy target. For a deployed frontend calling the API directly, set `VITE_API_BASE_URL` to the backend origin during the frontend build.

| UI operation | Backend request |
| --- | --- |
| Start a consultation | `POST /api/sessions` with `age`, `interests`, and ranked `preferences` |
| Submit physician feedback | `POST /api/sessions/:id/feedback` with `{"feedback":"effective"}`, `"ineffective"`, or `"disruptive"` |
| End a consultation | `DELETE /api/sessions/:id` |
| Display returned media | Load the backend's `/media/...` URL through the Vite proxy |

The HTTP adapter translates backend session responses (`sessionId`, `activity`, and `feedbackHistory`) into the frontend's session and recommendation types. Recommendation history and the previous category for each feedback entry are assembled in the browser as responses arrive. Active session state lives in the backend process; refreshing the page does not restore the browser's current consultation.

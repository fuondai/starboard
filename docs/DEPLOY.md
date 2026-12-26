# Putting Starboard online

Starboard is one Node process. It serves the page, the API and the WebSocket (`/ws`) on one port, so any host that runs a container and allows WebSockets works. Browsers need HTTPS for the microphone, which the hosts below provide.

Meetings live in the memory of one process. Run exactly one instance.

## Render (web service from this repository)

1. New, Web Service, choose the repository, runtime Docker.
2. Environment: `GEMINI_API_KEY`, and if used `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`. Render sets `PORT` itself.
3. Firestore: add the service account JSON as a secret file `firebase-service-account.json` and set `FIREBASE_SERVICE_ACCOUNT_PATH=/etc/secrets/firebase-service-account.json`.
4. Health check path: `/api/health`.

## Cloud Run (needs a project with billing)

```
gcloud run deploy starboard --source . --region asia-southeast1 --allow-unauthenticated \
  --min-instances 1 --max-instances 1 --timeout 3600 --no-cpu-throttling
```

Give the variables from Secret Manager. For Firestore, mount the service account JSON as a secret file and set `FIREBASE_SERVICE_ACCOUNT_PATH` to its path.

A WebSocket there lasts at most 60 minutes. The page then reconnects by itself.

## From your own computer

Run `npm start` and publish port 3000 with a tunnel, for example `cloudflared tunnel --url http://127.0.0.1:3000`. The address works while the computer is awake and online, and changes each time the tunnel restarts.

Never put `.env` or the service account file in the image or the repository.

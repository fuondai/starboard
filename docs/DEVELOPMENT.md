# Starboard: technical notes

A meeting room with one shared idea board for teams that do not share a language. Each person picks one of 33 languages, speaks or types in it and reads everything in it: ideas, topics, chat and notes. A flag shows where each person comes from. Buttons and menus are in Vietnamese or English. Ideas that agree or clash are connected with lines.


## Solo mode

**Votes.** Every idea has two thumbs. What people said counts too: who agrees with a card in words is behind it. An idea is agreed when more than half of the people in the room, and at least two, are for it and nobody is against it (`shared/votes.ts`). Polls stand on the board under their topic. The app offers one when two ideas clash or a question names its answers, and anyone can write one.

**Word filter.** On for everyone at first; each person can turn it off in the settings. A short list hides swear words at once, on live captions too, and the AI adds what it finds in any language (`shared/rude.ts`). Criticism of an idea stays. Words aimed at a person are folded away, and their author is asked, in private, to talk about the idea instead.

**Solo** on the start page (`/solo`) is for one person in a class. It was first written by cythalune. A speech detector (Silero VAD, loaded from jsDelivr) runs in the browser and keeps only clear speech. After a pause, the speech becomes cards in Vietnamese and English: what to do, when and where, marked **Important** or **Urgent** (due within 24 hours, or said to be pressing). A point that is said again updates its card. Cards with a date can be added to Google Calendar. **Make whiteboard** turns everything heard, plus your own notes, into one page with a diagram, to copy or print.

Speech is sent to Google Gemini. At most 60 seconds of it are kept, in memory. Cards, notes and the page stay in this browser until you press **Clear everything**. Ask people before you listen.

## Requirements

- Node.js 22 or newer
- Chrome or Edge (recent). Other browsers are not tested.
- A Gemini API key for speech to text, translation, links and notes

## Setup in 4 steps

1. `npm install`
2. `cp .env.example .env` and put your key after `GEMINI_API_KEY=` (https://aistudio.google.com/apikey). Spare keys can follow after commas: they step in only when the first one fails or has used up its quota. `.env` is never committed
3. `npm run check` (see below)
4. `npm start`, then open http://localhost:3000

`npm start` builds the web page first when needed. Without a key the app still runs: rooms, voice, board, typing and chat work, text is not translated and speech does not become cards. A banner says so.

## Optional accounts

All of these are optional. Restart the server after changing `.env`. Keys stay on the server.

**LiveKit Cloud (voice relay, helps on networks that block direct connections)**
1. Create a project at https://cloud.livekit.io.
2. In the project settings, create an API key.
3. Fill `LIVEKIT_URL` (starts with `wss://`), `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET`. All three are needed.

If LiveKit cannot connect for anyone, the whole room switches to direct WebRTC and everyone sees a message.

**Cloud Firestore (meetings survive a server restart)**
1. Create a project at https://console.firebase.google.com, then Build, Firestore Database, Create database (production mode).
2. Project settings, Service accounts, Generate new private key. Create a folder `secrets` in the project and save the file as `secrets/firebase-service-account.json`. This folder is ignored by git. Never share the file.
3. Set `FIREBASE_SERVICE_ACCOUNT_PATH=./secrets/firebase-service-account.json`. `GOOGLE_APPLICATION_CREDENTIALS` also works.
4. Paste `firestore.rules` into the Rules tab and publish. It denies all browser access; only the server can read and write.

Saving happens in the background and never delays the meeting. If it fails, a banner appears and the server retries. Participant records include the token that lets a browser tab rejoin.

## Check your keys

```
npm run check                        # Gemini, LiveKit, Firestore: OK, MISSING or FAILED with a reason
npm run check -- speech.wav vi       # also streams a 16-bit WAV file through speech to text, with timings
```

Record a short sentence as a WAV file to use the second form. Secrets are never printed. `npm run check:api` is the same command.

## Demo with two windows

1. Window 1: open http://localhost:3000, "Tạo cuộc họp", type a name, pick Tiếng Việt, enable the microphone, create.
2. Copy the invite link. Open it in a second window (a new window, not "Duplicate tab"), pick English, join.
3. Hold the talk button (or Space) and speak. Click once to keep the microphone on, click again to send.
4. The question "Where is your team?" (when creating, later in Settings) decides whether the app plays voices. "In one room" (default) does not, which avoids an echo. "In different places" does; use headphones with two windows on one computer.
5. Projector view: add `/screen` to the meeting address. Latency panel: add `?debug=1`.

## Second laptop or phone (same network)

Browsers allow the microphone on plain HTTP only on localhost. Run `npm run start:lan`, open the printed `https://<address>:3000` on the other device and accept the warning about the self-signed certificate. Create or join using that address on both devices so invite links work. In this mode anyone on the network who has a meeting ID can join and uses your Gemini quota.

## Troubleshooting

| Problem | What to do |
|---|---|
| "No GEMINI_API_KEY" banner | Put the key in `.env`, stop the server, `npm start` again |
| Model not found in `npm run check` | Set `STARBOARD_LIVE_MODEL`, `STARBOARD_LIVE_FALLBACK_MODEL`, `STARBOARD_FAST_MODELS` or `STARBOARD_SUMMARY_MODELS` in `.env` |
| "Translation delayed" on a card | Quota or rate limit. Wait, then press Retry |
| No voice between devices | Settings, "In different places". Some campus networks block direct WebRTC (only STUN is used); use a phone hotspot or set up LiveKit |
| Microphone blocked | Lock icon next to the address, allow Microphone, try again |
| Port in use | Set `PORT=3001` in `.env` |

## Commands

`npm run dev` (development with reload), `npm run typecheck`, `npm test` (unit and server tests), `npm run build && npm run test:e2e` (browser tests; needs Python Playwright with Chromium), `python3 tests/e2e/screenshots.py`.

The browser tests use `STARBOARD_PROVIDER=fake`, a simulated AI that shows a permanent "Test mode" banner. It is never used unless that variable is set.

## Architecture

```
browser (React, React Flow)
  |  WebSocket: room messages, WebRTC signalling, 16 kHz PCM while talking
  |  voice between people: WebRTC mesh, or LiveKit Cloud
  v
one Node process (Express + ws)
  room state in memory, the only authority (ids, order, lanes, positions, Zod validation)
  |-- Gemini Live (one warm session per speaker), WAV fallback
  |-- Gemini text model: translation, links, notes
  |-- optional write-behind to Cloud Firestore
```

- `shared/` message schema, types, meeting IDs, audio conversion, link rules
- `server/` `hub.ts` (connections), `room/` (state, cards, chat, talk), `speech/` (turns, fallback), `ai/`, `store/`, `voice/`
- `client/src/` `net/session.ts` (all client logic), `audio/`, `rtc/` (both voice transports), `screens/`, `components/`

Speech turn: press sends the last 300 ms plus live audio; release waits 200 ms, then ends the turn. The card appears with the original text and is translated afterwards; linking runs after that. If Live fails or gives no final text within 4 s, the same audio goes to the text model as WAV. Audio is kept only in memory during the turn and is never stored.

## Known limits

- Without Firestore, meetings disappear when the server stops. Summaries are never saved.
- Up to 6 people online per meeting. Direct voice uses STUN only, no TURN relay.
- No accounts. Anyone with the meeting ID can join. Do not expose the server to the internet.
- Tested on 26 Dec 2026 with real Gemini and Firestore, using synthetic speech in two browsers. The LiveKit key was accepted, but live voice through LiveKit has not been tested yet; the direct connection was.
- Translation starts with Gemini 3.1 Flash-Lite, and links and the notes start with 3.5 Flash-Lite. Every model has its own free quota, so the load is split. If a model is slow, fails or runs out of quota, the next one takes over, and a card that still could not be translated or filed is tried again by itself.
- Free Gemini keys have limits. On 26 Dec 2026 `gemini-helium` allowed 20 requests a day per project (reset at 15:00 Vietnam time), so it only steps in when the other models for the notes fail. To put it first, set `STARBOARD_SUMMARY_MODELS=gemini-helium,gemini-3.5-flash-lite`.
- Notes and idea tree: one request writes both, by itself after every 4 new cards or messages, or when someone presses **Update now**. The tree covers cards and chat messages. A link that someone removes in the tree or on the board stays removed.
- Marks: the AI marks a card as important (something to do, bring, attend, decide or remember) or urgent (due within about a day). Anyone can change a mark on the card, and it then stays. A card that names a day gets a link that opens Google Calendar with the event filled in.
- Suggestions: when an idea names a tool, topic or place, its author gets real pages to put on the card. With a key that has billing, they come from Google Search and Google Maps through Gemini. Without billing Google refuses these tools, so the app uses Wikipedia and an embedded Google map. The author can also paste any link or image.
- Board rule: a column is a topic, in the order the talk reached it. Ideas that agree stand together, and an idea that disagrees comes right after the one it answers. Drag a card to another column to correct its topic; drop it right of the last column to open a new one.
- Accents, noisy rooms and two real devices on different networks are untested.
- A dragged card may be placed over another one. New cards never overlap.

## AI use

In the product: Gemini transcribes speech, translates, titles ideas, sorts ideas by topic, proposes "agrees with", "disagrees with" and "builds on" links (kept only at confidence 0.75 or higher, anyone can remove them), chooses what to look up for suggestions and writes the notes and the idea tree. Text from speakers is treated as data, not instructions. AI output can be wrong; speakers can edit their own cards and messages, and the original sentence is shown under each translation.

In development: the code, tests and this document were written with an AI coding assistant (Claude).

The world map on the start page is computed from Natural Earth outlines (public domain). The planets, the star and the stream are drawn by our own code.

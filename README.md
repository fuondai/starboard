# Starboard

**Everyone speaks their own language. Ideas meet on one shared board.**

MiniHack 2026: Student Life, Reimagined (GDG on Campus VinUniversity × HUST)

- **Try it:** https://regarded-camera-enb-generate.trycloudflare.com (Chrome or Edge, online during the event)
- **Team:** fuondai, cythalune, Corvyne

![Start page](docs/images/home.png)

## Problem

Vietnamese and international students are put in the same project team. The talk slides into one language, and somebody is left out. Translating sentences is not enough: that person also needs to see who agrees, who does not, and what was decided.

## Solution

Starboard is a meeting room where each person talks or types in their own language. Every idea becomes a card on one shared board, and everyone reads that board in their own language.

| Vietnamese screen | Kazakh screen, same meeting |
| --- | --- |
| ![Vietnamese](docs/images/board-vietnamese.png) | ![Kazakh](docs/images/board-kazakh.png) |

## Core features

1. **One board, every language.** Choose one of 33 languages and a country flag. Hold to talk or type. The AI translates each idea, files it under a topic and links it: agrees, disagrees or builds on.
2. **Decide together.** Vote on ideas, or take a poll that the app offers when two ideas clash. An idea counts as agreed only when more than half of the team is for it and nobody is against it. Chat is translated, and notes, an idea tree and charts come from the talk.
3. **Solo, for class.** The app listens to a lecture and makes cards with what to do, when and where, a calendar link, and a one-page whiteboard with a diagram.

Also: QR code to join, important and urgent marks, real pages and maps for an idea, a word filter that can be turned off, cancel while talking, edit and delete, a big-screen view and five looks.

| The app offers a poll | Notes |
| --- | --- |
| ![Poll](docs/images/poll-offer.png) | ![Notes](docs/images/notes.png) |

## Run it

Needs Node.js 22 or newer and a Gemini API key (https://aistudio.google.com/apikey).

```
npm install --include=dev
cp .env.example .env     # put your key after GEMINI_API_KEY=
npm start                # http://localhost:3000
```

Open the address in two windows, create a meeting in one and join from the other. LiveKit and Firestore are optional. Keys belong in `.env`, which git ignores; there are none in this repository. More in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) and [docs/DEPLOY.md](docs/DEPLOY.md).

Tests: `npm test`, and `npm run build && npm run test:e2e` (needs Python Playwright).

## Tech stack

| Part | Used |
| --- | --- |
| Web page | React, React Flow, Vite, Tailwind CSS, TypeScript |
| Server | Node.js, Express, WebSocket, Zod |
| AI | Google Gemini: live speech to text, translation, topics, links, notes |
| Voice and storage | LiveKit with WebRTC as backup, Firebase Firestore |

## AI Usage

**Inside the product**

| Tool | Used for |
| --- | --- |
| Google Gemini | Speech to text, translation, sorting and linking ideas, notes, charts, Solo's cards and whiteboard, finding insults for the word filter |
| Silero VAD | Tells a human voice from noise in Solo, in the browser |

AI output can be wrong. The original words stay visible, people can edit their cards, remove links and move cards, and only votes make something agreed.

**While building it**

| Tool | Used for |
| --- | --- |
| Claude, Claude Code | Helped write the code, tests, documents, pitch slides and films |

## Pre-existing Code & Templates

We did not make these open-source libraries, services and data.

| For | Used |
| --- | --- |
| Web page and server | React, React Flow, Vite, Tailwind CSS, Express, ws, Zod, qrcode, Google Gen AI SDK |
| Voice and storage | LiveKit SDKs, Firebase Admin SDK |
| Solo | [@ricky0123/vad-web](https://github.com/ricky0123/vad) with Silero VAD |
| Fonts, icons, flags, map | Archivo, Be Vietnam Pro, Material Symbols, flag-icons, Natural Earth outlines |

Starter templates, UI kits and sample code: none.

## Known limits

- Up to 6 people in a meeting. Buttons and menus are in Vietnamese and English; Solo writes Vietnamese and English.
- We checked typed text in Vietnamese, English, Kazakh and Filipino. The other languages rely on Gemini.
- It runs on free Gemini quota, so a busy moment can delay a translation. The app then tries another model.
- Speech is sent to Gemini and is not stored. Anyone with the meeting ID can join.

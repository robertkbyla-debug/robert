# The Other Room

An autonomous artwork. An artist looks through your webcam every 15 seconds and changes a different room: a small, foggy, late-1990s 3D world.

## Run it (Windows)

1. Double-click **Start The Other Room**. The first time, it asks before installing anything.
2. Your browser opens. Choose **Demo** (free) or **Live AI**, press **Start** and allow the camera.
3. To stop, close the black window.

The controls hide after a few seconds. Move the mouse to bring them back.

## Turn on the live AI

1. Create an API key at <https://platform.claude.com> and add a little credit. This is separate from a Claude subscription.
2. Double-click **Add API Key**, paste the key after `ANTHROPIC_API_KEY=`, and save.
3. Reload the page and choose **Live AI**.

**Cost:** each look is one request to Claude Haiku 5.5. At December 2026 prices that is roughly a tenth of a US cent, and at most about a quarter of a cent. The app stops itself at 240 looks a day (one hour), so a full day costs at most about 60 US cents. Change `DAILY_REQUEST_LIMIT` in the same file to raise or lower this. You can also set a spending limit in your Anthropic account.

## Privacy

- **Demo:** the camera picture never leaves the browser. The sky, mountains and textures are drawn from it inside the page.
- **Live AI:** one 320 x 240 picture per look goes to Anthropic. The app never saves pictures.
- Tiny, blocky pieces of the picture appear on screen in the sky and on objects.
- Pausing turns the camera off. The app only answers to this computer, not to others on the network.

## What it remembers

`data/world.json` holds the world and the last 20 observations. To begin a new world, close the app and delete that file.

## How it works

| File | Job |
|---|---|
| `server.js` | Runs everything, keeps the key, enforces the daily limit |
| `world.js` | The world and its six commands: create, remove, move, resize, recolor, environment |
| `artist-brief.js` | The artist's character and instructions |
| `ai-artist.js` | The AI request |
| `demo-artist.js` | The free, simulated artist |
| `store.js` | Saves the world and the request count |
| `client/` | The 3D view, webcam and controls |
| `hosted/` | A version for a claude.ai page: nothing to install, but Claude only looks when you click |

To change the artist's character, edit the text at the top of `artist-brief.js`. `npm test` runs the checks and costs nothing.

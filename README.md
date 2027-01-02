# SpatialDesk

A shared 3D workspace. You are the size of a pushpin, walking around on a cutting mat. Terminals,
documents, whiteboards and web pages float in front of you, and they are all live. The agents are
binder clips: drop a page on one, tell it what you need, and watch it walk over and do it.
Dress your pin as you like.

- **Work:** terminals, documents, whiteboards, notes, web pages, checklists, task boards, calendars, tables with sums, polls, flashcards, timers, pictures with a camera, a calculator
- **Play:** 26 toys, a piano, and a radio that writes its own music
- **Decorate:** 20 kinds of furniture and ornaments to place, turn, resize and paint; wallpaper, curtains, string lights, mats, and your own pictures on the wall
- **The room:** day or evening, rain or snow, an aquarium, and a cat you can pet

![The desk in the evening, lit by its lamp](docs/evening.jpg)

![A decorated room, with a campsite and a cosy corner](docs/decorated.jpg)

![Toys on a rainy evening](docs/rainy-evening.jpg)

![A few of the pins you can be](docs/pins.jpg)

**[Walk around the demo](https://knggoldeneye.github.io/spatialdesk/)**. It runs entirely in your browser, with real Python: hand
`average.py` to Owl and say "fix this", or ask for a drawing of an owl. Other people, full Linux terminals and agents
with a language model need a server.

## Start a server in your browser

[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/KngGoldeneye/spatialdesk)

This runs everything, terminals included, on a machine GitHub lends you. Nothing to install.

1. Choose **Create codespace**. The first start takes a few minutes.
2. When the terminal prints a link, open it. That is your room.
3. To give the agents a brain, paste an Anthropic API key when GitHub offers `ANTHROPIC_API_KEY` as you create the codespace, or add it later as a
   [Codespaces secret](https://github.com/settings/codespaces) for this repository and restart the codespace. `npm run check-model` tells you whether it works.
4. To let others in, open the **Ports** tab, set port 8787 to **Public**, and send them the same link.

It counts against your GitHub account's Codespaces allowance and stops when idle; rooms are kept until you delete the codespace.

## Keep one always on

**The easy way:** open the [setup page](https://knggoldeneye.github.io/spatialdesk/?server). It writes a short script for you to paste
into the "User data" box when you create a server at any hosting company, then tells you when your room is ready. No terminal needed.

**By hand:**

Rent any small Ubuntu 24.04 or Debian 12 server (2 GB of memory is a sensible start; each busy terminal can use up to 512 MB) that
serves nothing else. Allow ports 80 and 443 in the provider's firewall, connect to it, and run:

```bash
curl -fsSL https://raw.githubusercontent.com/KngGoldeneye/spatialdesk/main/deploy/install.sh | sudo bash
```

It sets up HTTPS, starts SpatialDesk on every boot, and prints your invite link. No domain is needed: it uses a free
[sslip.io](https://sslip.io) name. To use your own, point it at the server first and end the command with `| sudo bash -s -- desk.example.com`.

| To | Run on the server |
|---|---|
| See the invite link again | `sudo spatialdesk-link` (add a name for another room) |
| Update | the install command again |
| Connect a model or change settings | `sudo nano /etc/spatialdesk.env`, then `sudo systemctl restart spatialdesk` |
| Cut off everyone who has the link | `sudo rm /var/lib/spatialdesk/access-key`, then `sudo systemctl restart spatialdesk` |
| Check that the model works | `sudo spatialdesk-check-model` |
| Read the log | `sudo journalctl -u spatialdesk -f` |
| Back up | copy `/var/lib/spatialdesk` |

Read [Security](#security) before sharing the link.

## Run it on your computer

You need Node 22+, Python 3.10+ and Docker, plus a C++ toolchain on Linux (one dependency, `node-pty`, compiles there).

```bash
npm install
```
```bash
npm start
```

Open the link it prints. The first run builds the terminal sandbox image, which takes a minute or two.
Open the same link in a second window to see multiplayer. Change `room=` in the link to get another room.

**Try this first:** drag `average.py` by its yellow handle, drop it on Owl, and send "fix this".

## Give the agents a brain

With no model, agents can only fix simple Python mistakes, run commands and draw one owl.

| Brain | How |
|---|---|
| Local, private | Run [Ollama](https://ollama.com) with a model that supports tools, such as `ollama pull qwen3`. It is found automatically. Add `ollama pull nomic-embed-text` for search by meaning. |
| Claude | `AGENT_PROVIDER=anthropic ANTHROPIC_API_KEY=… npm start`. Room contents the agent reads are sent to Anthropic. |

Set both in the shell, then `npm run check-model` asks the model to do one tiny job and tells you whether agents will work.
Agents use Claude Haiku 5.5, the least expensive model, and never a dearer one unless you name it: `AGENT_MODEL=claude-opus-5-6` is
far more capable and costs about 40 times as much.

## How it works

```
Browser (client/)                                Server (server/, Node)
  WebGL canvas  ── holes ──┐                       /presence  poses, pointers, voice set-up
  live HTML in CSS 3D ─────┘ one picture           /sync      Yjs document, saved to data/
  Web Audio: everything has a place                /term      one container per terminal
  WebRTC: voice goes browser to browser            /agent     tools ◄── agent/ (Python, no packages)
```

- **3D and HTML together.** Windows are real HTML placed in 3D by CSS, under a WebGL canvas that cuts a
  transparent, depth-writing hole for each. Things in front really cover them, and you can really type in them.
  Up close, one CSS pixel is one screen pixel, so text is sharp.
- **State.** Windows, text and drawings live in one CRDT per room, so simultaneous edits merge. Poses skip it:
  they are 35-byte binary messages, relayed at once and dropped if a connection falls behind.
- **Files.** Each document is also a file in `/workspace`, both ways. Edit in the room or in vim.
- **Agents.** Python decides, the server acts. Tools edit the same CRDT as people do and type into the same
  terminals, so all agent work is visible and mergeable. Invisible shell marks report when a command ends and its exit code.

## Security

**Anyone with the invite link can run commands in the room's terminals.** Treat the link as a password.

- Terminals run in Docker: not root, no capabilities, read-only system, no network, limits on memory, CPU and processes.
  This is good isolation, not a virtual machine. For people you do not trust, add gVisor or a VM.
- Terminals cannot fill the disk. Each room gets 1 GB of files, and the last 2 GB of the disk are never given out. Past either,
  the room's shells restart able to delete but not write. The server checks every second or so, so a room can briefly overshoot.
- The server listens on this machine only. To share it, put it behind an HTTPS proxy that passes the
  `Host` header through. Browsers only allow microphones over HTTPS or on localhost.
- Text an agent reads could try to steer it. The sandbox limits what that can achieve; opening the network widens it.

## Settings

| Variable | Default | |
|---|---|---|
| `HOST`, `PORT` | `127.0.0.1`, `8787` | Where to listen |
| `SPATIALDESK_URL` | | The public address, when behind a proxy. Used in the printed link and allowed as an origin |
| `SPATIALDESK_KEY` | random, kept in `data/access-key` | The key in invite links |
| `SPATIALDESK_DATA` | `data` | Where rooms are saved |
| `SPATIALDESK_NETWORK` | `none` | Docker network for terminals. `bridge` gives them internet access |
| `SPATIALDESK_ROOM_MB` | `1024` | File space for each room's terminals |
| `SPATIALDESK_FREE_MB` | `2048` | Disk space that terminals may never use up |
| `SPATIALDESK_DOC_MB` | `64` | Size of a room's text and drawings, past which it only takes small edits |
| `SPATIALDESK_IMAGE` | `spatialdesk-sandbox` | Built from `sandbox/Dockerfile` |
| `SPATIALDESK_SANDBOX` | `docker` | `local` skips Docker and gives the room **a shell on your machine as you** |
| `ALLOWED_ORIGINS` | | Extra origins allowed to connect, separated by commas |
| `AGENT_PROVIDER` | `auto` | `auto`, `ollama`, `anthropic`, `offline` or `none` |
| `AGENT_MODEL`, `OLLAMA_URL`, `OLLAMA_NUM_CTX` | | Model choice, where Ollama is, its context size |
| `VITE_STUN` | Google's public server | Set when building. Helps voice connect between networks |

## Work on it

`npm run dev` reloads as you edit. `npm test` runs the server, sandbox and agent tests (sandbox tests need `npm run sandbox` once).
`npm run e2e` drives two real browsers, and `node test/demo.e2e.mjs` and `node test/things.e2e.mjs` drive the demo; see the top of each file.
`npm run demo` builds the server-free demo into `site/`. 
GitHub runs all the tests on every push to `main` and every pull request. If they pass on `main`, it publishes the demo (`.github/workflows/ci.yml`).

## Known limits

- On slow graphics the scene makes itself simpler after a few seconds. Add `?simple` to the address (before the `#`) to start that way.
- Many websites refuse to be embedded, so web page windows stay blank for them.
- Voice connects everyone to everyone, which suits about six people, and has no TURN relay for strict networks.
- Photos taken in the room show windows blank, because their contents are web pages that a 3D picture cannot include.
- Agents cannot see pictures. They read whiteboards as pen coordinates, not as a picture, so they are poor at recognising drawings.
- Timers compare each computer's own clock, so they can differ by as much as those clocks do.
- No VR: headsets cannot show live HTML inside a WebGL scene.

## License

[MIT](LICENSE)

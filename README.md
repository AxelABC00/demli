# Demli

Your Claude Code sessions, as glasses of tea on a tray.

[Try the tray in your browser](https://axelabc00.github.io/demli/) · [Watch the film](https://axelabc00.github.io/demli/#film) · [Türkçe](README.tr.md)

![A copper tray with four glasses of Turkish tea, each labelled with a Claude Code session](docs/tray.jpg)

You leave a session to get on with its work and forget about it. It finishes, or it stops to ask you something, and nobody notices. Come back an hour later and the prompt cache is gone too, so the first message has to write the whole conversation into it again, at up to twice the normal input price.

Demli puts every open session on a tray at the edge of your screen, so you can see all that without switching to it.

| On the tray | What it means |
|---|---|
| Steam | The session's cache is warm. Continuing is cheap. |
| Dark, still tea | The cache has expired. Continuing re-reads everything. |
| Spoon stirring | Claude is working. The label says on what, and for how long. |
| Spoon tapping the glass, yellow label | Claude is waiting for you. |
| Spoon on the saucer | It has finished. |
| Tea level | How much room is left in the conversation. |
| Sugar cubes | Subagents at work. |

Click a glass to **open** its session, or to **pour it out**. A session in Terminal or iTerm2 opens at its own tab; macOS asks first whether Demli may do that. Pouring stops the session; the conversation stays on disk and you can resume it.

## Install

Needs macOS 13 or later and Claude Code. Download `Demli.zip` from [Releases](https://github.com/AxelABC00/demli/releases), unzip it and move Demli to Applications.

The app is not notarized by Apple, so the first launch is blocked. Open **System Settings → Privacy & Security**, scroll down and press **Open Anyway**. Or build it yourself, which needs only Apple's command line tools:

```bash
git clone https://github.com/AxelABC00/demli && cd demli && mac/build.sh && open build/Demli.app
```

### Inside Claude Code

The same glasses can sit in a pane beside your chat, without the app:

```bash
claude plugin install demli --marketplace AxelABC00/demli
```

Then type `/demli` in a session. The pane shows stills of the glasses in Claude Desktop and in terminals that can show pictures (Kitty, Ghostty, iTerm2), and only the text elsewhere. It also works on Linux.

## Using it

- Carry the tray by its metal. Pull its edge, or pinch, to resize it.
- Point at the tray and a button appears at its upper right. It folds the tray to the one glass that needs you most. Click the glass, or press ⌥⌘D, to open it again.
- "Today's bill" counts the day's glasses and model calls, with those of subagents apart, and how often tea went cold. A ledger of the last seven days comes with it.
- Two notices, both off until you turn them on: ten minutes before a session goes cold, and when one has waited for you over a minute.
- Right-click the tray, or use the cup in the menu bar, for the rest: above other windows or on the desktop like a widget, copper, brass or silver, spoon sound, the notices, pouring out idle sessions, and the bill.
- "Show sample sessions" fills the tray with made-up ones.

## Privacy

Demli reads the files Claude Code keeps in `~/.claude` and shows them. It has no server, makes no network requests and sends nothing anywhere. It never writes to those files. The only thing it can do to a session is end it, and only when you pour it out or turn on pouring out idle ones.

## How it knows

A session's state comes from its registry file. Warmth comes from the last model call in its transcript: when the request was sent, which is when the cache's life starts, and whether it was written for one hour or five minutes. The level is the size of that call's prompt against the model's context window, or against `autoCompactWindow` if you set one. These files are internal to Claude Code and may change.

The tray is three.js: hammered copper, bent light through glass, and tea that absorbs light by its depth. It is drawn only when something on it moves, and not at all when other windows cover it. Tests run with `npm test` and `claude plugin test .`.

MIT. Third-party files are listed in [THIRD-PARTY.md](THIRD-PARTY.md). Not affiliated with Anthropic.

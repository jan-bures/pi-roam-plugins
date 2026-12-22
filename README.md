# Pi Roam plugins

Plugins for [Pi Roam](https://pi.dev): alerts, a shared browser, side chats, schedules, dictation and more.

| Folder | What it does |
| --- | --- |
| [`alerts`](alerts/plugin/README.md) | Push alerts on phone and desktop when an agent needs you, fails or finishes |
| [`browser`](browser/plugin/README.md) | A browser beside the chat that you and the agent share |
| [`compaction`](compaction/plugin/README.md) | Long conversations summarized earlier, from a size you choose |
| [`details`](details/plugin/README.md) | A session's details in a card: place, Git, subagents, limits, context |
| [`dictation`](dictation/plugin/README.md) | Speak into the composer, transcribed on Pi's own server |
| [`mac-studio`](mac-studio/plugin/README.md) | The Mac Studio gateway's models |
| [`mcp-events`](mcp-events/plugin/README.md) | Wake a session when a subscribed MCP event arrives |
| [`schedules`](schedules/plugin/README.md) | Agents started at a time or by a webhook |
| [`secrets`](secrets/plugin/README.md) | A private card for keys and passwords agents ask for |
| [`side-chat`](side-chat/plugin/README.md) | `/btw`: a side question that leaves the main agent alone |
| [`usage`](usage/plugin/README.md) | Plan limits, and what Pi used |
| [`voice`](voice/plugin/README.md) | Live voice calls with a session's agent, through your ChatGPT plan |

Each folder has `plugin/`, which Pi runs, and mostly `test/`. The plugins work without each other; `details` shows
sections of `mcp-events`, `schedules`, `side-chat` and `usage` when they are installed.

## Install on a Pi

```sh
git clone https://github.com/jan-bures/pi-roam-plugins ~/Projects/pi-roam-plugins
cd ~/Projects/pi-roam-plugins
(cd dictation/plugin && npm ci --ignore-scripts)   # the only one with dependencies
for plugin in */plugin; do pi-roam plugin install "$PWD/$plugin" --yes; done
```

Pi runs the plugins from these folders: keep them where they are. After an edit, **Apply** on the Plugins page (or
`pi-roam apply`) loads every changed plugin at once.

## Work on them

`./setup.sh` once, and after each Pi Roam update. Then `npm run check` and `npm test`; tests in a real page need
`PI_ROAM_BROWSER_TESTS=1`. [`AGENTS.md`](AGENTS.md) has the rules and what cost time before.

After a Pi Roam update look first at `details` and `side-chat`: they wrap parts of Pi's own page.

## License

[MIT](LICENSE)

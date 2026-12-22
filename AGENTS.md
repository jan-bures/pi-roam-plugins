# Working on these plugins

Each plugin has a folder: `<name>/plugin/` is what Pi runs, `<name>/test/` its tests. The live Pi loads these very
folders, and any apply delivers every pending edit in all of them, so finish and test a change before it is applied.

## Owner's rules
- **Subagents never touch the live Pi**: no `pi__control__plugins__*` install, apply, restart or switch, no `pi-roam`
  apply/restart/stop/plugin install, no change to `~/.config/pi`, `~/.local/share/pi`, systemd, Tailscale or DNS. The main
  agent reviews and applies. `pi-roam plugin check <name>/plugin` is fine (it only reads files).
- Other apps, browsers and agents run on this machine: never kill by name (`pkill`, `killall`), only PIDs you
  started. Subagents make no commits or pushes. Send nothing to outside services or people.
- Never read, print or copy the contents of credential files (`~/.claude/.credentials.json`, `~/.codex/auth.json`,
  `~/.pi/agent/auth.json`, Pi's vault). Test with fakes.
- Memory is short: run anything heavy (test servers, Chromium, models) as `./heavy.sh <command>`, which queues it
  (`HEAVY_TIMEOUT` seconds, 420 by default). Plain `tsc` and `biome` need no lock.

## Setup
- Node: `export PATH=$HOME/.local/share/pi/install/current/node/bin:$HOME/.local/bin:$PATH` (26.15.1). No global npx.
- `./setup.sh` fills `node_modules` with tsc, biome, the test tools and a copy of the installed Pi Roam. Don't run npm
  in the root yourself.
- Pi Roam's docs and source: `node_modules/@earendil-works/pi-roam/` (`docs/`, `plugins/*` as source with a README
  each, `src/api`). `src/things` is not shipped: read `dist/src/things/*.d.ts` and `.js`.
- Start with `docs/writing-plugins.md`, then the recipe you need in `docs/recipes.md` (find by heading), and
  `docs/ui-extension-points.md`. `docs/target-api.md` is huge: read by section only.
- A small finished example with server, worker, page, unit, server and real-browser tests: `secrets/`.

## Things that cost time before
- The plugin folder may not hold a copy of pi-roam in `node_modules`, and no stray compiled `.js` beside `.ts` facets
  (always `tsc --noEmit`; the root tsconfig already emits nothing).
- Prefer no dependencies: Node has crypto, fetch, WebSocket and SQLite built in. If you truly need a package, put it in
  `<name>/plugin/package.json` and install it there with `--ignore-scripts`, and say so in your report.
- `plugin.json` needs `version`; names are `local.<name>`, kebab case; `pi.` is refused.
- `RequestId` and other ids may be type-only: `str<RequestId>()`. `invalid()` takes a fixed set of reasons (`"args"`).
- A registry is read from an object's `self` (`contribute(host, id, (self) => …)`), never from the facet's setup.
- Agent tools that only switch on and off: `toolSwitches`, `serveToolSwitches`, `switchedTools`, `switchesTools`,
  `switchesPage` (`docs/harness.md` "Agent tools"). Tool names: `agentTool(Kind.name, "verb")`.
- Pi's data and state folders are hidden from agents' tools. Files agents must read go elsewhere in the home
  (`ServerRuntime.home`, which is a temporary folder in tests).
- Every write to a server object is checked there, as the caller (`ctx.principal`): never trust the page.
- Tests: `./heavy.sh node --disable-warning=ExperimentalWarning --import @earendil-works/pi-roam/v1/testing/register
  --test --test-timeout=120000 "<name>/test/*.test.ts"`; browser tests need `PI_ROAM_BROWSER_TESTS=1` and
  `PI_ROAM_SHOTS=$PWD/<name>/shots/` in the environment. Session address: `/w/<pi>/<project>/<session>`.
- Look at your own screenshots (desktop and phone, light and dark) with the read tool before you call the page done.

## Quality
- Texts in `messages.ts`, plain and short. Look and behave like the built-in plugins: Elanor components, their
  tokens, no colours of your own. Works on a phone. Keyboard and screen reader usable.
- Comments say why, not what. Small files. No speculative options.
- Done means: `tsc --noEmit -p .` has no errors in your folder, `biome check --write <name>` is clean,
  `pi-roam plugin check` has no errors, and tests cover the main path end to end plus the refusals that matter.

## Report (your final answer)
What a person can now do; how to try it in two minutes; what you tested and the result; what doesn't work or was left
out; anything risky, any dependency, any setup the owner must do; the screenshot paths. Be exact about what you did not
verify. If the platform's API can't do something properly, say so instead of working around a safeguard.

## Questions
Never ask the owner directly (no question, secret or sign-in cards). Send it to the main agent (`main`) with your
recommendation, and carry on with what doesn't depend on it. The main agent settles it or asks him.

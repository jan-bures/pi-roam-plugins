# Usage

How much of your Claude, Codex and OpenCode Go plans is used and when the limits reset, plus what Pi itself used per
day and model. A page inside the coding app (in the sidebar under
Global, or as a tab beside a chat), a small figure in the title bar, a section in the session details panel when
`local.details` is installed, and one tool for agents.

## Plan limits

Off until an owner turns on **Read plan limits** on the Usage page. While it is on, Pi's server sends each sign-in's
access token to that sign-in's own provider, and nothing else:

| Plan | Address | Beside the token |
| --- | --- | --- |
| Claude (subscription) | `https://api.anthropic.com/api/oauth/usage` | |
| Codex (ChatGPT) | `https://chatgpt.com/backend-api/wham/usage` | the ChatGPT account id the token names |
| OpenCode Go | `https://opencode.ai/zen/go/v1/usage` | |

- These addresses are undocumented and may change or refuse. The page then says "Unavailable" with the reason, and
  keeps the last reading with its time. No number is ever guessed.
- Reading makes no model request. A provider is asked at most every 5 minutes, only while an owner has Pi open and
  visible or an agent asks; after a failure it waits longer each time (up to an hour), and after HTTP 429 at least as
  long as the provider says, Refresh included.
- The token comes from the model provider's published `authorize`, as for a model request, and lives in memory for one
  request. Pages, agents, logs and errors get percents, times and a fixed reason.
- A provider with an address, header or key of its own (Configure, `models.json`) is not asked.
- The request names itself `pi-roam-usage`. Anthropic may answer 429 to clients that aren't Claude Code; the plugin
  doesn't pose as it.
- Grok, ChatGPT (API sign-in), GitHub Copilot and Kimi are listed as "Doesn't report limits". Grok has an address, but
  only for requests posing as the Grok CLI.

## Used by Pi

Tokens and API-price cost per model and day for 24 hours, 7 and 30 days, from each conversation's own ledger (Durable's
`pi.usage`: answers, compactions, cache refreshes, tools and subagents). A session's worker reports its ledger while the
session runs, so no session is woken. The ledger has no dates: counting starts when the plugin is installed, and what a
conversation used before is not shown. A cache refresh after a run counts at the conversation's next request.

## For agents

`local__usage__tools__limits({})` answers `{ plans, note }`: per plan its limits (`limit`, `usedPercent`, `leftPercent`,
`resetsAt`), `readAt` and a `problem` when there is no fresh reading. Only the providers the session's agents may use.

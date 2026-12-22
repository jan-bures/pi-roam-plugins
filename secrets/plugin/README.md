# Secret requests

Agents ask for API keys, tokens and passwords in a private card in the conversation and the Inbox. What you type stays
out of chat, out of Pi's database and out of the model's context.

## How it works

1. An agent calls `local__secrets__tools__request` with a title, a reason, one to eight fields and optionally the page
   where you get the value.
2. You fill in the card and choose **Save securely**, or **Decline**.
3. Each value goes to its own file, `~/.local/state/pi-roam-secrets/<request>/<FIELD>` (folders 0700, files 0600).
4. The agent gets a notice without the value, then the files' paths from `local__secrets__tools__files`.
5. The files are deleted after 24 hours (checked hourly while Pi runs, and at each start).

## What it does not protect against

The agent's commands run as your user, so they can read the files: that is how they use the value. A command that
prints one puts it in the conversation. The tools tell agents not to; nothing stops them. Prefer keys with small limits
that you can revoke.

## Limits

- Only for sessions working on the machine Pi runs on; elsewhere the tool refuses before you are asked.
- One line per value, at most 4,096 characters, spaces around it trimmed: no multi-line private keys.
- Turn the tools off for a place under its Settings, **Secret requests**.

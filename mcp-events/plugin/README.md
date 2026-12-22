# MCP events

Wake a chat on an event from an MCP server. For example: “When the build on main finishes, check the result
and tell me whether it passed.” The listener runs on Pi's server without an open page or a running model.
A delivery starts a normal agent turn or queues a follow-up if the chat is busy. It isn't a phone notification by itself.

## Connect

1. As the owner, open **MCP events** beside the chat (or **Details → Manage subscriptions** with the details plugin).
2. **Add source** makes a Global source. Enter the server's MCP endpoint and choose **Make**. Use HTTPS or local
   HTTP. Don't include passwords, tokens, query strings or fragments. Choose only a server you trust: agents with
   Use access to this source can subscribe to events available to the account you connect.
3. If the server requires OAuth, **Sign in** in the source settings. If using the local return option from another
   device, paste the return URL only in Pi's sign-in form, never in the chat. The sign-in is separate from MCP tools;
   signing out here doesn't sign out the tools. Public endpoints work without signing in.
4. Ask the agent which events the server offers. Tell it the event, what to filter on, what to do, and whether to
   listen once (default) or every time. Check for **Listening**. For a job already underway, check its state after
   subscribing: it could have finished before the stream opened.

Open the same tab to inspect or remove a subscription. Removal stops future deliveries, not work already queued.
A paused subscription must be replaced. The session's agents can only list and stop their own subscriptions.
Turn agent tools on or off with the MCP event tool switches; remove existing subscriptions separately.

## How delivery works

- Streamable HTTP, MCP 2026-07-28 events extension: `events/list` and `events/stream` for push events. Not a
  resource subscription, webhook, polling loop, stdio transport or a listener for arbitrary JSON-RPC messages.
- `local__mcp_events__tools` offers `sources`, `discover`, `subscribe`, `list`, `unsubscribe`. Use the source ID
  from `sources` and the event name and filter schema from `discover`. The server validates filters.
- Each stream reconnects with backoff and the saved cursor. Catch-up depends on the server's retention and cursor
  support. A reported gap is flagged. Pi remembers recent event IDs and sends a stable request ID on a retry.
- Names, filters, prompts, status and cursors persist. Don't put secrets there. Event data goes into the chat as
  untrusted input (up to 12,000 characters), not a person's approval. The agent still has its normal permissions.
- Up to eight active subscriptions per session, 32 overall. To bound loops a subscription pauses if a delivery
  would exceed four wakes a minute or 24 an hour in a session, or 120 an hour across Pi. Up to 64 rows including
  completed and paused subscriptions are kept. Deleting the session removes its subscriptions.

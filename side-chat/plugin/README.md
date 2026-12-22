# Side chats

Ask a quick question about a session in a pane beside it, while its agent keeps working undisturbed.

## For people

- **Start one:** send `/btw <question>` or `/aside <question>` in a session's message field. The answer comes in a pane
  beside the chat (on a phone, a view of its own). The command alone opens an empty side chat, as do **+ → Side chat**
  and **New side chat** in the command menu (it can be given a key).
- **Ask about an answer:** press **Ask in side chat** under it. Select some of its words first to ask about those only.
  Nothing is sent until you send it.
- **It knows the chat so far**, this turn's finished steps too. It is shown above a line marking where the side chat
  starts. What the main chat does afterwards doesn't reach it: start a new one for that.
- **It can read, not change:** it reads files and looks things up. Writing, editing, commands, MCP servers
  (all but the owner's `web` search server) and every other tool that isn't known to only read are refused.
- **Bring an answer back:** **Add to chat** puts it as a quote into the main message field.
- **Find earlier ones** under **All side chats**, or in the session details panel if that plugin is installed. Closing
  a tab keeps the chat. The bin stops and unlists it; its text stays in the session's data until the session is deleted.
- Side chats are archived, restored and deleted with their session, and survive a restart.
- Whoever may write to the session's agent may open and delete them; whoever may read the session may read them.

## How it works

- A side chat is a fork of the conversation that no task owns (`Tx.forkConversation`, `ownerless`): not a subagent, so
  nothing lists it for the main agent, reports its answers or wakes it. The list is a document in the session's store.
- It forks at the newest entry, or before the last tool calls while those still run. Model, system prompt and tools
  stay those of the main chat, and the rules come as a message after the shared part, so the prompt cache holds.
- Tools are refused by a hook (`reading-tools.ts` lists the ones allowed), not taken away: another tool list would
  lose the cache.
- **`/btw` is taken at the send** (`composer-wrap.tsx`). Pi Roam has no extension point for a composer command, so the
  plugin replaces the `Composer` component with the one that was there before, its `send` wrapped. If another plugin
  replaces `Composer` too, only one of them wins, and if that isn't this one, `/btw` would reach the main agent as text.
- The buttons under answers replace `AnswerFoot`, drawing the built-in one with a button more. There is no published
  place for a menu on selected text, hence the button.

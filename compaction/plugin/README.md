# Early compaction

Pi summarizes a conversation when its model's context is nearly full. With a context of a million tokens that is very
late: every step re-reads it all. This starts the summary at a size you choose, 400,000 tokens unless you change it.

- **Setting:** Pi's Settings → **Compaction** → **Summarize after**. It applies to every session, from its agent's next
  step. **Only when nearly full** leaves it to Pi.
- **In the background:** the agent works on meanwhile. About the newest 20,000 tokens stay word for word. You still see the whole
  conversation, and the agent can search it.
- **Smaller models** (a context too small for the chosen size) keep Pi's own limit.
- `/compact` works as before.

It moves only Pi's point for background summaries (`HarnessSettings`, `compaction.modelOverrides`), per model as the
session's providers list them. If another plugin sets `compaction` too, Pi takes one of them and reports the other.

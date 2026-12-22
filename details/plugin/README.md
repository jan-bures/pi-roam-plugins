# Session details

A compact card beside a session's chat: where the session works, its Git
state, its subagents and its context, with room for other plugins' sections.

## For people

- **Show or hide it** with the button in the title bar (two stacked boxes, beside your name) or **Ctrl+I** (Cmd+I on a
  Mac); the command menu lists it as "Show or hide session details", and the key can be changed like any other.
- **On a wide window** it floats at the chat's top right, clear of the text and the message field. It starts open, and
  whether it is open is remembered per person and device, for every session. Where the margin at the right is too narrow
  for it, the chat and the message field move left together, just enough; closing the card centres them again. With the
  sidebar open that takes a window of about 1450 px. Without that room (a smaller window, a view open beside the chat)
  the button opens it as a popover, on a phone as a sheet. Those close again after use and change nothing that is remembered.
- **As a tab:** the "+" beside the chat's tab offers Details too, for keeping it open in a pane.
- **Machine and folder** of the main conversation. Hover for the full path; the button copies it.
- **Git:** the branch, commits ahead (↑) of and behind (↓) its remote branch, and uncommitted changes with lines added
  and removed. Press the changes to open Pi's Changes view. "Behind" is as of the last fetch: this never fetches. Nothing
  here commits, pushes or switches branches.
- **Subagents:** those working now, with what they do and for how long; the others, archived ones too, under Previous.
  A press opens one in Pi's own subagent view.
- **Context:** the figures under the message field: how full the model's context is, and the conversation's cost. A
  press explains them.

A section with nothing to say isn't drawn.

## When Git is read

As the details open, when a run of the session ends, and when you come back to the window (at most every 5 seconds).
Never on a timer, never while they are closed. A change made in a terminal shows at the next of these.

## For other plugins

Copy `contract.web.ts` into your plugin (contracts are bundled as copies and meet by name) and, in your web facet:

```ts
detailsSection(self, { section: "acme.polls.open", title: messages.message("polls"), order: 30, component: Polls });
```

`component` gets `{ session }`, is mounted only while the details show, and returns `null` while it has nothing to say,
which leaves out its heading too. Sections go between Subagents and Context by `order` (side chats 10, usage limits 20).
`useSessionSide()` and `useOpenConversation()` work inside.

## How it works, and what it leans on

- The branch and the changes come from Pi's review (`Vcs`), what the Changes view reads. The one thing it doesn't say,
  ahead and behind, is one `git rev-list --count` on the server (`tracking.ts`): no locks, no prompts, no fetching, and
  it reads commits alone, so no program a repository's configuration names runs. Only people who may use the machine get
  an answer.
- The context figures are the composer's own element: this plugin replaces `ComposerFooterView` with one that draws the
  built-in unchanged and lends its `figures` to the card. Another plugin replacing that token may win over it; the
  context row is then missing, nothing else. So it is for someone who can't write in the session.
- The chat moves inside Pi's drop zone (`AttachDrop`), which holds a conversation's whole view: this plugin replaces that
  token with the component that was there, its content able to reach past the pane's start edge (`chat-shift.tsx`). If
  another plugin's replacement of it wins, the chat stays centred and the card floats only where the right margin alone
  has room. Only the chat's own pane moves, never a subagent's or a side chat's.
- The button, the command and the card are mounted by the side view's `commands`, the published place inside a session's
  view. No contract gives the chat pane's size, so `room.ts` reads its box by the layout's `data-pane-body` mark. If a
  Pi update renames it, the card becomes the popover.

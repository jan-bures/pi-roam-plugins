# Voice calls

Talk with a session's agent. The voice listens while it speaks, so you can interrupt it, and it chats on while the agent
works. What needs work goes to **the session's own agent**, with its model, tools and history; the voice then tells you the
gist of its answer.

## Call

- Press the phone beside the microphone in a session's composer. The bar at the top shows the time and the words being
  said; mute or hang up there, or just say that you are done: the voice judges what you
  mean, not certain words. "End the call once that is committed" works too: the agent ends it then. The call goes on while you look at other pages of this Pi, and ends when you close or
  reload the page.
- What you ask for appears in the chat as your message, with what was said just before it. Small talk that led to no
  request is not kept.
- Messages you type meanwhile work as always, and the voice tells their answers too.
- It knows the last eight messages of the chat when it starts. It asks back before passing on something hard to undo that
  it may have misheard; the agent is asked to do the same.
- It hangs up after 5 quiet minutes, unless the agent is working.

## Whose voice, and where the sound goes

OpenAI's GPT-Live, with the **OpenAI Codex sign-in** of this Pi (a ChatGPT plan). Its use may count towards the plan's
limits. The sound goes straight between your browser and OpenAI; Pi's server only connects the call and never gives the
sign-in to the page. OpenAI also gets the chat's last messages and the answers it reads out. Only the Pi's **owner** can call.

**This way of calling is not documented by OpenAI for other apps.** It is the one its own Codex app uses, asked openly as
Pi. It may change, stop or be refused at any time; then the call says so and the rest of Pi is unaffected. All of it is in
`dial.ts`.

## Needs

- HTTPS or localhost (browsers give the microphone to no other page), and a browser with WebRTC.
- A phone may cut the call when its screen locks.

The icons are from Google's Material Symbols (Apache 2.0).

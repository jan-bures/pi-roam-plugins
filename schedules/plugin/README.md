# Schedules

Starts an agent at a time, again and again, or when a webhook arrives. Open **Schedules** in the
coding app's sidebar, or beside a chat from its **+** menu, or ask an agent: "every weekday at 9, check CI", "in 2 hours, look at the deploy".

## Where it shows

- **The sidebar**: the page is one thing in Pi, listed with Global's things and opened beside the sidebar. While the
  sidebar's things are switched off, a link under Search stands in.
- **Beside a chat**: a tab of the session. A new schedule there starts with this session as its target.
- **The session details panel** (the `local.details` plugin, if installed): the schedules that run in this session or
  were made by its agent.

## A schedule

- **When**: once, every so many minutes, hours or days, at a time on chosen days, a five-field cron line, or a webhook.
  Times are in the schedule's own time zone.
- **Where**: a new session each run in a place you choose, or one session. The model and folder are the place's session
  defaults.
- **Daylight saving**: a time of day runs once a day. A time the clock skips runs later by the jump (02:30 becomes 03:30);
  one it repeats runs the first time. "Every N minutes" and cron lines with `*` hours count real time.
- **Server down**: one missed run starts once when it is back, if it was due in the last 6 hours: a 9:00 check still helps
  after lunch, not the next day. Older ones are listed as missed. The same due time never runs twice.
- **Overlap**: a timed run is skipped, and listed so, while the schedule's last run is still going. Webhook deliveries to
  one session queue there instead. A run waits for work someone else started in that session.

## Who it acts for

A schedule acts for whoever made it, and every run checks again that they may still make sessions there, or write to that
session. If not, the run is refused and the schedule paused. The agent sees the sender as the schedule, not as a person.

An agent's schedule acts for its session, shows "Made by the agent of …", and runs in its own session or in new sessions
where its agents may make them. It ends with its session. Agents see and change only the schedules their session made.
Limits: 15 minutes between runs (5 for people), 10 per session, 30 for all agents, 30 starts an hour for all agents.
Turn the tools off for a place under its Settings, **Schedule tools**; schedules made already go on.

## Webhooks

People set them up on the page; agents can't, since an address in an answer stays in the transcript.

- The address is shown once and stored as a hash. **New address** replaces it, and the secret, at once.
- **Check signatures** (on by default) wants GitHub's `x-hub-signature-256`. The secret is kept in Pi's vault.
- `POST` only, 256 KB at most; the agent sees the first 32,000 characters. 10 runs a minute, 60 an hour.
- A delivery id seen in the last 7 days is ignored (`x-github-delivery`, `webhook-id`, `x-gitlab-event-uuid`,
  `x-delivery-id`, `idempotency-key`). With signatures, so is the same body again: a service that signs identical bodies
  must put a time or id in them.
- The body goes to the agent between random marks, as data not to be obeyed. It can't choose the prompt, place or model.
  That lowers the risk of an agent following a stranger's words; it does not remove it. Give webhook runs little power.

**Outside services can't reach a Pi on a private network.** To let one in, expose only
`/x/local.schedules/hook/<id>/<token>` through a proxy or tunnel, never the whole Pi. The proxy must send a host name Pi
answers to (Settings, Public address).

## How it runs

One loop on the server looks every 5 seconds, so a run starts a few seconds after its time; after a server start it waits
10 seconds first. A due time becomes a stored run in the same commit that moves the schedule on. "Finished" means the
session stopped working, not that the task succeeded.

No dependencies.

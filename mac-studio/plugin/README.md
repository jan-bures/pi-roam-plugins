# Mac Studio

Models of an OpenAI-compatible gateway on a Mac Studio. It finds the gateway's models by itself, keeps the last known
list across restarts and while the Mac is off, looks again every 15 minutes, and has **Refresh models** in Settings.

It uses what the terminal Pi already has: the address from `providers.mac.baseUrl` in `~/.pi/agent/models.json`, the key
from `mac.key` in `~/.pi/agent/auth.json`.

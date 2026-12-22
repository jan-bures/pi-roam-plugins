# Dictation

Speak into the composer. The words are transcribed on this Pi's own server and land at the caret of your draft; nothing
is sent until you press Send.

## Dictate

- Press the microphone beside Send, or `Ctrl+Shift+D` (`⇧⌘D` on a Mac). Press again to stop: the text appears in your
  draft. `Escape` or × discards. Change the keys in Pi's keyboard shortcuts ("Dictate", "Discard dictation").
- To send at once, press Send (or `Enter` in the text) while recording: it stops, adds the words and sends the message. If
  no speech was heard or something failed, nothing is sent and your draft stays. Stay in the conversation until it is sent.
- You can go on typing meanwhile. It works on the start screen too, before a session exists.
- A recording lasts at most 5 minutes; then it stops by itself and its text is added.
- Leaving the conversation discards a recording, and one still being transcribed.
- The model hears 25 European languages by itself, Czech and English among them. Pause briefly before you switch
  language: within one breath it may write one language and leave out the other.

## Where your voice goes

The browser records 16 kHz mono sound in memory and sends it to this Pi, signed in as you. The server hands it to a
process of its own, answers with the text, and drops both. Neither is written to disk or logged. Any signed-in person of
this Pi may dictate; agents can't.

The speech process starts when you begin to dictate, holds about 0.9 to 1.4 GB of memory, handles one recording at a time and
stops after 5 idle minutes. It isn't started with less than 1.5 GB available.

## The speech model

NVIDIA's Parakeet TDT 0.6b v3 (CC BY 4.0), int8, exported by the sherpa-onnx project. Pi's Settings, **Dictation**, shows
the one in use. It is looked for in the folder set there; with none set, in the plugin's own download, then in Droid's
voice cache (`~/.cache/droid/voice`), which is only read. With no model, that page offers the official download from
k2-fsa/sherpa-onnx's GitHub release with its size and checksum, and starts it only when you press it.

## Needs

- HTTPS or localhost: browsers give the microphone to no other page. Chrome or Edge; Firefox can't record at 16 kHz.
- Linux x64, and in this folder `npm install --ignore-scripts`: `sherpa-onnx-node` 2.0.4 (Apache 2.0) and its prebuilt
  `sherpa-onnx-linux-x64`.
- `tar` and `bzip2` for the download.

The microphone icon is from Google's Material Symbols (Apache 2.0).

# Box Box

**A computer you can hand to someone while it's still running.**

Try it: **https://lsid25.github.io/box-box/**

![The race moving from one computer to the other, getting unplugged, coming back, then freezing into a QR code](docs/demo.gif)

Okay so, there's a tiny computer running inside this web page, and it's playing a racing game. You can:

- **Box, box**: move it to the other computer in the middle of the race. It doesn't lose anything.
- **Unplug it**: literally kill the computer it's on. The race comes back on the other one in about 0.3 seconds.
- **40 stops**: move it 40 times in a row, then check it against a copy that never moved.
- **Freeze to a link**: put the whole thing in a link or a QR code. Send it to a friend and they finish your race, on their phone, from the exact same frame.

That last one is my favourite. It's not a save file. It's the actual computer, and it's about 40 bytes.

## Why I made this

When my mom took my phone away, I used to run BlueStacks on our Windows 7 PC so I could keep playing Clash of Clans. So yeah, I've been into running computers inside other computers for a while.

Virtualization is still my favourite thing in tech. The coolest part of it is live migration, where you move a server to another machine while people are using it and nobody notices. The problem is you can't really *see* it. I'm also a big F1 fan, and a pit stop is kind of the same thing: come in, change everything, get back out before anyone notices. So I put the two together.

"Box, box" is what the team says on the radio when they want the driver to pit.

## How to drive

Up and down arrows, or W and S. On a phone, use the buttons or tap the top and bottom of the screen. If you do nothing, the autopilot drives. If you crash, the autopilot takes over again.

It gets faster at 15 cars. Then something happens at 44.

## How it works, the short version

The computer is a [CHIP-8](https://en.wikipedia.org/wiki/CHIP-8), which is a design from the 1970s. It has 4,096 bytes of memory and a 64 by 32 screen. The game is 423 bytes of assembly, and it has no idea it's being paused, moved or killed.

Each box is its own Web Worker, so they don't share any memory. The only way from one to the other is to pack up the machine and send it.

Written out in full, the machine is about 4,400 bytes. My first version of the link got that down to around 170, and it worked, until I found out claude.ai cuts off anything past 128 characters in a link. So now there's a small prediction model that has seen 30 races and knows what the machine usually looks like. Only the parts it guesses wrong go in the link. That's how it gets to about 40.

If you want the full explanation, it's in [docs/how-it-works.md](docs/how-it-works.md).

## Run it yourself

No build step and nothing to install. You just need a local server, because Web Workers don't run from a plain file.

```
git clone https://github.com/lsid25/box-box.git
cd box-box
python3 -m http.server
```

Then open http://localhost:8000.

To run the tests you need Node:

```
npm test
```

It plays 20 races twice, once left alone and once moved to a new machine every 53 ticks. They have to match on every single tick, or it fails.

## What's in here

| File | What it does |
| --- | --- |
| `vm.js` | The computer itself, and how it gets packed into a link |
| `host.js` | One box. Runs the computer inside a Web Worker |
| `app.js` | Moving, unplugging, freezing and driving |
| `motion.js` | My portrait, the track, the photos and everything else that moves |
| `game/race.asm` | The racing game |
| `model.js` | What the prediction model learned |
| `portrait.js`, `photos.js` | My photos as grids of brightness levels |
| `tools/assemble.js` | Turns `race.asm` into bytes and puts them in `vm.js` |
| `tools/train.js` | Plays the 30 races and writes `model.js` |
| `test/test.js` | The tests |

One warning: if you change the game or retrain the model, old frozen links stop opening. They only work with the version they were made with.

## What it's not

- It's not running Windows or Linux. It's a really small computer.
- The two boxes are in the same browser tab. When you open a frozen link on your phone though, that's really a different device.
- If two people open the same link, there are now two of it. A real data centre would stop that from happening. This doesn't.

## Credits

QR codes are made with [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) by Kazuhiko Arase (MIT). The font is [NTR](https://fonts.google.com/specimen/NTR).

The code is MIT, so do what you want with it. My portrait and photos are not part of that, please don't reuse them.

Made by Siddiq Mohamed in Toronto. Say hi on [LinkedIn](https://www.linkedin.com/in/siddiq-lal-moham/).

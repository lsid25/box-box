# How it works

This is the long version. If you just want the idea, the [README](../README.md) is enough.

## The computer

It's a CHIP-8, in `vm.js`. The whole state of it is:

| Part | Size |
| --- | --- |
| Memory | 4,096 bytes |
| Screen | 64 x 32 pixels, so 256 bytes |
| Registers | 16 bytes |
| Everything else (where it is in the program, timers, call stack, random numbers, tick count) | about 14 bytes |

That's it. If you copy those, you've copied the computer.

The random numbers matter more than you'd think. The game asks for random lanes, so if each box had its own randomness, the race would go differently after a move. The generator is part of the machine, so it moves too.

## Moving it (Box, box)

This is live migration.

1. The page tells box A to stop.
2. Box A stops between two ticks, packs the machine up and sends it.
3. The page passes it to box B.
4. Box B unpacks it and checks the checksum. If it's wrong, it refuses to run it.
5. Box B runs the next tick. The clock on the page is the gap between A stopping and B running.

Real data centres do one more thing. They copy most of the memory while the machine is still running, so the stop at the end is short. This machine is so small that you can just send all of it.

## Unplugging it

This is failover, and it's different from moving, because box A doesn't get to say goodbye. The button calls `terminate()` on the worker and it's just gone.

- While it runs, the active box sends a checkpoint every 15 ticks, which is a quarter of a second.
- It also sends a frame 60 times a second. That's its heartbeat.
- Every 50 ms the page checks if a frame came in. Six checks in a row with nothing means the box is dead.
- The page terminates the old box, just in case it was only slow, and then starts the other one from the last checkpoint.

That "just in case" step is called fencing. Without it you could end up with two copies both thinking they're the real one, which is called split brain.

So you lose up to a quarter of a second of racing. That's the difference between failover and migration.

## 40 stops

This is the proof that nothing gets lost. While the machine bounces between the boxes, every key press gets logged with the tick it happened on. After 40 moves, the page takes the snapshot from the start, plays the same key presses on a machine that never moves, and compares the two. Same checksum means same machine.

`npm test` does the same thing for 20 whole races, comparing on every tick.

## Freezing it into a link

The link is the page's address, then `#`, then the machine. Browsers don't send the part after `#` to the server, so the machine only exists in the link.

### Why it had to be so small

The first version left out all the memory that matched the starting image and squashed the rest. That came to around 170 bytes, or about 230 characters. Then it got tested on claude.ai, where the page was first hosted, and it turned out anything past 128 characters after the `#` gets thrown away. 128 characters is 95 bytes. So it had to be about half the size.

### Guessing

The trick is that most of the machine is predictable. The edges of the track never move. The cars always have the same shape. If you've seen the left half of a car, you know the right half.

So `tools/train.js` plays 30 races, and for every bit of the machine it counts how often that bit was a 0 or a 1 in that situation. For a pixel, the "situation" is the 12 pixels around it that you already know. For a register, it's which register it is and what some of the others are. That becomes `model.js`.

Packing goes through the machine one bit at a time and asks the model how likely a 1 is. That goes into an arithmetic coder, where a bit you saw coming costs almost nothing and a surprise costs a lot. Unpacking asks the same model the same questions in the same order, so it always knows what the packer was thinking.

Both sides have to get the exact same numbers, or everything after the first mistake is garbage. So it only uses whole numbers, no decimals.

### What ends up in it

| Part | Typical size |
| --- | --- |
| Time it was frozen, and how many times it's moved | 4 bytes |
| Checksum | 4 bytes |
| Processor | 12 bytes |
| Memory that changed | 4 to 10 bytes |
| Screen | 10 bytes |

Over 2,720 snapshots in the tests, the smallest was 25 bytes, the biggest was 51 and the middle was 38.

Then it's written as letters and digits only, because some apps break links that have other characters in them. The longest one was 69 characters.

### If the link gets damaged

The checksum covers the whole machine, plus the time and the move count. The tests take a snapshot and flip every bit in it, one at a time. None of them get through.

It's there to catch mistakes, not attackers. Someone who reads the code could make their own valid snapshot. The worst they can do is give you a weird race, since the machine can't touch anything outside itself.

## The game

`game/race.asm`. A few things worth knowing:

- There's no code for collisions. CHIP-8 tells you if a sprite you drew touched something that was already there, so the game draws your car last and checks that.
- Everything gets erased by drawing it a second time in the same spot.
- The two other cars stay the same distance apart, so there's always a way through.
- It writes your steering into memory as you drive. That's the line you see moving in the memory view.

## The page

- My portrait and the photos are grids of brightness levels, and each square's size is how bright it is. The real photos are underneath, and pointing at one cuts a hole in the pixels.
- The track is one long path from the top of the page to the bottom. Your scroll position decides where the car is on it.
- If your device is set to reduce motion, the page stays still. The race still works.

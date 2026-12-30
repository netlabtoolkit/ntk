# Who can use a board: board code and Let someone help

**Status:** plan, nothing built (2026-12-28). Decided by Phil: **Let someone help** rather than teacher codes, and all of it after 2.0.0-alpha.6; Let someone help (step 3) waits for 2.1, the classroom release (2026-12-28), while steps 1-2 come before 2.0's beta.1; CircuitPython 11 comes first. The rest is suggested (Claude).

Today anyone on the same network can connect to a board: push a patch, pull the one on it, or control its pins. This plan gives each board a code that its owner's NTK handles by itself, and a way to let someone else in for a few minutes.

## Contents

- [Step 1: Pull leaves passwords out](#Step-1:-Pull-leaves-passwords-out)
- [Step 2: a code per board](#Step-2:-a-code-per-board)
- [Step 3: Let someone help](#Step-3:-Let-someone-help)
- [What this doesn't protect](#What-this-doesn't-protect)
- [Considered, not chosen](#Considered,-not-chosen)
- [To decide](#To-decide)
- [Testing](#Testing)

## Step 1: Pull leaves passwords out

CloudIn and CloudOut save their password (on Adafruit IO, the key) in the patch, and Pull sends the whole patch back. The board should blank those fields before it answers a Pull.

Pushing a pulled patch would then wipe the board's working password. So Pull marks each one as "kept on the board", and Push with that mark leaves the board's own copy in place, matched by widget. Typing a new password replaces it.

Works without a code, and with older NTK versions, except that they lose the password on a Push after a Pull. The release notes should say so.

## Step 2: a code per board

- **Set Up Board** makes a long random code, saves it in the board's `settings.toml` and remembers it in NTK, stored encrypted (Electron `safeStorage`), not in the patch.
- **Connecting:** the board sends a random challenge, and NTK answers with an HMAC of it made with the code. The code never crosses the network. A new challenge each time, so an old answer can't be reused.
- **Covers everything:** Push, Pull, Monitor and live control. Only the status question (is something running?) works without it.
- **Another computer of the owner's:** NTK asks for the code once. Show it in Set Up Board, over USB.
- **A board without a code** works as it does now.
- **Needs** `hmac`, which CircuitPython 11 adds (#156). Check whether 10.3.1 has enough to do it by hand if 11 is delayed.

## Step 3: Let someone help

A student asks a teacher, or another student, for help with their board.

A board serves one NTK at a time; a second one is told it's in use by another computer. And a patch being used live is only in the student's NTK, not on the board. So the board is handed over and handed back:

1. The student clicks **Let someone help**. NTK offers to push the current patch, so the helper sees what the student has, and warns if a widget in it can't run on the board.
2. The board makes a **help code**: 8 letters and digits, without look-alikes such as 0 and O. NTK shows it large, with the board's name, and the board's screen shows it too.
3. The student's NTK lets go of the board and says "Waiting for your helper", with the time left and **Stop**.
4. The helper chooses **Help with a board** in their own NTK and enters the board's name and the code. NTK first offers to save their own patch, since Pull replaces the canvas.
5. The helper can Pull, Monitor, Push and control the board. The board's screen says "Someone is helping".
6. The helper clicks **Done**, or the time runs out. The student's NTK reconnects and offers to **Pull** any changes. Their own version is kept as a file first, so nothing is lost.

Rules:

- The help code works for 10 minutes, for one helper, and ends at **Done**, at **Stop**, or when the board restarts. The student can add time.
- After 5 wrong tries it stops working.
- **Stop** has to work while the helper is connected, though the board serves one NTK at a time. So the board must accept a short "stop helping" message, signed with the board code, on a second connection.
- The helper never gets the board code.

Without a board code there's nothing to unlock, but the handover is still useful. It could be built first.

## What this doesn't protect

- **Traffic isn't encrypted.** Someone capturing it on the network can read a patch as it's pushed, passwords included.
- **USB.** Whoever can plug into the board can read its files, WiFi password and code included.
- **A captured help code exchange** could be worked out by guessing, but only helps while the code is still valid.
- **Patches that need the computer.** Camera, speech, LLM and similar widgets don't run on the board, so a helper can't see them this way. Then the student exports the patch, or the helper sits at their computer.

## Considered, not chosen

- **Teacher codes** (2026-12-28): a class secret on the teacher's computer, and a different code from it on every board, so a student can't open other boards. More to set up. Could follow if teachers manage many boards, or need to get in when the student isn't there.
- **One shared code for a class:** any student could read it from their own board and open all the others.
- **A button on the board** that allows Push for two minutes: no good for boards built into a project, and not every board has a usable button.

## To decide

- Which release after alpha.6, and do the steps go together?
- Should a helper be able to Push straight away, or should the student allow it separately?
- Is a code on by default for new boards, or a choice in Set Up Board? Suggested: on.
- What happens when the owner loses the code? Suggested: plug in over USB and make a new one.

## Testing

- XIAO S3, C6 and Pico 2 W; NTK on two computers.
- Wrong code, expired code, two helpers at once, the helper's computer going to sleep, the board restarting halfway.
- **Stop** while the helper is connected.
- An older NTK with a board that has a code: a clear message, not a silent failure.
- Pull, then Push, on a patch with a cloud password: it still connects.

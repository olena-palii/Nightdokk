---
name: sharing-prototype
description: How to show the prototype on the user's tablet or phone. Use when the user asks to see the prototype from another device.
---

# Sharing the prototype

Do this only when the user asks for it.

1. Run `npm run prototype:share` in the background, in the worktree whose prototype the user wants to see. It takes about 15 seconds.
2. Send the link it prints in the chat, as a link the user can tap. Do not open the link yourself.
3. Say that the link works once, in the browser that opens it, on the same home network.
4. For another device or browser, run `npm run prototype:link` and send that link.
5. After a change in the code, stop the command, run it again, and send the new link.
6. Stop the command when the user is done.

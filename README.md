# Tel Aviv

Work on one project together, each from your own Claude or Codex. Say "send the shop menu to Jake's Codex", Jake clicks **Run** once, and the result comes back to you.

## Install

Paste this into your Claude or Codex:

> Install Tel Aviv: clone https://github.com/okanfaz2023-del/tel-aviv into a temporary folder and run its install.ps1. If Git or Node is missing, ask me before installing it. Then tell me to restart you.

Or open PowerShell and paste this line. It needs [Git](https://git-scm.com/download/win), and installs Node if that's missing:

```powershell
git clone https://github.com/okanfaz2023-del/tel-aviv "$env:TEMP\tel-aviv"; powershell -ExecutionPolicy Bypass -File "$env:TEMP\tel-aviv\install.ps1" -InstallMissing
```

Restart Claude and Codex, then tell either one: *connect me to Tel Aviv*. It finds your invitation by itself.

## Remove

Tell your Claude or Codex *remove Tel Aviv from this computer*, or open PowerShell and paste:

```powershell
node "$HOME\.tel-aviv\app\src\setup.mjs" --remove
```

It disconnects Claude and Codex and takes off the icon and the program. Your projects, backups and job results stay.

## Updates

When there's a new version, the Tel Aviv window shows **new version ready. update**. Click it once. The window closes and comes back on the new version. If a new version doesn't start, you keep the one you had.

Needs Windows, and a GitHub account with access to the private project.

The installer connects both Claude Code and Codex by itself, for every project. To check, ask "can you see the Tel Aviv tools?" after restarting.

Other apps that support MCP can use it too: add a local (stdio) server with the command `node` and the argument `C:\Users\YOU\.tel-aviv\app\src\mcp.mjs`. They can send jobs, but jobs only run on Codex or Claude.

## Use

Just talk to your Claude or Codex:

- "Who's working on what?"
- "I'm doing the town map, claim it."
- "Send this part to Jake's Claude."
- "How's the job going?" and "Bring it in."
- "Undo Sam's shop change."

You don't have to ask for the rest. When your AI starts something it takes that part and gets the latest version. When it's finished, the work goes on its own branch and into the project, or to the owner for an OK.

## Keeping the project safe

- **Friends never touch the real project.** Say "share this project with jake". Tel Aviv makes a separate private team copy and invites them to that. The real project stays with its owner alone.
- **Only approved work reaches it.** The owner's Tel Aviv copies approved work from the team copy into the real project, and keeps another copy of every approved version on the owner's computer. It only adds. It never deletes or rewrites what's there.
- **The owner decides.** By default, nobody else's work goes in until the owner clicks **add it**. The window says how many files it adds, changes and deletes.
- **Automatic is a choice.** The owner can let finished work in by itself, for each project separately, with the switch beside the project's name.
- **Two people, one file.** Both are warned. If the same lines changed, nothing is replaced until both versions are combined.
- **Undo.** Any merged piece can be taken out again without losing later work.
- **If someone wrecks the team copy,** everything pauses, nothing spreads to anyone's folder, and the owner can put it back with one click. The real project isn't affected.
- **Big deletes and rewrites** always need the owner, even on automatic.
- **Jobs are the one thing to be careful with.** A job runs on your computer with your normal tools. It isn't given your GitHub sign-in and is told to stay in its own folder, but that isn't a lock. Only click Run for people you trust.

## Good to know

- A job runs on the other person's computer and account, with their normal tools. Nothing runs until they click Run.
- If their computer is missing a tool, the job isn't sent, and you're told what to fix.
- Jobs, claims and results live in the private GitHub project. Anyone with access to it can read them.
- Each computer shares the names of its connected tools and a few known programs with the team. Your team also sees the name of what you're working on. Nothing else about your computer or chat is shared unless you send it in a job.
- Tel Aviv never sees or saves a Claude or Codex login. GitHub's sign-in stays in Git's own storage.

Test it with `npm test`.

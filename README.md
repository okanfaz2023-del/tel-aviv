# Tel Aviv

Work on one project together, each from your own Claude or Codex. Everyone builds at the same time, finished work comes together by itself, and nobody can wreck the real project.

**You need:** Windows, a free GitHub account, and Claude Code or Codex.

## 1. Install it

Everyone does this once. Copy this, paste it into your Claude or Codex, and send it:

```text
Install Tel Aviv: clone https://github.com/okanfaz2023-del/tel-aviv into a temporary folder and run its install.ps1. If Git or Node is missing, ask me before installing it. Then tell me to restart you.
```

Then **restart Claude and Codex**. To check it worked, ask: *can you see the Tel Aviv tools?*

It connects both apps by itself and puts a Tel Aviv icon on your desktop.

<details>
<summary>Or install it from the command line</summary>

Install [Git](https://git-scm.com/download/win) if you don't have it. Then open PowerShell, paste this line and press Enter. It installs Node too if that's missing.

```powershell
git clone https://github.com/okanfaz2023-del/tel-aviv "$env:TEMP\tel-aviv"; powershell -ExecutionPolicy Bypass -File "$env:TEMP\tel-aviv\install.ps1" -InstallMissing
```

</details>

<details>
<summary>Use it from another app</summary>

Any app that supports MCP can connect. Add a local (stdio) server with the command `node` and the argument `C:\Users\YOU\.tel-aviv\app\src\mcp.mjs`. It can send jobs, but jobs only run on Claude or Codex.

</details>

## 2. Start or join a project

**It's your project.** It has to be a private project on GitHub that only you have access to. Open your Claude or Codex in the project's folder and say:

```text
Share this project with GITHUB_NAME on Tel Aviv
```

It makes a separate team copy, invites your friend to that, and writes a message for you to send them. Your real project stays yours alone.

**You were invited.** After installing, say:

```text
Connect me to Tel Aviv
```

It finds your invitation, asks if you want to join, and downloads the team copy.

## 3. Work together

Open Tel Aviv from the desktop icon and keep it open while you work. It's only on while that window is open. Then just talk to your Claude or Codex like normal.

When it starts something, it takes that part so nobody else works on it, and gets the latest version. When it's finished, the work goes to the team by itself. You can also say:

- "Who's working on what?"
- "Send this part to Jake's Codex." Jake clicks **Run** once, and the result comes back to you. Your Claude or Codex waits for it and carries on by itself, without using any usage while it waits. Just leave it open. If you close it, it hears about the job next time you talk to it.
- "How's the job going?"
- "Undo Sam's shop change."

**More than one project?** Each gets its own tab at the top of the window, with a number when something there needs you.

**The owner picks how it flows**, with the switch beside the project's name:

- **friends ask me first:** nothing goes in until the owner clicks **add it**. This is how every project starts.
- **friends add freely:** finished work goes straight in, for when everyone is building at once. Big deletes, rewrites and anything with a red warning still wait for the owner.

**Nobody has to ask for the latest version.** Everyone's folder gets the team's latest by itself, also while they're in the middle of something: their own work is kept and the new parts are added to it. If two people changed the same lines, nothing is replaced and it's their Claude or Codex that puts the two together.

If you own the project and work in your main folder, Tel Aviv asks once if it should keep that in step too. Then what you finish and save to GitHub goes to the team by itself, and work you let in lands in your folder by itself. It never touches a file you're still changing. It doesn't send anything that deletes a lot of files or has a key in it. The button at the bottom right of the window switches it on and off. Parts you build in Roblox Studio still have to be saved to the project first.

## Build a Roblox game together

Everyone gets **their own copy of the game** in Roblox Studio, so nobody steps on anyone. Scripts and things built in Studio both travel through the project, so they're claimed, shared, approved and undone the same way.

**You need:** Roblox Studio connected to your Claude or Codex. In Studio open **Assistant**, then **... > Manage MCP Servers**, turn on **Enable Studio as MCP server**, and pick your app under **Quick connect**. You don't need Rojo or Team Create.

1. Say *"open our game in Studio"*. Your copy opens with everyone's latest scripts and parts.
2. Build. Say what you want, like *"make a tower by the bridge"*. Small parts are best: one person on the tower, one on the bridge.
3. When it's done it's saved and shared. Others get it with *"get the latest in Studio"*.
4. **Owner only:** open the real game in Studio and say *"put it in the real game"*. You see what will change and click **put it in**. It's never published for you, and a copy of whatever it replaces is kept on your computer.

**Want to build live in one game instead?** For a game you're making together just for fun, everyone can build in the same Roblox game at once and see each other's work straight away.

1. Make a new game in Studio, publish it, turn on Team Create and give your friends edit access on Roblox. Not sure how? Ask your Claude or Codex to help.
2. With that game open, say *"let's build live in this game"*, or click **roblox: own copies** in the Tel Aviv window. Read the question and click **build live here**.
3. Everyone opens that game in Studio and builds. Each Claude and Codex still claims its part first, so they stay off each other's.

**If something gets wrecked,** say *"put the tower back"*. While the Tel Aviv window and the game are open, it checks the game about once a minute and keeps copies of everything in it, whoever made it, using none of your Claude or Codex usage. If a big part vanishes at once, you get a warning with a **put it back** button. Only the thing you name comes back, and everyone else's work stays. Terrain, lighting and other settings aren't copied, and something made and deleted within the same minute can be missed. The copies stay on your computer for two weeks, up to 2 GB.

Only the owner can switch it, one project at a time, and one click goes back to own copies. Live means no OK from you first, and friends can change or delete anything in that game, so never use it for a game you'd hate to lose. Tel Aviv refuses a game you've already used as the real one behind own copies, and a project that keeps its scripts as files.

**Want to test a friend's work first?** With own copies, clicking **add it** puts it in the project, not in your real game. Say *"get the latest and open our game in Studio"* and try it in your own copy. Like it? Do step 4. Don't? Say *"undo Jake's tower"*.

**Already have a game?** Scripts need to be files in the project, with a `default.project.json` that says where each folder goes. For maps that only exist in Studio, the owner opens the real game and says *"save Workspace/Map/Town from the real game into the project"*. This only reads the game.

**Good to know**

- With own copies, don't give friends edit access to the real game on Roblox. That would let them go around Tel Aviv.
- Two people's versions of the same built part can't be mixed. You're asked whose to keep.
- Terrain, and settings such as lighting, aren't carried over. Neither are links from one saved part to something outside it.
- Studio uses a lot of memory, and a job opens its own Studio window while it runs.

## Update it

When there's a new version, the window shows **new version ready. update**. Click it once. The window closes and comes back on the new version. Then restart Claude and Codex.

## Remove it

Open PowerShell, paste this line and press Enter, or give it to your Claude or Codex to run:

```powershell
node "$HOME\.tel-aviv\app\src\setup.mjs" --remove
```

It disconnects Claude and Codex and takes off the program and the icon. Your projects, backups and job results stay.

## Keeping the project safe

- **Friends never touch the real project.** They're invited to a separate private team copy. The real project stays with its owner alone.
- **Only approved work reaches it.** The owner's Tel Aviv copies approved work from the team copy into the real project, and keeps another copy of every approved version on the owner's computer. It only adds. It never deletes or rewrites what's there.
- **The owner decides.** By default, nobody else's work goes in until the owner clicks **add it**. The window says how many files it adds, changes and deletes.
- **Letting work in freely is a choice.** Only the owner can switch it on, for each project separately.
- **Two people, one file.** Both are warned. If the same lines changed, nothing is replaced until both versions are combined.
- **Undo.** Any merged piece can be taken out again without losing later work.
- **If someone wrecks the team copy,** everything pauses, nothing spreads to anyone's folder, and the owner can put it back with one click. The real project isn't affected.
- **Big deletes, rewrites and red warnings** always need the owner, even when friends add freely.
- **Files that control your AI can't slip in either.** Some files tell your Claude or Codex what to do, or can run things on your PC. If a friend's work or a job brings one, you get a red warning that names it, and you can read it first.
- **Scripts can't hide inside builds.** If a tower has scripts in it, you're told before you add it and again before it goes into the real game, and you can read them right there. Tricks often used for backdoors get a red warning. No red doesn't prove a script is safe, so read it or ask your Claude or Codex. In a live game people build straight into it, so there's no question first.
- **Jobs are the one thing to be careful with.** A job runs on your computer with your normal tools. It isn't given your GitHub sign-in and is told to stay in its own folder, but that isn't a lock. Only click Run for people you trust.

## Good to know

- A job runs on the other person's computer and account, with their normal tools. Nothing runs until they click Run.
- If their computer is missing a tool, the job isn't sent, and you're told what to fix.
- Jobs, claims and results live in the private GitHub project. Anyone with access to it can read them.
- Each computer shares the names of its connected tools and a few known programs with the team. Your team also sees what you're working on and the names of the project files you're changing. If you own the project and work in your main folder, that counts too: they see the names of the files and the titles of what you finished, never what's inside. Nothing else about your computer or chat is shared unless you send it in a job.
- Tel Aviv never sees or saves a Claude or Codex login. GitHub's sign-in stays in Git's own storage.

- Anyone you invite can read everything in the team copy, including its older versions, and could keep it. Only invite people you trust with the project.

Working on Tel Aviv itself? Test it with `npm test`.

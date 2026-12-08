# Aries

**A gamified productivity system with real stakes.**

Most todo apps let your tasks rot in peace. Aries doesn't. Every task has a health bar that decays over time. Neglect it too long and it dies. Your habits build a skill tree. Your daily output earns gold. Death means losing data.

It's not a checklist. It's a game you play with your own life.

![The Aries skill tree in check-in mode](docs/screenshots/skill-tree.png)

---

## How it works

### Node-based skill tree

Your whole productivity system lives on one canvas, inspired by the skill trees in *Path of Exile* and *Final Fantasy X*. Your major life goal sits at the center and everything branches outward: health splits into diet and fitness, craft splits into specific projects, and so on. Complete all children of a node and the parent lights up. Progress cascades back to the center.

| Node | What it is |
|---|---|
| **Goal** | The center of the tree: your final life goal. |
| **Skill** | A branch that groups the nodes beneath it. |
| **Task** | Do it once, done forever. |
| **Routine** | A recurring commitment. Builds a streak each reset you keep it. |
| **Habit** | Optional and repeatable. Doesn't count toward your score but improves your health. |

![Edit mode: drag nodes from the toolbar onto the canvas](docs/screenshots/edit-mode.png)

### Health

Completing tasks and habits raises your health. Missed routines and neglected tasks deal damage, and the damage compounds over time. Health is uncapped, so a great week builds a real buffer. Gold has one job: buying healing potions when life gets in the way.

### Death = data loss

When your health hits zero you don't lose a cosmetic item. You lose a node: a task, a habit or a routine you set up because it mattered to you. Pick the one to sacrifice, or let fate pick at random. The further below zero you go, the more nodes you lose. Over-scope your life with too many nodes and your daily damage climbs, so the system keeps itself to what you can actually handle.

### Planning tools

- **Random pick**: highlight the tasks you'd consider today and let Aries choose one.
- **Damage preview**: see how much damage you'll take today and the health you'll wake up with tomorrow.
- **Planner**: today, calendar, inbox and cleanup views for the tasks behind your nodes.
- **Daily notes** and an activity log with charts for gold, habits and your most productive hours.

### Agent access

Aries has an agent API: an MCP server and a zero-dependency CLI, so AI agents can read your tree, plan your day with you, file ideas into the inbox and build out branches. Each agent gets its own revocable token, changes show up live in the open app, and checking things off stays with you. See [docs/agents.md](docs/agents.md).

---

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript 7, Vite 8 |
| UI | Radix UI primitives, Tailwind CSS 4, lucide icons |
| Charts | Recharts 3 |
| Backend | Supabase: Postgres with row level security, magic-link auth, realtime, an edge function for the agent API |

Every table is owned by a Supabase Auth user and locked down with row level security, so the browser only ever holds a publishable key and can only reach the signed-in user's rows. The schema lives in [`supabase/migrations`](supabase/migrations).

---

## Run it yourself

You need Node 22+ and a free [Supabase](https://supabase.com) project.

```bash
git clone https://github.com/astuka/aries.git
cd aries
npm install

# Create the tables in your Supabase project
npx supabase link --project-ref <your-project-ref>
npx supabase db push --remote

# Point the app at your project (Project Settings -> API Keys)
cp .env.example .env.local   # then fill in the two values

npm run dev                  # http://localhost:5173

# Optional: the agent API (see docs/agents.md)
npx supabase functions deploy agent --no-verify-jwt --use-api
```

To host it, `npm run build` produces a static site in `dist/` for any static host. `scripts/deploy-vercel.sh` uploads it to Vercel without linking the project to your Git repo.

In the Supabase dashboard, under **Authentication -> URL Configuration**, set the site URL to where you run Aries (e.g. `http://localhost:5173`) so magic links come back to the app. Sign-in links only go to existing users: create yours under **Authentication -> Users**, and leave new sign-ups off if the instance is just for you.

---

## Backstory

Aries came out of frustration with every existing todo app: Todoist, ClickUp, Notion, Obsidian, Habitica. Each had pieces I loved, but none had everything. The core inspiration was Habitica, the gamified RPG productivity app I used in high school and early college, but with deeper systems, a visual node map instead of a flat list, and real stakes instead of cosmetic penalties.

It started as a Firebase web app, became a local-only Electron app ([aries-desktop](https://github.com/astuka/aries-desktop)), and is now back on the web with a Postgres backend.

- The "How I Built It" story on [Substack](https://astukari.substack.com/)
- The demo video on [YouTube](https://youtu.be/88iTptY1viE)

---

## License

[MIT](LICENSE). Free and open source.

*Want to see more work like this? Visit [jacob-robinson.com](https://jacob-robinson.com) or join the [Discord](https://discord.gg/xh6meZFhH7).*

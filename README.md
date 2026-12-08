# Aries

![](https://substackcdn.com/image/fetch/$s_!Lj69!,w_1456,c_limit,f_webp,q_auto:good,fl_progressive:steep/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2Fea6398c4-bee6-4ef1-bb8e-5175f0956634_1280x720.jpeg)

**A gamified productivity system with real stakes.**

Most todo apps let your tasks rot in peace. Aries doesn't. Every task has a health bar that decays over time — neglect it too long and it dies. Your habits build a skill tree. Your daily output earns gold. Death means losing data.

It's not a checklist. It's a game you play with your own life.

**Free and open source. No account. No cloud. No subscription. Just you versus your own ambition.**

---

## How It Works

### Node-Based Skill Tree

Your entire productivity system lives on a single canvas — inspired by the skill trees from *Path of Exile* and *Final Fantasy X*. Your major life goal sits at the center. Everything branches outward: health splits into diet and fitness, career splits into specific projects, creativity splits into habits and tasks. Complete all children of a node and the parent lights up. Progress cascades back to the center.

Four node types:

- **Task nodes** — do it once, done forever.
- **Daily nodes** — recurring commitments, every day.
- **Habit nodes** — optional, repeatable multiple times per day. Don't count toward your score but improve your health.
- **Center node** — your Ubermensch. The final life goal.

### Health System

Completing tasks and habits increases your health. Missing dailies and neglecting task nodes deals damage — and the damage compounds over time. Health is uncapped, so a great week builds a real buffer.

Gold serves one purpose: healing. If you've banked good days, you can cash them in to survive a stretch where life gets in the way.

### Death = Data Loss

When your health hits zero, you don't lose a cosmetic item. You lose a node — a task, a habit, a daily you set up because it mattered to you. And it stacks: the further below zero you go, the more nodes you lose.

This creates a self-managing system: over-scope your life with too many nodes, and your daily damage increases, making death more likely. The system naturally constrains itself to what you can actually handle.

Optional "Dante Must Die" mode randomizes which nodes get deleted on death.

### Random Task Selection

Highlight the tasks you want to focus on for the day, hit the random button, and Aries picks one for you. The gods have chosen.

### Damage Preview

The UI shows exactly how much damage you'll take today and how much health you'll have left tomorrow — so you can plan your day to survive.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Framework | Electron |
| Frontend | React 18 + TypeScript |
| UI Library | Radix UI + Tailwind CSS |
| Database | SQLite (better-sqlite3) |
| Charts | Recharts |
| Forms | React Hook Form + Zod validation |
| Build | Vite + electron-builder |
| Packaging | .exe, .dmg, .zip |

Originally built as a Firebase web app using Firebase Studio + Gemini, then refined with Cursor + Claude Sonnet 4.5. Later ported to a fully local Electron desktop architecture — Firestore replaced with SQLite, all cloud dependencies removed.

---

## Getting Started

```bash
# Clone
git clone https://github.com/astuka/aries-desktop.git
cd aries-desktop

# Install dependencies
npm install

# Run in development mode
npm run electron:dev

# Build for production
npm run electron:build
```

---

## Backstory

Aries was born out of frustration with every existing todo app — Todoist, ClickUp, Notion, Obsidian, Habitica. Each had pieces I loved, but none had everything. The core inspiration was Habitica, the gamified RPG productivity app I used in high school and early college — but with deeper systems, a visual node map instead of a flat list, and real stakes (data loss) instead of cosmetic penalties.

Read the full "How I Built It" story on [Substack](https://astukari.substack.com/).

Watch the demo video on [YouTube](https://youtu.be/88iTptY1viE).

---

## License

MIT — free and open source. Pay nothing, use forever.

---

*Want to see more work like this? Visit [jacob-robinson.com](https://jacob-robinson.com) or join the [Discord](https://discord.gg/xh6meZFhH7).*

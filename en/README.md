# Agent Core Rules

Baseline rules for an AI assistant, loaded in every conversation. The goal is to save tokens, save time, and avoid wasted work.

Three rules:
1. Sort small tasks from big ones: do small tasks immediately; for big tasks, ask the underlying need first, and start only after confirmation.
2. Ship a sample first: for a video, start with a 10-second sample; for a website, start with one page; for batch work, do the first 3 items.
3. Keep a table: record numbers and progress as you work; when asked, look at the table first instead of recounting from the chat log.

## How to install

Copy the "Standing instruction" block in `SKILL.md` into a place that loads on every conversation:

- ChatGPT: Custom instructions, or a Project's instructions
- Claude: Project instructions, or personal preferences
- Cursor: Always rules, or `AGENTS.md` / `CLAUDE.md` in the repo
- Assistants with long-term memory: save it as a standing rule
- A custom bot: put it in the system prompt

Keep `SKILL.md` itself in your skills or rules folder as the detailed guide.

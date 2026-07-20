# Contributing to LocalMind

Thanks for helping improve LocalMind.

## Setup

```bash
git clone https://github.com/ixxrllg/localmind.git
cd localmind
npm install
npm run build
npm test
```

Requirements: **Node.js ≥ 22.5**.

## Development

```bash
# run CLI against this repo without building
npm run dev -- init
npm run dev -- index
npm run dev -- ask "How does BM25 work?"

# typecheck / tests
npm run typecheck
npm test
npm run test:watch
```

## Project guidelines

- Prefer small, focused pull requests.
- Keep the **offline path working** without API keys (BM25 extractive mode).
- Do not commit `.localmind/`, `node_modules/`, `dist/`, or `.env`.
- Add or update tests when changing indexer, search, or CLI behavior.
- Match existing TypeScript style: strict types, ESM (`NodeNext`), no unused exports.

## Pull request checklist

- [ ] `npm run build` succeeds
- [ ] `npm test` passes
- [ ] README / CLI help updated if user-facing behavior changed
- [ ] No secrets or local index databases included

## Reporting bugs

Open an issue at https://github.com/ixxrllg/localmind/issues with:

1. LocalMind version / commit
2. Node.js version (`node -v`)
3. OS
4. Steps to reproduce
5. Expected vs actual behavior

## Feature ideas

Discussion issues are welcome for:

- watch mode / live re-index
- tree-sitter chunking
- additional MCP tools
- language-specific relation extractors

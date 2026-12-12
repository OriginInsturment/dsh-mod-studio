// One model-facing action contract. UI-only actions remain scoped in createHost.
export const READ_ACTIONS = Object.freeze([
  'git-status','commit-draft','ai-result','status','defaults','docs','parse',
  'import','preview','sync','drafts','knowledge','concept','concept-import',
])
export const WRITE_ACTIONS = Object.freeze([
  'ai-result','open','create','import','sync','localize','concept-import',
])

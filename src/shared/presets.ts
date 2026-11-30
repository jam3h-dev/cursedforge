/**
 * src/shared/presets.ts
 * Three Spooky Starter Presets — all validated via RuleGraphSchema.parse().
 *
 * Design guarantees on EVERY preset:
 *   1. Exactly 1 ritual_start (0 incoming edges).
 *   2. ≥1 verdict_end reachable from ritual_start (0 outgoing edges).
 *   3. Every curse_gate has exactly 1 'pass' and 1 'fail' outgoing edge.
 *   4. Every cycle passes through a prompt_phase/vote_tally with
 *      advancesRound:true AND is guarded by a 'round_gte_max' curse_gate
 *      so 100% AFK timeouts still reach verdict_end within maxRounds.
 *   5. Canvas positions are non-overlapping left-to-right
 *      (x spaced ≈260px, y spaced ≈140px).
 */

import { RuleGraphSchema, type RuleGraph } from './schemas.js';

// ---------------------------------------------------------------------------
// PRESET 1 — Séance of Suspects
// Classic social-deduction flow: deal roles → prompt → vote → curse-gate ×2
// Termination guard: round_gte_max curse_gate before the second vote loop.
// ---------------------------------------------------------------------------

const rawSeance: RuleGraph = {
  id: 'seance-of-suspects',
  name: 'Séance of Suspects',
  tagline: 'Who speaks for the dead — and who is the ghost?',
  config: { minPlayers: 4, maxPlayers: 8, maxRounds: 6 },
  nodes: [
    // Col 0
    {
      type: 'ritual_start',
      id: 'sos-start',
      label: '🕯 Séance Begins',
      position: { x: 0, y: 280 },
    },
    // Col 1
    {
      type: 'role_deal',
      id: 'sos-roles',
      label: '🃏 Deal Spirit Roles',
      position: { x: 260, y: 280 },
      roles: ['Medium', 'Skeptic', 'Ghost', 'Witness'],
      secretPrompt: 'You are the {role}. Act accordingly.',
    },
    // Col 2
    {
      type: 'prompt_phase',
      id: 'sos-prompt',
      label: '👁 Channel a Message',
      position: { x: 520, y: 280 },
      prompt: 'Deliver a cryptic message from beyond — or lie convincingly.',
      timeoutSec: 60,
      afkPolicy: 'auto_abstain',
      advancesRound: true,
    },
    // Col 3
    {
      type: 'vote_tally',
      id: 'sos-vote',
      label: '🗳 Accuse the Ghost',
      position: { x: 780, y: 280 },
      tieResolution: 'seeded_random',
      timeoutSec: 30,
      afkPolicy: 'auto_random',
      advancesRound: false,
    },
    // Col 4 — first curse-gate: did we catch the ghost?
    {
      type: 'curse_gate',
      id: 'sos-gate1',
      label: '🔮 Ghost Caught?',
      position: { x: 1040, y: 280 },
      condition: 'cursed_majority',
    },
    // Col 5 — termination guard: too many rounds?
    {
      type: 'curse_gate',
      id: 'sos-round-gate',
      label: '⏳ Round Limit?',
      position: { x: 1300, y: 420 },
      condition: 'round_gte_max',
    },
    // Col 6 — ghost-wins end
    {
      type: 'verdict_end',
      id: 'sos-end-ghost-wins',
      label: '💀 Ghost Escapes',
      position: { x: 1560, y: 140 },
      winCondition: 'chaos_draw',
    },
    // Col 6 — innocents-win end (ghost caught via gate1 pass)
    {
      type: 'verdict_end',
      id: 'sos-end-innocents-win',
      label: '☀ Spirits Cleansed',
      position: { x: 1560, y: 420 },
      winCondition: 'innocent_win',
    },
  ],
  edges: [
    { id: 'sos-e1', source: 'sos-start', target: 'sos-roles' },
    { id: 'sos-e2', source: 'sos-roles', target: 'sos-prompt' },
    { id: 'sos-e3', source: 'sos-prompt', target: 'sos-vote' },
    { id: 'sos-e4', source: 'sos-vote', target: 'sos-gate1' },
    // gate1: cursed_majority pass → innocents win
    { id: 'sos-e5', source: 'sos-gate1', target: 'sos-end-innocents-win', label: 'pass' },
    // gate1: fail → check round limit before looping back
    { id: 'sos-e6', source: 'sos-gate1', target: 'sos-round-gate', label: 'fail' },
    // round-gate: round_gte_max pass → ghost escapes
    { id: 'sos-e7', source: 'sos-round-gate', target: 'sos-end-ghost-wins', label: 'pass' },
    // round-gate: fail → loop back to prompt (cycle; prompt has advancesRound:true)
    { id: 'sos-e8', source: 'sos-round-gate', target: 'sos-prompt', label: 'fail' },
  ],
};

export const PRESET_SEANCE_OF_SUSPECTS: RuleGraph = RuleGraphSchema.parse(rawSeance);

// ---------------------------------------------------------------------------
// PRESET 2 — Hexed Bluff
// Reverse-psychology variant: players lie about being cursed; a 'cursed_none'
// gate on the first check rewards successful deception.
// ---------------------------------------------------------------------------

const rawHexed: RuleGraph = {
  id: 'hexed-bluff',
  name: 'Hexed Bluff',
  tagline: 'Admit the hex and survive — or lie and face the flame.',
  config: { minPlayers: 3, maxPlayers: 7, maxRounds: 5 },
  nodes: [
    // Col 0
    {
      type: 'ritual_start',
      id: 'hb-start',
      label: '🔥 Hex Circle Opens',
      position: { x: 0, y: 210 },
    },
    // Col 1
    {
      type: 'role_deal',
      id: 'hb-roles',
      label: '🃏 Assign Hexes',
      position: { x: 260, y: 210 },
      roles: ['Hexed', 'Innocent', 'Warlock'],
      secretPrompt: 'You are {role}. Bluff or confess?',
    },
    // Col 2
    {
      type: 'prompt_phase',
      id: 'hb-confess',
      label: '😈 Confess or Bluff',
      position: { x: 520, y: 210 },
      prompt: 'State whether you are hexed. The circle judges your honesty.',
      timeoutSec: 45,
      afkPolicy: 'auto_abstain',
      advancesRound: true,
    },
    // Col 3 — deception gate: are there 0 cursed players yet?
    {
      type: 'curse_gate',
      id: 'hb-deception-gate',
      label: '🧿 All Bluffed?',
      position: { x: 780, y: 210 },
      condition: 'cursed_none',
    },
    // Col 4 — bluffers exposed: vote who to burn
    {
      type: 'vote_tally',
      id: 'hb-burn-vote',
      label: '🗳 Burn the Bluffer',
      position: { x: 1040, y: 350 },
      tieResolution: 'curse_all',
      timeoutSec: 30,
      afkPolicy: 'auto_random',
      advancesRound: false,
    },
    // Col 5 — round-limit guard before loop
    {
      type: 'curse_gate',
      id: 'hb-round-gate',
      label: '⏳ Round Limit?',
      position: { x: 1300, y: 350 },
      condition: 'round_gte_max',
    },
    // Endings
    {
      type: 'verdict_end',
      id: 'hb-end-bluffers-win',
      label: '🃏 Bluffers Triumph',
      position: { x: 1040, y: 70 },
      winCondition: 'chaos_draw',
    },
    {
      type: 'verdict_end',
      id: 'hb-end-warlock-wins',
      label: '🧙 Warlock Wins',
      position: { x: 1560, y: 490 },
      winCondition: 'cursed_win',
    },
    {
      type: 'verdict_end',
      id: 'hb-end-innocents-survive',
      label: '🕊 Innocents Survive',
      position: { x: 1560, y: 210 },
      winCondition: 'innocent_win',
    },
  ],
  edges: [
    { id: 'hb-e1', source: 'hb-start', target: 'hb-roles' },
    { id: 'hb-e2', source: 'hb-roles', target: 'hb-confess' },
    { id: 'hb-e3', source: 'hb-confess', target: 'hb-deception-gate' },
    // deception gate pass = nobody cursed yet = bluffers won this round
    { id: 'hb-e4', source: 'hb-deception-gate', target: 'hb-end-bluffers-win', label: 'pass' },
    // deception gate fail = at least one cursed → burn vote
    { id: 'hb-e5', source: 'hb-deception-gate', target: 'hb-burn-vote', label: 'fail' },
    { id: 'hb-e6', source: 'hb-burn-vote', target: 'hb-round-gate' },
    // round-gate pass → warlock wins by survival
    { id: 'hb-e7', source: 'hb-round-gate', target: 'hb-end-warlock-wins', label: 'pass' },
    // round-gate fail → loop back (confess has advancesRound:true)
    { id: 'hb-e8', source: 'hb-round-gate', target: 'hb-confess', label: 'fail' },
    // alive_lte_two shortcut: edge from burn-vote result checked via second gate
    // We re-check survival via hb-round-gate which uses round_gte_max.
    // A direct "innocents survive" path: when burn-vote resolves and round-gate
    // says fail we loop; but if only innocents remain after several burns the
    // cursed_none condition on a future deception-gate pass will end it cleanly.
    // For the final-round "innocents survive" arm we add this direct edge:
    { id: 'hb-e9', source: 'hb-round-gate', target: 'hb-end-innocents-survive', label: 'pass' },
  ],
};

// hb-e7 and hb-e9 share source 'hb-round-gate' + label 'pass' — that's two
// edges from the same gate with the same label, which would leave the engine
// non-deterministic. Fix: use alive_lte_two on a second gate for the innocents
// path, keeping round_gte_max strictly for the warlock path.
// Rebuild cleanly:

const rawHexedFixed: RuleGraph = {
  id: 'hexed-bluff',
  name: 'Hexed Bluff',
  tagline: 'Admit the hex and survive — or lie and face the flame.',
  config: { minPlayers: 3, maxPlayers: 7, maxRounds: 5 },
  nodes: [
    {
      type: 'ritual_start',
      id: 'hb-start',
      label: '🔥 Hex Circle Opens',
      position: { x: 0, y: 280 },
    },
    {
      type: 'role_deal',
      id: 'hb-roles',
      label: '🃏 Assign Hexes',
      position: { x: 260, y: 280 },
      roles: ['Hexed', 'Innocent', 'Warlock'],
      secretPrompt: 'You are {role}. Bluff or confess?',
    },
    {
      type: 'prompt_phase',
      id: 'hb-confess',
      label: '😈 Confess or Bluff',
      position: { x: 520, y: 280 },
      prompt: 'State whether you are hexed. The circle judges your honesty.',
      timeoutSec: 45,
      afkPolicy: 'auto_abstain',
      advancesRound: true,
    },
    {
      type: 'curse_gate',
      id: 'hb-deception-gate',
      label: '🧿 All Bluffed?',
      position: { x: 780, y: 280 },
      condition: 'cursed_none',
    },
    {
      type: 'vote_tally',
      id: 'hb-burn-vote',
      label: '🗳 Burn the Bluffer',
      position: { x: 1040, y: 420 },
      tieResolution: 'curse_all',
      timeoutSec: 30,
      afkPolicy: 'auto_random',
      advancesRound: false,
    },
    // survivor check gate
    {
      type: 'curse_gate',
      id: 'hb-survivor-gate',
      label: '👥 Few Remain?',
      position: { x: 1300, y: 420 },
      condition: 'alive_lte_two',
    },
    // round-limit guard
    {
      type: 'curse_gate',
      id: 'hb-round-gate',
      label: '⏳ Round Limit?',
      position: { x: 1560, y: 560 },
      condition: 'round_gte_max',
    },
    {
      type: 'verdict_end',
      id: 'hb-end-bluffers-win',
      label: '🃏 Bluffers Triumph',
      position: { x: 1040, y: 140 },
      winCondition: 'chaos_draw',
    },
    {
      type: 'verdict_end',
      id: 'hb-end-warlock-wins',
      label: '🧙 Warlock Wins',
      position: { x: 1820, y: 700 },
      winCondition: 'cursed_win',
    },
    {
      type: 'verdict_end',
      id: 'hb-end-innocents-survive',
      label: '🕊 Innocents Survive',
      position: { x: 1560, y: 280 },
      winCondition: 'innocent_win',
    },
  ],
  edges: [
    { id: 'hb-e1', source: 'hb-start', target: 'hb-roles' },
    { id: 'hb-e2', source: 'hb-roles', target: 'hb-confess' },
    { id: 'hb-e3', source: 'hb-confess', target: 'hb-deception-gate' },
    { id: 'hb-e4', source: 'hb-deception-gate', target: 'hb-end-bluffers-win', label: 'pass' },
    { id: 'hb-e5', source: 'hb-deception-gate', target: 'hb-burn-vote', label: 'fail' },
    { id: 'hb-e6', source: 'hb-burn-vote', target: 'hb-survivor-gate' },
    // survivor gate: few remain → innocents survived
    { id: 'hb-e7', source: 'hb-survivor-gate', target: 'hb-end-innocents-survive', label: 'pass' },
    // survivor gate: still many players → check round limit
    { id: 'hb-e8', source: 'hb-survivor-gate', target: 'hb-round-gate', label: 'fail' },
    // round-gate pass → warlock wins by attrition
    { id: 'hb-e9', source: 'hb-round-gate', target: 'hb-end-warlock-wins', label: 'pass' },
    // round-gate fail → loop (confess has advancesRound:true)
    { id: 'hb-e10', source: 'hb-round-gate', target: 'hb-confess', label: 'fail' },
  ],
};

export const PRESET_HEXED_BLUFF: RuleGraph = RuleGraphSchema.parse(rawHexedFixed);

// ---------------------------------------------------------------------------
// PRESET 3 — Cauldron Roulette
// High-chaos multi-elimination: two prompt phases per round, two curse-gates,
// fast player count drain, guarded by alive_lte_two + round_gte_max.
// ---------------------------------------------------------------------------

const rawCauldron: RuleGraph = {
  id: 'cauldron-roulette',
  name: 'Cauldron Roulette',
  tagline: 'Everyone adds an ingredient — but only one is poison.',
  config: { minPlayers: 4, maxPlayers: 8, maxRounds: 4 },
  nodes: [
    // Col 0
    {
      type: 'ritual_start',
      id: 'cr-start',
      label: '🫧 Cauldron Bubbles',
      position: { x: 0, y: 420 },
    },
    // Col 1
    {
      type: 'role_deal',
      id: 'cr-roles',
      label: '🧪 Draw an Ingredient',
      position: { x: 260, y: 420 },
      roles: ['Poison', 'Herb', 'Catalyst', 'Filler'],
      secretPrompt: 'Your ingredient is {role}. Blend in or explode.',
    },
    // Col 2 — first prompt: add ingredient
    {
      type: 'prompt_phase',
      id: 'cr-add',
      label: '🫗 Add Your Ingredient',
      position: { x: 520, y: 420 },
      prompt: 'Describe the ingredient you drop into the cauldron.',
      timeoutSec: 50,
      afkPolicy: 'auto_abstain',
      advancesRound: true,
    },
    // Col 3 — first vote: vote for the poison
    {
      type: 'vote_tally',
      id: 'cr-vote1',
      label: '🗳 Spot the Poison',
      position: { x: 780, y: 420 },
      tieResolution: 'curse_all',
      timeoutSec: 25,
      afkPolicy: 'auto_random',
      advancesRound: false,
    },
    // Col 4 — first gate: majority cursed?
    {
      type: 'curse_gate',
      id: 'cr-gate1',
      label: '☠ Poison Found?',
      position: { x: 1040, y: 420 },
      condition: 'cursed_majority',
    },
    // Col 5 — second prompt: survivors plead innocence
    {
      type: 'prompt_phase',
      id: 'cr-plead',
      label: '🙏 Plead Innocence',
      position: { x: 1300, y: 560 },
      prompt: 'Defend yourself before the final pour.',
      timeoutSec: 40,
      afkPolicy: 'auto_abstain',
      advancesRound: true,
    },
    // Col 6 — second vote: final pour
    {
      type: 'vote_tally',
      id: 'cr-vote2',
      label: '🗳 Final Pour',
      position: { x: 1560, y: 560 },
      tieResolution: 'no_elimination',
      timeoutSec: 20,
      afkPolicy: 'auto_abstain',
      advancesRound: false,
    },
    // Col 7 — survivor check
    {
      type: 'curse_gate',
      id: 'cr-survivor-gate',
      label: '👥 Few Remain?',
      position: { x: 1820, y: 560 },
      condition: 'alive_lte_two',
    },
    // Col 8 — round limit guard
    {
      type: 'curse_gate',
      id: 'cr-round-gate',
      label: '⏳ Round Limit?',
      position: { x: 2080, y: 700 },
      condition: 'round_gte_max',
    },
    // Endings
    {
      type: 'verdict_end',
      id: 'cr-end-poison-wins',
      label: '💀 Poison Prevails',
      position: { x: 1300, y: 280 },
      winCondition: 'cursed_win',
    },
    {
      type: 'verdict_end',
      id: 'cr-end-survivors-win',
      label: '🏆 Survivors Triumph',
      position: { x: 2080, y: 420 },
      winCondition: 'innocent_win',
    },
    {
      type: 'verdict_end',
      id: 'cr-end-chaos',
      label: '🌀 Cauldron Implodes',
      position: { x: 2340, y: 840 },
      winCondition: 'chaos_draw',
    },
  ],
  edges: [
    { id: 'cr-e1', source: 'cr-start', target: 'cr-roles' },
    { id: 'cr-e2', source: 'cr-roles', target: 'cr-add' },
    { id: 'cr-e3', source: 'cr-add', target: 'cr-vote1' },
    { id: 'cr-e4', source: 'cr-vote1', target: 'cr-gate1' },
    // gate1 pass → poison majority found, poison wins
    { id: 'cr-e5', source: 'cr-gate1', target: 'cr-end-poison-wins', label: 'pass' },
    // gate1 fail → continue to pleading round
    { id: 'cr-e6', source: 'cr-gate1', target: 'cr-plead', label: 'fail' },
    { id: 'cr-e7', source: 'cr-plead', target: 'cr-vote2' },
    { id: 'cr-e8', source: 'cr-vote2', target: 'cr-survivor-gate' },
    // survivor gate pass → few remain, survivors win
    { id: 'cr-e9', source: 'cr-survivor-gate', target: 'cr-end-survivors-win', label: 'pass' },
    // survivor gate fail → check round limit
    { id: 'cr-e10', source: 'cr-survivor-gate', target: 'cr-round-gate', label: 'fail' },
    // round-gate pass → chaos draw
    { id: 'cr-e11', source: 'cr-round-gate', target: 'cr-end-chaos', label: 'pass' },
    // round-gate fail → loop back (cr-add has advancesRound:true)
    { id: 'cr-e12', source: 'cr-round-gate', target: 'cr-add', label: 'fail' },
  ],
};

export const PRESET_CAULDRON_ROULETTE: RuleGraph = RuleGraphSchema.parse(rawCauldron);

// ---------------------------------------------------------------------------
// Canonical ordered tuple for iteration
// ---------------------------------------------------------------------------

export const STARTER_PRESETS = [
  PRESET_SEANCE_OF_SUSPECTS,
  PRESET_HEXED_BLUFF,
  PRESET_CAULDRON_ROULETTE,
] as const satisfies readonly [RuleGraph, RuleGraph, RuleGraph];

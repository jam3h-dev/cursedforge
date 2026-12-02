/**
 * src/client/utils/ritualUI.tsx
 * Client-only presentation helpers for the Victorian Alchemical Blueprint &
 * Brass Séance Ledger remodel:
 *  - Shared per-tab handle persistence (sessionStorage 'cf_player_name')
 *  - Render-time Unicode emoji stripping for preset node labels
 *  - Deterministic lucide-react crests for players, bot personas, secret roles,
 *    and canonical RuleNode types (zero raw Unicode emojis).
 */

import type { LucideIcon } from 'lucide-react';
import {
  Flame,
  Sparkles,
  ScrollText,
  Scale,
  ShieldAlert,
  Crown,
  Ghost,
  Skull,
  Eye,
  Moon,
  FlaskConical,
  Compass,
} from 'lucide-react';
import type { BotPersona } from '../../shared/index.js';

export const PLAYER_NAME_STORAGE_KEY = 'cf_player_name';

/**
 * Retrieve or generate & persist a unique per-tab handle in sessionStorage.
 * Guarantees each fresh browser tab starts as Mortal-100..Mortal-999.
 */
export function getStoredPlayerName(): string {
  try {
    const existing = sessionStorage.getItem(PLAYER_NAME_STORAGE_KEY);
    if (existing && existing.trim().length > 0) return existing.trim().slice(0, 32);
    const generated = `Mortal-${Math.floor(100 + Math.random() * 900)}`;
    sessionStorage.setItem(PLAYER_NAME_STORAGE_KEY, generated);
    return generated;
  } catch {
    return `Mortal-${Math.floor(100 + Math.random() * 900)}`;
  }
}

export function setStoredPlayerName(name: string): string {
  const cleaned = name.trim().slice(0, 32);
  if (!cleaned) return getStoredPlayerName();
  try {
    sessionStorage.setItem(PLAYER_NAME_STORAGE_KEY, cleaned);
  } catch {
    // Ignore storage quota errors in private contexts
  }
  return cleaned;
}

/**
 * Strip leading Unicode pictographs/emojis from immutable preset labels at
 * render time ONLY so underlying RuleGraph data remains 100% untouched.
 */
export function cleanRitualLabel(raw: string | null | undefined): string {
  if (!raw) return '';
  const stripped = raw
    .replace(/^[\p{Extended_Pictographic}\p{Emoji_Presentation}\u2600-\u27BF\uFE0F\u200D\s]+/gu, '')
    .trim();
  return stripped.length > 0 ? stripped : raw.trim();
}

export interface NodeVisualMeta {
  accent: string;
  badgeLabel: string;
  Icon: LucideIcon;
}

export const NODE_VISUAL_META: Record<string, NodeVisualMeta> = {
  ritual_start: {
    accent: '#34d399',
    badgeLabel: 'ritual_start',
    Icon: Flame,
  },
  role_deal: {
    accent: '#c8a253',
    badgeLabel: 'role_deal',
    Icon: Sparkles,
  },
  prompt_phase: {
    accent: '#dfc079',
    badgeLabel: 'prompt_phase',
    Icon: ScrollText,
  },
  vote_tally: {
    accent: '#7aa2c4',
    badgeLabel: 'vote_tally',
    Icon: Scale,
  },
  curse_gate: {
    accent: '#e11d48',
    badgeLabel: 'curse_gate',
    Icon: ShieldAlert,
  },
  verdict_end: {
    accent: '#e09f3e',
    badgeLabel: 'verdict_end',
    Icon: Crown,
  },
};

export function getNodeVisualMeta(nodeType: string): NodeVisualMeta {
  return (
    NODE_VISUAL_META[nodeType] ?? {
      accent: '#c8a253',
      badgeLabel: nodeType,
      Icon: Compass,
    }
  );
}

const MORTAL_CRESTS: readonly LucideIcon[] = [Flame, Moon, Crown, Eye, Compass, FlaskConical];

export const BOT_PERSONA_META: Record<
  BotPersona,
  { Icon: LucideIcon; accentClass: string; label: string }
> = {
  wraith: { Icon: Ghost, accentClass: 'text-[#e11d48]', label: 'Wraith Automaton' },
  ghoul: { Icon: Skull, accentClass: 'text-[#34d399]', label: 'Ghoul Automaton' },
  specter: { Icon: Eye, accentClass: 'text-[#c8a253]', label: 'Specter Automaton' },
  phantom: { Icon: Moon, accentClass: 'text-[#dfc079]', label: 'Phantom Automaton' },
};

/**
 * Deterministic lucide-react crest for any séance participant (zero emojis).
 */
export function getPlayerCrestIcon(
  playerId: string,
  isBot: boolean,
  botPersona?: BotPersona | null,
): LucideIcon {
  if (isBot && botPersona && botPersona in BOT_PERSONA_META) {
    return BOT_PERSONA_META[botPersona].Icon;
  }
  if (isBot) return Ghost;
  let hash = 0;
  for (let i = 0; i < playerId.length; i++) {
    hash = (hash * 31 + playerId.charCodeAt(i)) >>> 0;
  }
  return MORTAL_CRESTS[hash % MORTAL_CRESTS.length] ?? Flame;
}

/**
 * Map a secret role title to an atmospheric lucide-react crest + 1-line objective
 * for the Revealed Role Front of the CSS 3D Tarot Card.
 */
export function getSecretRoleArcana(role: string | null | undefined): {
  Icon: LucideIcon;
  objective: string;
  alignmentTone: 'crimson' | 'emerald' | 'brass';
} {
  if (!role) {
    return {
      Icon: Compass,
      objective: 'Await the opening deal of the séance circle.',
      alignmentTone: 'brass',
    };
  }
  const key = role.trim().toLowerCase();
  if (key.includes('ghost')) {
    return {
      Icon: Ghost,
      objective: 'Sow doubt among the mortals and survive every accusation.',
      alignmentTone: 'crimson',
    };
  }
  if (key.includes('medium')) {
    return {
      Icon: Eye,
      objective: 'Read the circle’s testimonies and expose the hidden spirit.',
      alignmentTone: 'emerald',
    };
  }
  if (key.includes('skeptic')) {
    return {
      Icon: Scale,
      objective: 'Test every claim for contradictions before casting judgment.',
      alignmentTone: 'brass',
    };
  }
  if (key.includes('witness')) {
    return {
      Icon: Flame,
      objective: 'Guard the innocent and rally the circle toward truth.',
      alignmentTone: 'emerald',
    };
  }
  if (key.includes('warlock') || key.includes('hexed') || key.includes('poison')) {
    return {
      Icon: Skull,
      objective: 'Conceal your hex behind plausible testimony until the end.',
      alignmentTone: 'crimson',
    };
  }
  if (key.includes('herb') || key.includes('innocent')) {
    return {
      Icon: Sparkles,
      objective: 'Speak plainly, unmask the poisoner, and endure the ritual.',
      alignmentTone: 'emerald',
    };
  }
  if (key.includes('catalyst')) {
    return {
      Icon: FlaskConical,
      objective: 'Stir the cauldron’s debate to force liars into the open.',
      alignmentTone: 'brass',
    };
  }
  return {
    Icon: Moon,
    objective: 'Play your dealt arcana wisely before the final toll.',
    alignmentTone: 'brass',
  };
}

export function formatVerdictHeadline(winnerGroup: string | null | undefined): {
  title: string;
  subtitle: string;
  tone: 'emerald' | 'crimson' | 'brass';
} {
  switch (winnerGroup) {
    case 'innocent_win':
      return {
        title: 'The Circle Is Cleansed',
        subtitle: 'Innocents Triumph · The deceptive spirit has been bound.',
        tone: 'emerald',
      };
    case 'cursed_win':
      return {
        title: 'The Hex Consumes the Ledger',
        subtitle: 'The Cursed Prevail · Deception outlasted the séance.',
        tone: 'crimson',
      };
    case 'highest_score':
      return {
        title: 'Ascendant Arcana Prevails',
        subtitle: 'Highest Standing · Mastery of the ritual decided the toll.',
        tone: 'brass',
      };
    case 'chaos_draw':
    default:
      return {
        title: 'The Veil Fractures in Stalemate',
        subtitle: 'Chaos Draw · Neither mortal truth nor curse claimed dominion.',
        tone: 'brass',
      };
  }
}

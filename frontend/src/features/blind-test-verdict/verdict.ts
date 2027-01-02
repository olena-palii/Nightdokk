import { chanceOfLuck, confidenceOf, type Confidence } from '@/domain/blindConfidence';
import { effortLabel } from '@/domain/effort';
import { modelName, type RunModelId } from '@/domain/types';
import type { BlindOptionKey, BlindOptionResult, BlindTest, BlindVariantConfig } from '@/features/blind-test-data/blindTestTypes';
import { workSettings } from '@/features/orchestrator-profiles/profiles';

export interface RoundMark {
  roundNumber: number;
  optionKey: BlindOptionKey;
  won: boolean;
}

export interface Standing {
  variant: BlindVariantConfig;
  name: string;
  wins: number;
  marks: RoundMark[];
  avgTokens: number;
  avgSec: number;
}

export type Verdict =
  { kind: 'winner'; winner: Standing; runnerUp: Standing; luck: number; confidence: Confidence } | { kind: 'tie'; leaders: Standing[] };

type Versions = BlindOptionResult['modelVersions'];

function ranName(model: RunModelId, ran: readonly Versions[]): string {
  const names = [...new Set(ran.map((versions) => modelName(model, versions[model])))].sort();
  return names.length > 0 ? names.join(' and ') : modelName(model, null);
}

function baseName(variant: BlindVariantConfig, ran: readonly Versions[]): string {
  if (variant.kind === 'orchestrator') return variant.profile.name;
  return `${ranName(variant.model, ran)} · ${effortLabel(variant.effort)} effort`;
}

function detail(variant: BlindVariantConfig, ran: readonly Versions[]): string {
  if (variant.kind !== 'orchestrator') return variant.agent;
  const { model } = workSettings(variant.profile);
  return model === 'default' ? 'Default' : ranName(model, ran);
}

export function versionNames(variants: readonly BlindVariantConfig[], options: readonly BlindOptionResult[] = []): Map<string, string> {
  const unique = (names: readonly string[], index: number) => names.filter((name) => name === names[index]).length === 1;
  const ran = variants.map((variant) => options.filter((option) => option.variantId === variant.id).map((option) => option.modelVersions));
  const base = variants.map((variant, index) => baseName(variant, ran[index] ?? []));
  const detailed = variants.map((variant, index) => `${base[index] ?? ''} · ${detail(variant, ran[index] ?? [])}`);
  return new Map(
    variants.map((variant, index) => {
      if (unique(base, index)) return [variant.id, base[index] ?? ''];
      return [variant.id, unique(detailed, index) ? (detailed[index] ?? '') : `${base[index] ?? ''} · ${variant.label}`];
    }),
  );
}

export function standings(test: BlindTest): Standing[] {
  const names = versionNames(
    test.variants,
    test.rounds.flatMap((round) => round.options),
  );
  const rows = test.variants.map((variant): Standing => {
    const results = test.rounds.flatMap((round) =>
      round.options.filter((option) => option.variantId === variant.id).map((option) => ({ round, option })),
    );
    const marks = results.map(({ round, option }) => ({
      roundNumber: round.roundNumber,
      optionKey: option.optionKey,
      won: round.pickedOption === option.optionKey,
    }));
    const count = Math.max(1, results.length);
    return {
      variant,
      name: names.get(variant.id) ?? variant.label,
      wins: marks.filter((mark) => mark.won).length,
      marks,
      avgTokens: results.reduce((sum, { option }) => sum + option.tokens, 0) / count,
      avgSec: results.reduce((sum, { option }) => sum + option.elapsedSec, 0) / count,
    };
  });
  return rows.sort((a, b) => b.wins - a.wins);
}

export function verdictOf(rows: readonly Standing[], rounds: number): Verdict {
  const [first, second] = rows;
  if (!first || !second) throw new Error('A blind test compares at least two versions');
  if (first.wins === second.wins) return { kind: 'tie', leaders: rows.filter((row) => row.wins === first.wins) };
  const luck = chanceOfLuck(first.wins, rounds, rows.length);
  return { kind: 'winner', winner: first, runnerUp: second, luck, confidence: confidenceOf(luck) };
}

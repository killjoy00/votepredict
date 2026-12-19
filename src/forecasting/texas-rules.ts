import { requiredYesForRule, type PassageRule } from './chamber';
import { TEXAS_CHAMBER_SEATS } from './texas-rules-constants';

export type TexasChamberSlug = 'house' | 'senate';
export type TexasMeasureKind = 'HB' | 'SB' | 'HJR' | 'SJR' | 'HCR' | 'SCR' | 'HR' | 'SR';

export interface TexasPassageRuleInput {
  chamber: TexasChamberSlug;
  measureKind?: TexasMeasureKind | null;
  /** True when the question requires 2/3 of elected membership for immediate effect (Tex. Const. Art. III, Sec. 39). */
  immediateEffect?: boolean;
  /** True for Texas Senate suspension of the regular order of business / blocker bill (5/9 of members present, Senate Rule 5.13). */
  senateBlockerSuspension?: boolean;
  /** Optional known count of members present and voting (must meet 2/3 quorum for ordinary passage). */
  votesCast?: number;
}

export interface TexasRuleSpecification {
  chamber: TexasChamberSlug;
  authorizedSeats: number;
  quorumRequired: number;
  rule: PassageRule;
  requiredYesBaseline: number;
  basis: string;
}

/**
 * Texas Const. Art. III, Sec. 10: two-thirds of each House constitutes a quorum
 * to do business (100 in House, 21 in Senate).
 */
export function texasQuorumRequirement(chamber: TexasChamberSlug): number {
  const seats = TEXAS_CHAMBER_SEATS[chamber];
  return Math.ceil((seats * 2) / 3);
}

/**
 * Resolves the governing Texas floor-passage rule for a chamber and measure type.
 * - Constitutional amendments (HJR / SJR): 2/3 of elected membership (100 House / 21 Senate), Tex. Const. Art. XVII, Sec. 1.
 * - Immediate effect: 2/3 of elected membership (100 House / 21 Senate), Tex. Const. Art. III, Sec. 39.
 * - Senate regular-order suspension (blocker bill): 5/9 of members present (18 of 31 full Senate), Senate Rule 5.13.
 * - Ordinary bills (HB / SB): majority of members present & voting (quorum >= 2/3); full-chamber baseline is absolute majority (76 House / 16 Senate).
 */
export function texasPassageRule(input: TexasPassageRuleInput): TexasRuleSpecification {
  const seats = TEXAS_CHAMBER_SEATS[input.chamber];
  const quorumRequired = texasQuorumRequirement(input.chamber);
  const isConstitutional = input.measureKind === 'HJR' || input.measureKind === 'SJR';

  if (isConstitutional) {
    const rule: PassageRule = { kind: 'fraction-of-seats', seats, numerator: 2, denominator: 3 };
    return {
      chamber: input.chamber,
      authorizedSeats: seats,
      quorumRequired,
      rule,
      requiredYesBaseline: requiredYesForRule(rule),
      basis: 'Tex. Const. Art. XVII, Sec. 1 (2/3 of elected membership for constitutional amendments)',
    };
  }

  if (input.immediateEffect) {
    const rule: PassageRule = { kind: 'fraction-of-seats', seats, numerator: 2, denominator: 3 };
    return {
      chamber: input.chamber,
      authorizedSeats: seats,
      quorumRequired,
      rule,
      requiredYesBaseline: requiredYesForRule(rule),
      basis: 'Tex. Const. Art. III, Sec. 39 (2/3 of elected membership for immediate effect)',
    };
  }

  if (input.senateBlockerSuspension) {
    if (input.chamber !== 'senate') {
      throw new Error('Texas blocker-bill 5/9 suspension rule applies only to the Texas Senate');
    }
    const denominatorSeats = input.votesCast !== undefined && input.votesCast >= quorumRequired ? input.votesCast : seats;
    const rule: PassageRule = { kind: 'fraction-of-seats', seats: denominatorSeats, numerator: 5, denominator: 9 };
    return {
      chamber: 'senate',
      authorizedSeats: seats,
      quorumRequired,
      rule,
      requiredYesBaseline: requiredYesForRule(rule),
      basis: 'Texas Senate Rule 5.13 (5/9 of members present to suspend regular order of business)',
    };
  }

  if (input.votesCast !== undefined) {
    if (input.votesCast < quorumRequired) {
      throw new Error(`Texas ${input.chamber} votesCast (${input.votesCast}) is below constitutional 2/3 quorum (${quorumRequired})`);
    }
    const rule: PassageRule = { kind: 'majority-of-cast' };
    return {
      chamber: input.chamber,
      authorizedSeats: seats,
      quorumRequired,
      rule,
      requiredYesBaseline: requiredYesForRule(rule, input.votesCast),
      basis: 'Ordinary bill passage (majority of members present and voting with 2/3 quorum)',
    };
  }

  const rule: PassageRule = { kind: 'absolute-majority', seats };
  return {
    chamber: input.chamber,
    authorizedSeats: seats,
    quorumRequired,
    rule,
    requiredYesBaseline: requiredYesForRule(rule),
    basis: 'Ordinary bill full-chamber baseline (majority of authorized seats with quorum)',
  };
}

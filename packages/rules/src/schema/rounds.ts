// `periods/{p}/rounds/{stageId}`: the state of a turns stage. Every active member reads it (the
// order is public), so it holds where the turn is and nothing about why a member was passed over.
import { z } from 'zod';
import { isSeed } from '../rounds/draw.ts';
import { id, instant, V } from './common.ts';

const MAX_MEMBERS = 1000;
const MAX_ROUNDS = 20;
const MAX_PICKS = 50 * MAX_ROUNDS;

const roundState = z.object({
  v: V,
  orgId: id,
  stageId: id,
  /** 32 hex digits, made on the server from 16 random bytes; with the input it reproduces the order. */
  seed: z.string().refine(isSeed),
  /** The active members at the draw, sorted (the shuffle's input). */
  inputMemberIds: z.array(id).max(MAX_MEMBERS),
  /** The first round's order; later rounds follow `orderBetweenRounds`. */
  order: z.array(id).max(MAX_MEMBERS),
  /** From 1; past the stage's `rounds` once every round has ended (the rest of the stage is `open`). */
  round: z
    .number()
    .int()
    .min(1)
    .max(MAX_ROUNDS + 1),
  /** The place in this round's order whose turn it is. */
  index: z.number().int().min(0),
  turnStartedAt: instant.nullable(),
  /** With the quiet hours already added; at or before now = the turn is over, whoever moves it on. */
  turnEndsAt: instant.nullable(),
  picksThisTurn: z.number().int().min(0).max(MAX_PICKS),
  /** Fixed when the turn starts: the round's cap less what the member already holds from the stage. */
  turnAllowance: z.number().int().min(0).max(MAX_PICKS),
});
export type RoundState = z.infer<typeof roundState>;
export const parseRoundState = (data: unknown): RoundState => roundState.parse(data);

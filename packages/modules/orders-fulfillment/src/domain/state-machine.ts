import { CommonErrors, err, ok, type DomainError, type Result } from '@pravah/kernel';

/** A transition table: for each state, which actions are allowed and where they lead. */
export type TransitionTable<S extends string, A extends string> = Readonly<
  Record<S, Readonly<Partial<Record<A, S>>>>
>;

export interface StateMachine<S extends string, A extends string> {
  readonly states: readonly S[];
  readonly table: TransitionTable<S, A>;
  canTransition(from: S, action: A): boolean;
  /** Returns the next state or `CommonErrors.InvalidStateTransition` with `{ from, action }`. */
  transition(from: S, action: A): Result<S, DomainError>;
  /** True when some action leads from `from` to `to` (the shape the SQL mirror checks). */
  canMove(from: S, to: S): boolean;
  isTerminal(state: S): boolean;
}

/**
 * Explicit, data-driven state machines (the organizations pattern): the aggregate methods, the
 * tests and the SQL mirror all read one table.
 */
export function defineStateMachine<S extends string, A extends string>(
  table: TransitionTable<S, A>,
): StateMachine<S, A> {
  const states = Object.keys(table) as S[];
  const targets = (from: S): S[] => Object.values<S | undefined>(table[from]).filter(isDefined);
  return {
    states,
    table,
    canTransition: (from, action) => table[from][action] !== undefined,
    transition(from, action) {
      const next = table[from][action];
      return next === undefined
        ? err(CommonErrors.InvalidStateTransition({ from, action }))
        : ok(next);
    },
    canMove: (from, to) => targets(from).includes(to),
    isTerminal: (state) => targets(state).length === 0,
  };
}

function isDefined<T>(value: T | undefined): value is T {
  return value !== undefined;
}

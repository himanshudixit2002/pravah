import { CommonErrors, err, ok, type DomainError, type Result } from '@pravah/kernel';

/** A transition table: for each state, which events are allowed and where they lead. */
export type TransitionTable<S extends string, E extends string> = Readonly<
  Record<S, Readonly<Partial<Record<E, S>>>>
>;

export interface StateMachine<S extends string, E extends string> {
  readonly states: readonly S[];
  canTransition(from: S, event: E): boolean;
  /** Returns the next state or `CommonErrors.InvalidStateTransition` with `{ from, event }` details. */
  transition(from: S, event: E): Result<S, DomainError>;
  isTerminal(state: S): boolean;
}

/**
 * Explicit, data-driven state machines (the organizations pattern): every record with a status
 * declares its table once, and the domain functions, the in-memory adapters and the tests all read
 * from it. The SQL functions mirror the same tables.
 */
export function defineStateMachine<S extends string, E extends string>(
  table: TransitionTable<S, E>,
): StateMachine<S, E> {
  const states = Object.keys(table) as S[];
  return {
    states,
    canTransition: (from, event) => table[from][event] !== undefined,
    transition(from, event) {
      const next = table[from][event];
      return next === undefined
        ? err(CommonErrors.InvalidStateTransition({ from, event }))
        : ok(next);
    },
    isTerminal: (state) => Object.keys(table[state]).length === 0,
  };
}

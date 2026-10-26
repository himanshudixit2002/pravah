import { maxOf, minOf, shareOf, unitCostOf, valueOf } from './scaled';
import { type CostLayerId, type MovementId, type ValuationMethod } from './types';

/** One receipt's worth of stock under FIFO: what is left of it and what that is worth. */
export interface CostLayer {
  readonly id: CostLayerId;
  readonly receivedAt: Date;
  /** Insertion order; breaks ties between layers received at the same instant. */
  readonly sequence: number;
  readonly quantityReceived: bigint;
  readonly quantityRemaining: bigint;
  readonly valueRemaining: bigint;
  readonly unitCost: bigint;
  readonly movementId: MovementId | null;
}

/**
 * The cost side of one stock position (variant at a location). Invariants every policy keeps:
 * `value >= 0`, `value = 0` whenever `onHand <= 0`, and under FIFO the open layers hold exactly
 * `max(onHand, 0)` units worth exactly `value`.
 */
export interface ValuationState {
  readonly onHand: bigint;
  readonly value: bigint;
  /** Minor units per unit; recomputed after every change while stock is positive. */
  readonly averageCost: bigint;
  readonly lastUnitCost: bigint | null;
  readonly layers: readonly CostLayer[];
}

export const EMPTY_VALUATION: ValuationState = {
  onHand: 0n,
  value: 0n,
  averageCost: 0n,
  lastUnitCost: null,
  layers: [],
};

/** Identity of the layer an inflow creates under FIFO. */
export interface LayerSeed {
  readonly id: CostLayerId;
  readonly receivedAt: Date;
  readonly sequence: number;
  readonly movementId: MovementId | null;
}

export interface InflowInput {
  readonly quantity: bigint;
  /** Total value of the incoming units (receipt cost, original issue cost, in-transit value). */
  readonly value: bigint;
  readonly unitCost: bigint;
  readonly layer: LayerSeed;
}

export interface InflowResult {
  readonly state: ValuationState;
  /** Units that only cancelled negative stock: their cost was expensed when they were oversold. */
  readonly filledQuantity: bigint;
  readonly layer: CostLayer | null;
}

export interface LayerConsumption {
  readonly layerId: CostLayerId;
  readonly quantity: bigint;
  readonly cost: bigint;
}

export interface OutflowResult {
  readonly state: ValuationState;
  readonly cost: bigint;
  readonly coveredQuantity: bigint;
  /** Units issued beyond positive stock (negative stock allowed), costed at the fallback cost. */
  readonly shortfallQuantity: bigint;
  readonly consumed: readonly LayerConsumption[];
}

/** FIFO or weighted average: how an inflow is absorbed and what an outflow costs. */
export interface ValuationPolicy {
  readonly method: ValuationMethod;
  inflow(state: ValuationState, input: InflowInput): InflowResult;
  outflow(state: ValuationState, quantity: bigint, fallbackUnitCost: bigint): OutflowResult;
}

const byAge = (a: CostLayer, b: CostLayer): number =>
  a.receivedAt.getTime() - b.receivedAt.getTime() || a.sequence - b.sequence;

/** Shared inflow arithmetic: units that refill negative stock carry no value forward. */
function absorb(state: ValuationState, input: InflowInput) {
  const filledQuantity = state.onHand < 0n ? minOf(input.quantity, -state.onHand) : 0n;
  const keptQuantity = input.quantity - filledQuantity;
  const keptValue = input.value - shareOf(input.value, filledQuantity, input.quantity);
  const onHand = state.onHand + input.quantity;
  const value = state.value + keptValue;
  return {
    filledQuantity,
    keptQuantity,
    keptValue,
    onHand,
    value,
    averageCost: onHand > 0n ? unitCostOf(value, onHand) : state.averageCost,
  };
}

function settle(
  state: ValuationState,
  quantity: bigint,
  coveredCost: bigint,
  layers: readonly CostLayer[],
) {
  const onHand = state.onHand - quantity;
  const value = state.value - coveredCost;
  return {
    onHand,
    value,
    averageCost: onHand > 0n ? unitCostOf(value, onHand) : state.averageCost,
    lastUnitCost: state.lastUnitCost,
    layers,
  };
}

/** Pooled cost: every unit on hand is worth the same; receipts re-average the pool. */
export const WeightedAverageValuation: ValuationPolicy = {
  method: 'weighted_average',
  inflow(state, input) {
    const a = absorb(state, input);
    return {
      state: {
        onHand: a.onHand,
        value: a.value,
        averageCost: a.averageCost,
        lastUnitCost: input.unitCost,
        layers: [],
      },
      filledQuantity: a.filledQuantity,
      layer: null,
    };
  },
  outflow(state, quantity, fallbackUnitCost) {
    const covered = minOf(quantity, maxOf(state.onHand, 0n));
    const shortfall = quantity - covered;
    const coveredCost = shareOf(state.value, covered, state.onHand);
    return {
      state: settle(state, quantity, coveredCost, []),
      cost: coveredCost + valueOf(fallbackUnitCost, shortfall),
      coveredQuantity: covered,
      shortfallQuantity: shortfall,
      consumed: [],
    };
  },
};

/** First in, first out: each receipt is a layer and issues consume the oldest layers first. */
export const FifoValuation: ValuationPolicy = {
  method: 'fifo',
  inflow(state, input) {
    const a = absorb(state, input);
    const layer: CostLayer | null =
      a.keptQuantity > 0n
        ? {
            ...input.layer,
            quantityReceived: a.keptQuantity,
            quantityRemaining: a.keptQuantity,
            valueRemaining: a.keptValue,
            unitCost: input.unitCost,
          }
        : null;
    const layers = layer === null ? state.layers : [...state.layers, layer].sort(byAge);
    return {
      state: {
        onHand: a.onHand,
        value: a.value,
        averageCost: a.averageCost,
        lastUnitCost: input.unitCost,
        layers,
      },
      filledQuantity: a.filledQuantity,
      layer,
    };
  },
  outflow(state, quantity, fallbackUnitCost) {
    const covered = minOf(quantity, maxOf(state.onHand, 0n));
    let need = covered;
    let coveredCost = 0n;
    const consumed: LayerConsumption[] = [];
    const open: CostLayer[] = [];
    for (const layer of [...state.layers].sort(byAge)) {
      if (need === 0n) {
        open.push(layer);
        continue;
      }
      const take = minOf(need, layer.quantityRemaining);
      const cost = shareOf(layer.valueRemaining, take, layer.quantityRemaining);
      need -= take;
      coveredCost += cost;
      consumed.push({ layerId: layer.id, quantity: take, cost });
      if (take < layer.quantityRemaining) {
        open.push({
          ...layer,
          quantityRemaining: layer.quantityRemaining - take,
          valueRemaining: layer.valueRemaining - cost,
        });
      }
    }
    const shortfall = quantity - covered;
    return {
      state: settle(state, quantity, coveredCost, open),
      cost: coveredCost + valueOf(fallbackUnitCost, shortfall),
      coveredQuantity: covered,
      shortfallQuantity: shortfall,
      consumed,
    };
  },
};

export function valuationPolicy(method: ValuationMethod): ValuationPolicy {
  return method === 'fifo' ? FifoValuation : WeightedAverageValuation;
}

/**
 * Cost of units sold beyond positive stock: the current average, else the last receipt's cost,
 * else the catalog cost price, else zero.
 */
export function fallbackUnitCost(state: ValuationState, catalogCost: bigint | null): bigint {
  if (state.averageCost > 0n) return state.averageCost;
  if (state.lastUnitCost !== null) return state.lastUnitCost;
  return catalogCost ?? 0n;
}

/**
 * Re-expresses a position under another method (the organization switched). Switching to FIFO
 * opens one layer holding the whole position at its current value; weighted average needs none.
 */
export function rebaseline(
  state: ValuationState,
  method: ValuationMethod,
  seed: LayerSeed,
): ValuationState {
  if (method === 'weighted_average' || state.onHand <= 0n) return { ...state, layers: [] };
  return {
    ...state,
    layers: [
      {
        ...seed,
        quantityReceived: state.onHand,
        quantityRemaining: state.onHand,
        valueRemaining: state.value,
        unitCost: unitCostOf(state.value, state.onHand),
      },
    ],
  };
}

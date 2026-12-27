import { describe, expect, it } from 'vitest';
import {
  buildCategoryTree,
  checkMove,
  flattenTree,
  subtreeHeight,
  subtreeIds,
  type CategoryOption,
} from './category-tree';
import { moveLocally } from './move-locally';

function category(id: string, path: string, name: string, sortOrder = 0): CategoryOption {
  const ids = path.split('/');
  return {
    id,
    parentId: ids.length > 1 ? (ids[ids.length - 2] ?? null) : null,
    name,
    trail: name,
    depth: ids.length,
    path,
    sortOrder,
    version: 1,
  };
}

// Food › Tea › Green › Matcha, Food › Snacks, Home
const tree = [
  category('food', 'food', 'Food'),
  category('tea', 'food/tea', 'Tea', 1),
  category('green', 'food/tea/green', 'Green'),
  category('matcha', 'food/tea/green/matcha', 'Matcha'),
  category('snacks', 'food/snacks', 'Snacks', 0),
  category('home', 'home', 'Home'),
];

describe('category tree', () => {
  it('nests categories by parent and orders siblings by sort order, then name', () => {
    const rows = flattenTree(buildCategoryTree(tree));
    expect(rows.map((row) => [row.node.name, row.level])).toEqual([
      ['Food', 1],
      ['Snacks', 2],
      ['Tea', 2],
      ['Green', 3],
      ['Matcha', 4],
      ['Home', 1],
    ]);
    expect(flattenTree(buildCategoryTree(tree), new Set(['tea'])).map((row) => row.node.name)).toEqual([
      'Food',
      'Snacks',
      'Tea',
      'Home',
    ]);
  });

  it('measures subtrees', () => {
    expect(subtreeHeight('food', tree)).toBe(4);
    expect(subtreeHeight('green', tree)).toBe(2);
    expect(subtreeHeight('home', tree)).toBe(1);
    expect([...subtreeIds(tree, 'tea')].sort()).toEqual(['green', 'matcha', 'tea']);
  });

  it('allows moves that keep every category within four levels and refuses cycles', () => {
    expect(checkMove(tree, 'snacks', 'home')).toBe('ok');
    expect(checkMove(tree, 'green', 'home')).toBe('ok');
    expect(checkMove(tree, 'green', 'snacks')).toBe('ok');
    expect(checkMove(tree, 'tea', 'snacks')).toBe('too-deep');
    expect(checkMove(tree, 'tea', 'green')).toBe('cycle');
    expect(checkMove(tree, 'tea', 'tea')).toBe('cycle');
    expect(checkMove(tree, 'tea', 'food')).toBe('unchanged');
    expect(checkMove(tree, 'matcha', null)).toBe('ok');
    expect(checkMove(tree, 'missing', null)).toBe('missing');
  });

  it('re-paths a moved subtree for the optimistic view', () => {
    const moved = moveLocally(tree, 'tea', 'home');
    const byId = new Map(moved.map((c) => [c.id, c]));
    expect(byId.get('tea')).toMatchObject({ parentId: 'home', path: 'home/tea', depth: 2, trail: 'Home › Tea' });
    expect(byId.get('matcha')).toMatchObject({
      path: 'home/tea/green/matcha',
      depth: 4,
      trail: 'Home › Tea › Green › Matcha',
    });
    expect(byId.get('snacks')).toMatchObject({ path: 'food/snacks', depth: 2 });
    const root = moveLocally(tree, 'green', null);
    expect(root.find((c) => c.id === 'matcha')).toMatchObject({ path: 'green/matcha', depth: 2 });
  });
});

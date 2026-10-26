import { describe, expect, it } from 'vitest';
import {
  FUZZY_THRESHOLD,
  bigrams,
  diceSimilarity,
  normalizeText,
  roundScore,
  scoreText,
  suggestionRank,
  tokenize,
} from './search-text';

const chaiPoint = {
  title: 'Chai Point',
  tags: ['cafe', 'pune'],
  body: 'Masala chai and samosa since 1998',
};

describe('normalisation and bigrams', () => {
  it('lower-cases, drops punctuation and keeps any script', () => {
    expect(normalizeText("  Haldiram's — Sweets & Snacks ")).toBe('haldiram s sweets snacks');
    expect(tokenize('मिठाई की दुकान')).toEqual(['मिठाई', 'की', 'दुकान']);
    expect(tokenize('   ')).toEqual([]);
    expect(bigrams('chai')).toEqual([' c', 'ch', 'ha', 'ai', 'i ']);
  });

  it('scores similar strings high and unrelated ones low', () => {
    expect(diceSimilarity('chai point', 'chai point')).toBe(1);
    expect(diceSimilarity('chia point', 'chai point')).toBeGreaterThan(FUZZY_THRESHOLD);
    expect(diceSimilarity('pharmacy', 'chai point')).toBeLessThan(FUZZY_THRESHOLD);
    expect(diceSimilarity('', 'x')).toBe(0);
    expect(roundScore(0.12345678)).toBe(0.123457);
  });
});

describe('scoreText ladder', () => {
  it('ranks exact > prefix > word prefixes > body words > typos', () => {
    expect(scoreText('chai point', chaiPoint)).toBe(1);
    expect(scoreText('chai', chaiPoint)).toBe(0.9);
    expect(scoreText('chai poin', chaiPoint)).toBe(0.9);
    expect(scoreText('point chai', chaiPoint)).toBe(0.8);
    expect(scoreText('samosa', chaiPoint)).toBe(0.6);
    expect(scoreText('cafe pune', chaiPoint)).toBe(0.6);
    const typo = scoreText('chia point', chaiPoint);
    expect(typo).toBeGreaterThan(0);
    expect(typo).toBeLessThanOrEqual(0.5);
    expect(scoreText('pharmacy', chaiPoint)).toBe(0);
    expect(scoreText('  ', chaiPoint)).toBe(0);
  });
});

describe('suggestionRank', () => {
  it('prefers titles that start with the prefix, then any word', () => {
    expect(suggestionRank('cha', 'Chai Point')).toBe(0);
    expect(suggestionRank('poi', 'Chai Point')).toBe(1);
    expect(suggestionRank('xyz', 'Chai Point')).toBeNull();
    expect(suggestionRank('', 'Chai Point')).toBeNull();
  });
});

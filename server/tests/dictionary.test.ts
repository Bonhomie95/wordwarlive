import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { containsProfanity } from '../src/moderation/blocklist.js';

const read = (name: string) => readFileSync(new URL(`../src/data/${name}`, import.meta.url), 'utf8');
const text = read('dictionary.txt');
const words = text.split('\n').slice(0, -1);
const dictionary = new Set(words);
const extra = read('dictionary-extra.txt')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));

describe('guess dictionary', () => {
    it('is sorted, unique, lowercase a-z, 4-10 letters, one per line', () => {
        expect(text.endsWith('\n') && !text.endsWith('\n\n')).toBe(true);
        const bad = words.filter((w, i) => !/^[a-z]{4,10}$/.test(w) || (i > 0 && !(words[i - 1]! < w)));
        expect(bad).toEqual([]);
    });

    it('contains every word from dictionary-extra.txt', () => {
        expect(extra.length).toBeGreaterThan(0);
        expect(extra.filter((w) => !dictionary.has(w))).toEqual([]);
    });

    it('adds nothing the profanity blocklist flags', () => {
        expect(extra.filter((w) => containsProfanity(w))).toEqual([]);
    });

    it('accepts days, months, countries and modern words', () => {
        for (const w of ['saturday', 'january', 'germany', 'australia', 'canada', 'selfie']) {
            expect(dictionary.has(w)).toBe(true);
        }
    });

    it('keeps out cities, other places, loanwords, second spellings and Nigerian words', () => {
        const gone = ['london', 'lagos', 'mumbai', 'europe', 'thames', 'hawaii', 'ramen', 'diwali', 'quran', 'cringy', 'yoruba', 'naira', 'kiev', 'vegas'];
        expect(gone.filter((w) => dictionary.has(w))).toEqual([]);
        const answers = Object.values(JSON.parse(read('words.json')) as Record<string, string[]>).flat();
        expect(answers.filter((w) => ['RAMEN', 'MANGA'].includes(w))).toEqual([]);
    });
});

// Store rating prompt. Uses the stores' own rating sheet (StoreKit / Play
// In-App Review): Apple forbids custom review prompts and Google forbids
// asking "do you like the app?" first, and neither tells the app whether the
// player rated or dismissed. So the schedule is the only control:
//   first ask   after the player's 2nd win, even on day one,
//   then        no sooner than 1 week later,
//   then        no sooner than 2 weeks after that, and never again.
// Asked only after a win, never right after an ad. iOS also shows the sheet
// at most 3 times a year, whatever the app asks.

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as StoreReview from 'expo-store-review';
import { track } from '../observability';

const KEY = 'wordwar.review';
const DAY = 86_400_000;
const GAPS_AFTER_ASK = [7 * DAY, 14 * DAY]; // after the 1st and 2nd ask
const MAX_ASKS = 3;
const FIRST_ASK_WINS = 2;

interface State {
    wins: number;
    asks: number;
    nextAt: number;
}

async function load(): Promise<State> {
    const fresh: State = { wins: 0, asks: 0, nextAt: 0 };
    try {
        const raw = await AsyncStorage.getItem(KEY);
        // Saved before 1.0.11 there is no win count: it starts at 0.
        if (raw) return { ...fresh, ...(JSON.parse(raw) as Partial<State>) };
    } catch {
        // fall through to a fresh state
    }
    return fresh;
}

const save = (s: State) => AsyncStorage.setItem(KEY, JSON.stringify(s)).catch(() => {});

/** Count a win. Call after every win, ad break or not. */
export async function recordWin(): Promise<void> {
    const s = await load();
    s.wins += 1;
    await save(s);
}

function shouldAsk(s: State, now: number): boolean {
    if (s.asks >= MAX_ASKS || now < s.nextAt) return false;
    return s.asks > 0 || s.wins >= FIRST_ASK_WINS;
}

/** After a win with no ad: show the store's rating sheet if the schedule allows. */
export async function maybeAskForReview(): Promise<void> {
    try {
        const s = await load();
        const now = Date.now();
        if (!shouldAsk(s, now)) return;
        if (!(await StoreReview.isAvailableAsync()) || !(await StoreReview.hasAction())) return;
        s.asks += 1;
        s.nextAt = s.asks < MAX_ASKS ? now + GAPS_AFTER_ASK[s.asks - 1]! : Number.MAX_SAFE_INTEGER;
        await save(s);
        track('review_prompt', { offer: String(s.asks) });
        await StoreReview.requestReview();
    } catch {
        // never let a rating prompt break the post-game screen
    }
}

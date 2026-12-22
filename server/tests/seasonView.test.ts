import { describe, it, expect } from 'vitest';
import { seasonView, type RankSeason } from '../src/services/rankSeasonService.js';

const season = (id: number): RankSeason => ({
    id,
    name: `Season ${id}`,
    startsAt: '2027-03-22T00:00:00.000Z',
    endsAt: '2027-06-20T00:00:00.000Z',
    softResetDelta: 200,
});
const before = new Date('2027-01-05T00:00:00Z');
const after = new Date('2027-04-01T00:00:00Z');

describe('/me season block', () => {
    it('is null between seasons', () => {
        expect(seasonView(null, { created_at: before })).toBeNull();
    });

    it("announces a season to players who joined before it, with this season's drop", () => {
        const v = seasonView(season(3), { created_at: before, rank_season_reset: { season_id: 3, from: 1450, to: 1250 } });
        expect(v).toMatchObject({ id: 3, announce: true, drop: { from: 1450, to: 1250 }, nextDrop: { points: 200, floor: 1000 } });
    });

    it('shows no drop when nothing was taken or the drop was for an older season', () => {
        expect(seasonView(season(3), { created_at: before, rank_season_reset: { season_id: 3, from: 1000, to: 1000 } })!.drop).toBeNull();
        expect(seasonView(season(4), { created_at: before, rank_season_reset: { season_id: 3, from: 1450, to: 1250 } })!.drop).toBeNull();
    });

    it("doesn't announce a season to players who joined after it started", () => {
        expect(seasonView(season(3), { created_at: after })!.announce).toBe(false);
    });

    it('Season 2 promises the 200 drop that Season 3 brings', () => {
        expect(seasonView(season(2), { created_at: before })!.nextDrop).toEqual({ points: 200, floor: 1000 });
    });
});

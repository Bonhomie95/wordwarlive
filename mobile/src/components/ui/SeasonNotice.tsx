// Shown once when a new ranked season starts: when it ends, what the next
// season's start does to ranks, and what this one's start took off you.

import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Sheet } from './Sheet';
import { Button } from './Button';
import { tierFromPoints } from '../../lib/ranks';
import { makeThemedStyles, colors, rankColors } from '../../theme/colors';
import { typography, spacing, radius } from '../../theme/typography';
import type { RankSeasonInfo } from '../../types/index';

const DAY_MS = 86_400_000;

/** Whole days until the season ends. */
export const seasonDaysLeft = (s: RankSeasonInfo): number =>
    Math.max(0, Math.ceil((Date.parse(s.endsAt) - Date.now()) / DAY_MS));

/** "March 22", in the player's own calendar. */
export const seasonEndDate = (s: RankSeasonInfo): string =>
    new Date(s.endsAt).toLocaleDateString([], { month: 'long', day: 'numeric' });

/** The season rule, as the notice and the rank ladder state it. */
export function nextDropText(s: RankSeasonInfo): string {
    const { points, floor } = s.nextDrop;
    return points > 0
        ? `When the next season starts, ranks above ${floor.toLocaleString()} RP drop by up to ${points} RP, so everyone gets a fresh climb.`
        : 'The next season starts without a drop.';
}

export const SeasonNotice: React.FC<{ visible: boolean; season: RankSeasonInfo; onClose: () => void }> = ({
    visible,
    season,
    onClose,
}) => {
    const length = Math.round((Date.parse(season.endsAt) - Date.parse(season.startsAt)) / DAY_MS);
    const drop = season.drop;
    return (
        <Sheet visible={visible} title="New ranked season" onClose={onClose}>
            <View style={styles.head}>
                <Text style={styles.name} allowFontScaling={false}>
                    {season.name.toUpperCase()}
                </Text>
                <Text style={styles.meta} allowFontScaling={false}>
                    {`${length} days · ends ${seasonEndDate(season)}`}
                </Text>
            </View>
            {drop ? (
                <View style={styles.drop}>
                    <Text style={styles.meta} allowFontScaling={false}>
                        YOUR RANK
                    </Text>
                    <Text style={styles.dropPoints} allowFontScaling={false}>
                        <Text style={{ color: rankColors[tierFromPoints(drop.from)] }}>{`${drop.from.toLocaleString()} RP`}</Text>
                        {'  →  '}
                        <Text style={{ color: rankColors[tierFromPoints(drop.to)] }}>{`${drop.to.toLocaleString()} RP`}</Text>
                    </Text>
                    <Text style={styles.meta} allowFontScaling={false}>
                        {`${tierFromPoints(drop.from).toUpperCase()} → ${tierFromPoints(drop.to).toUpperCase()}`}
                    </Text>
                </View>
            ) : null}
            <Text style={styles.body}>
                {drop
                    ? 'A new season means a fresh climb for everyone, so higher ranks drop a little at the start. Win matches to climb back up.'
                    : `Ranked seasons last ${length} days. ${nextDropText(season)}`}
            </Text>
            <Button label="Got it" onPress={onClose} />
        </Sheet>
    );
};

const styles = makeThemedStyles(() =>
    StyleSheet.create({
        head: { alignItems: 'center', gap: spacing.xs },
        name: {
            color: colors.primary,
            fontFamily: typography.familyDisplay,
            fontWeight: typography.weights.black,
            fontSize: typography.sizes.xxl,
            letterSpacing: 1,
        },
        meta: { color: colors.textMuted, fontFamily: typography.familyMono, fontSize: typography.sizes.xs, letterSpacing: 1 },
        drop: {
            alignItems: 'center',
            gap: spacing.xs,
            padding: spacing.md,
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.surfaceElevated,
        },
        dropPoints: { color: colors.text, fontFamily: typography.familyMono, fontWeight: typography.weights.bold, fontSize: typography.sizes.lg },
        body: { color: colors.text, fontFamily: typography.familyMono, fontSize: typography.sizes.sm, lineHeight: 20 },
    })
);

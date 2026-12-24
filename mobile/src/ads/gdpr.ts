/**
 * Did the player agree to personalized ads on Google's GDPR form? `purposes` is
 * the TCF string the form stores: one digit per purpose, 1 = yes. Personalized
 * ads need purposes 1, 3 and 4. Any "no", or no answer at all, means no.
 */
export function agreedToPersonalizedAds(purposes: string | null | undefined): boolean {
    return /^1.11/.test(purposes ?? '');
}

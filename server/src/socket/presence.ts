// Who is online: each player's current socket. Used for the friends list's
// "online" badges, and to find someone's live socket for a challenge or a
// private match.
//
// ponytail: in memory, because one instance serves everyone. A second one needs
// a store both can see for this, plus a socket.io adapter and a way to pass on
// `sessions`' "revoked" (all three ran on Redis until 2026-12-28).

const current = new Map<string, string>(); // userId -> socketId

export function markOnline(userId: string, socketId: string): void {
    current.set(userId, socketId);
}

export function markOffline(userId: string, socketId: string): void {
    // A newer connection may already have taken over; that one stays.
    if (current.get(userId) === socketId) current.delete(userId);
}

export function socketIdFor(userId: string): string | null {
    return current.get(userId) ?? null;
}

export function onlineCount(): number {
    return current.size;
}

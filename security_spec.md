# Midnight Touge Online Leaderboard — Security Specification

## 1. Data Invariants
1. Every document in `/leaderboardEntries/{entryId}` represents a single verified player's personal best for one `(courseId, carKey)` pair, with deterministic document ID `{ownerId}_{courseId}_{carKey}`.
2. No PII (email, phone, address) is ever stored in `/leaderboardEntries`. Only a sanitized 1–16 char public callsign `driverName` is stored.
3. Only verified signed-in users (`request.auth != null && request.auth.token.email_verified == true`) can create or update their own entries, and `ownerId` must strictly equal `request.auth.uid`.
4. `ownerId`, `courseId`, `carKey`, `isPublic`, and `createdAt` are immutable after creation.
5. `createdAt` (on create) and `updatedAt` (on create and update) MUST equal `request.time`.
6. `isPublic` MUST be `true`, and `allow list` explicitly checks `resource.data.isPublic == true`.
7. Only the entry owner or a verified admin (`admins/{uid}` or verified `ekulhuang@gmail.com`) may delete an entry.
8. `/admins/{adminUid}` is strictly non-writable from clients and only readable by the matching UID.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Write**: Create `/leaderboardEntries/anon_AKINA_AE86` with `auth == null`.
2. **Identity Spoofing**: Signed-in user `uid_a` creates `/leaderboardEntries/uid_b_AKINA_AE86` with `ownerId: "uid_b"`.
3. **Shadow Update / Ghost Field**: Owner updates entry adding unexpected field `isVerified: true` or `role: "admin"`.
4. **Value Poisoning**: Owner updates `time` to `"fast"` (string) or `-5` (negative) or `0.1` (unrealistic <= 0.5s).
5. **Resource Poisoning (Oversized ID / String)**: Owner creates entry with 500-char `entryId` or 100-char `driverName`.
6. **Spam Document ID Bypass**: Owner creates `/leaderboardEntries/random_id_999` where `entryId != ownerId + "_" + courseId + "_" + carKey`.
7. **Client Timestamp Forgery**: Owner creates entry with `createdAt: Timestamp(2020-01-01)` instead of `request.time`.
8. **Immutable Field Mutation**: Owner updates `courseId` from `"AKINA"` to `"SUZUKA"`, or modifies `createdAt` or `carKey`.
9. **Invalid Enum Injection**: Owner creates entry with `carKey: "ROCKET"` or `courseId: "MOON"` or `weather: "SNOW"`.
10. **Cross-User Delete**: Non-admin user `uid_a` tries to delete `uid_b_AKINA_AE86`.
11. **Unverified Email Spoofing**: User with `email: "ekulhuang@gmail.com"` and `email_verified: false` tries to delete another user's entry or write an entry.
12. **Self-Assigned Admin Escalation**: Authenticated user tries to create `/admins/{uid}` with `{ role: "admin" }`.

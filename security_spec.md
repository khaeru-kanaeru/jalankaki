# StreetWalk 3D — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Owner-Only User Profiles (`/users/{userId}`)**: A player can only read, create, update, or delete their own `/users/{userId}` document (`request.auth.uid == userId`). Blanket `list` queries on `/users` are strictly forbidden. No PII (`email`, `phone`, `address`) is stored.
2. **Master Gate for Outfit Presets (`/users/{userId}/presets/{presetId}`)**: A preset cannot exist or be accessed unless the parent `/users/{userId}` document exists and `ownerId == userId == request.auth.uid`.
3. **Immutable Ownership & Timestamps**: `uid`, `ownerId`, `id`, and `createdAt` can never change after creation; `createdAt` on create and `updatedAt` on create/update must equal `request.time`.
4. **Strict Streetwear Avatar Schema**: Every `avatar` map must contain strictly the 12 allowed streetwear keys with enum-validated styles and `#RRGGBB` hex colors.
5. **Verified Write Identity**: All write operations require `request.auth.token.email_verified == true`.

## 2. The "Dirty Dozen" Attack Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Profile Read**: Read `/users/userA` with `auth = null`.
2. **Cross-User Profile Read**: Read `/users/userB` as `userA`.
3. **Blanket User List Scrape**: List `/users` as `userA`.
4. **Shadow Ghost Field Injection**: Create `/users/userA` with extra field `isAdmin: true`.
5. **Identity Spoofing on Create**: Create `/users/userA` with `uid: "userB"`.
6. **Unverified Email Write**: Create `/users/userA` with `email_verified: false`.
7. **Client Timestamp Tampering**: Create `/users/userA` with client-forged `createdAt` != `request.time`.
8. **Immutable Field Overwrite**: Update `/users/userA` attempting to alter `createdAt` or `uid`.
9. **ID Poisoning**: Create `/users/userA/presets/bad$id..123` with invalid characters or >128 chars.
10. **Orphaned Preset Write**: Create `/users/userA/presets/p1` before parent `/users/userA` exists.
11. **Value Poisoning (Invalid Avatar Enum/Hex)**: Update `avatar.topStyle` to `"invalid_coat"` or `avatar.topColor` to `"not-a-hex"`.
12. **Oversized Display Name (Denial of Wallet)**: Update `displayName` to a 500-character string.

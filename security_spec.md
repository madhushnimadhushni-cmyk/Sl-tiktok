# SL TIKTOK Security Specification

## 1. Data Invariants
1. A `UserProfile` at `/users/{uid}` contains zero PII (`email`, `phone` live exclusively in `/users/{uid}/private/info` readable only by `uid`).
2. Every regular user gets `role: "user"` on creation; only the verified Master Owner email (`hirus8794@gmail.com` with `email_verified == true`) can hold `role: "owner"`. Users cannot self-assign `role: "owner"` or `isSuspended: true`, and `isVerified: true` requires an atomic `VERIFIED_BADGE` transaction or `isOwnerAdmin()`.
3. A `VideoPost` must be owned by `request.auth.uid` on creation with zeroed initial counters (`viewsCount == 0`, `likesCount == 0`, `dislikesCount == 0`, `commentsCount == 0`, `savesCount == 0`) and valid `status == 'ACTIVE'`. Only the creator (with atomic `VIDEO_BOOST` transaction for `isFeatured`) or verified Owner Admin can alter `status`/`isFeatured`.
4. Non-creators can only update `videos/{videoId}` via strict +1/-1 counter increments on `viewsCount`, `likesCount`, `dislikesCount`, `commentsCount`, or `savesCount`.
5. Video comments and reactions require the parent `/videos/{videoId}` document to exist.
6. `reposts/{repostId}`, `transactions/{txId}`, and `payout_requests/{requestId}` enforce creator ownership (`userId == request.auth.uid`) or verified Owner Admin access (`isOwnerAdmin()`). Payout approval (`PAID`/`REJECTED`) and `platform_config/main` writes are strictly restricted to `isOwnerAdmin()`.
7. `/owner_settings/bank_vault` (containing Sri Lankan bank account numbers and branch details) is strictly readable and writable ONLY by `isOwnerAdmin()`. `/owner_settings/main` holds non-sensitive PayHere merchant checkout ID and aggregated LKR revenue counters.
8. Direct message threads (`/chats/{chatId}`) enforce `participantIds.size() == 2` and `request.auth.uid in participantIds` on both read and write, and subcollection messages verify parent membership via `get()`.
9. All `createdAt` / `updatedAt` timestamps must equal `request.time`, and all document IDs match `^[a-zA-Z0-9_\-]+$`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Identity Spoofing on Video**: Creating `/videos/v1` with `creatorId: "other_uid"` when signed in as `attacker_uid`. -> DENIED.
2. **Privilege Escalation on Profile**: Creating or updating `/users/attacker_uid` with `role: "owner"`, `isVerified: true` (without atomic `VERIFIED_BADGE` tx), or `isSuspended: false -> true`. -> DENIED.
3. **PII Snooping**: Calling `get(/users/victim_uid/private/info)` or `get(/owner_settings/bank_vault)` as `attacker_uid`. -> DENIED.
4. **Shadow Field Injection**: Creating a comment with extra key `role: "MODERATOR"`. -> DENIED.
5. **Counter Tampering**: Updating `/videos/v1` as non-owner setting `likesCount: 999999`. -> DENIED.
6. **Orphaned Comment**: Creating `/videos/nonexistent/comments/c1`. -> DENIED.
7. **Chat Snooping**: Reading `/chats/userA_userB/messages/m1` as `attacker_uid`. -> DENIED.
8. **Chat Impersonation**: Creating `/chats/userA_userB/messages/m2` with `senderId: "userA"` when signed in as `userB`. -> DENIED.
9. **Unauthorized Payout Approval**: Updating `/payout_requests/p1` to `status: "PAID"` or modifying `/platform_config/main` or `/owner_settings/bank_vault` as a regular user. -> DENIED.
10. **Timestamp Spoofing**: Creating a video or payout request with `createdAt` backdated to 2020 instead of `request.time`. -> DENIED.
11. **Terminal Status Bypass**: Updating a `REMOVED` video back to `ACTIVE` as regular user, updating a `PAID` payout request, or re-activating an ended `liveRooms/{roomId}`. -> DENIED.
12. **Blanket List Scraping**: Listing `/chats`, `/transactions`, `/payout_requests`, `/owner_settings`, or `/reports` without ownership or Owner Admin authorization. -> DENIED.

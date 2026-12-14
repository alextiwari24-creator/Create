# Firestore Security Specification (Phase 0)

## 1. Data Invariants
- Every document in `/users/{userId}/public/{docId}` (`docId == "profile"`), `/users/{userId}/private/{docId}` (`docId == "account"`), `/users/{userId}/sites/{siteId}`, and `/users/{userId}/sites/{siteId}/messages/{messageId}` is owned strictly by `{userId}` matching `request.auth.uid`.
- Every message under `/users/{userId}/sites/{siteId}/messages/{messageId}` requires a verified parent site document at `/users/{userId}/sites/{siteId}` owned by `request.auth.uid` (Master Gate).
- Authenticated writes require `request.auth != null && request.auth.token.email_verified == true`.
- PII (`email`, `emailVerified`, `providerId`, `lastSignInAt`) is isolated in `/users/{userId}/private/account` and readable/writable only by the verified owner.
- `uid`, `ownerId`, `siteId`, `createdAt`, and `createdAtIso` are immutable after creation.
- `createdAt` on create and `updatedAt` on create/update must equal `request.time`.

## 2. Adversarial ("Dirty Dozen") Payloads Blocked by Rules
1. Unauthenticated read or write to `/users/{uid}/sites/{siteId}/messages/{msgId}` -> `PERMISSION_DENIED`.
2. Signed-in user reading another user's `/users/{otherUid}/private/account` or `/users/{otherUid}/sites/{siteId}/messages` -> `PERMISSION_DENIED`.
3. Creating an orphaned chat message under a nonexistent `/users/{uid}/sites/{missingSiteId}` -> rejected by Master Gate `exists()` + `get()`.
4. Setting `ownerId` or `uid` to someone else's UID -> `PERMISSION_DENIED`.
5. Unverified email (`email_verified == false`) attempting create/update -> `PERMISSION_DENIED`.
6. Injecting shadow/ghost fields such as `isAdmin: true` or `role: "admin"` -> rejected by `keys().hasOnly(...)`.
7. Mutating immutable `createdAt`, `siteId`, `createdAtIso`, or `ownerId` on update -> `PERMISSION_DENIED`.
8. Providing spoofed past/future `createdAt` or `updatedAt` instead of `request.time` -> `PERMISSION_DENIED`.
9. Injecting oversized strings (> maxLength) into `prompt`, `summary`, `html`, `displayName`, or `photoURL` -> `PERMISSION_DENIED`.
10. Injecting oversized or non-string array payloads into `sections`, `palette`, or `attachmentNames` -> rejected by Total Array Guarding.
11. Listing `/users/{uid}/sites` or `/users/{uid}/sites/{siteId}/messages` without matching `resource.data.ownerId == request.auth.uid` -> `PERMISSION_DENIED`.
12. Accessing arbitrary unlisted paths such as `/admins/test` or `/users/{uid}` directly -> rejected by global default-deny catch-all.

# Security Specification — Tara AI Companion

## 1. Data Invariants
1. **Strict Ownership & PII Isolation**: `users/{uid}` and `companions/{uid}` are readable and writable ONLY by the verified authenticated user whose `request.auth.uid == uid`. Blanket list reads on `users` or `companions` are denied.
2. **Master Gate on Subcollections**: Messages under `conversations/{uid}/messages/{msgId}` and memories under `memories/{uid}/items/{memId}` require both path ownership (`uid == request.auth.uid`) and parent user document existence (`exists(/databases/$(database)/documents/users/$(uid))`).
3. **Immutable Fields & Strict Server Timestamps**: `uid` and `createdAt` are immutable across updates; `createdAt` must equal `request.time` on creation and `updatedAt` must equal `request.time` on updates.
4. **Append-Only Ledger & Reports**: `transactions/{txId}` and `reports/{reportId}` are create-only for verified owners; updates and deletes are unconditionally denied (`terminal state locking`).
5. **Strict Schema & Boundary Enforcement**: Every string has explicit `.size()` bounds matching `firebase-blueprint.json`, every document ID passes `isValidId()`, and no unknown/shadow fields are allowed (`hasOnly`).

## 2. The "Dirty Dozen" Payloads (All Must Fail with PERMISSION_DENIED)
1. **Unauthenticated read** on `/users/user_1`.
2. **Unverified email write** (`email_verified: false`) creating `/users/user_1`.
3. **Cross-user PII read** (`auth.uid = user_2` reading `/users/user_1`).
4. **Identity spoofing** (`auth.uid = user_1` creating `/users/user_1` with `uid: "user_2"`).
5. **Shadow field injection** on `/users/user_1` adding `isAdmin: true`.
6. **ID poisoning** creating `/conversations/user_1/messages/bad$id..with..invalid..chars`.
7. **Value poisoning / oversized string** creating a message with `text` > 500 chars.
8. **Timestamp forgery** creating a message with client-spoofed `createdAt` != `request.time`.
9. **Immutable field tampering** updating `/users/user_1` to mutate `createdAt` or `uid`.
10. **Terminal state mutation** attempting to update `/transactions/tx_1` after completion.
11. **Blanket list scraping** running `list` on `/transactions` without `where('uid', '==', auth.uid)`.
12. **Orphaned subcollection write** writing `/conversations/user_9/messages/m1` when `/users/user_9` does not exist.

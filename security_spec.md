# Security Specification — FreeLLMAPI Cloud Persistence (Single-User Hardened)

## Phase 0: Data Invariants & Access Model

### Global Single-User Identity Gate
Every read and write operation in Cloud Firestore requires:
- `request.auth != null`
- `request.auth.token.email.lower() == "mymoneyinbank911@gmail.com"`
- `request.auth.token.email_verified == true`
- `request.auth.uid == userId`

All access for any other authenticated user, anonymous user, or unverified token is denied.

### Collection Ownership & Access Matrix

1. `users/{userId}` (`UserProfile`)
   - **Get**: Authorized owner only (`isSignedIn() && isOwner(userId) && isValidId(userId) && (resource == null || (existing().uid == request.auth.uid && existing().email.lower() == "mymoneyinbank911@gmail.com"))`).
   - **List**: Denied (`if false;`) — prevents enumeration of user documents or emails.
   - **Create**: Authorized owner only, `isValidId(userId)`, `uid == userId == request.auth.uid`, `email.lower() == "mymoneyinbank911@gmail.com" && email.lower() == request.auth.token.email.lower()`, `displayName` (`<= 120`), `allowKeylessFailover` (`bool`), `proxyEnabled` (`bool`), `proxyMode` (`^(forward|fetch-relay)$`), `proxyUrl` (`<= 512`, `^$|^https?://.*|^socks(4|4a|5|5h)://.*`), `fetchRelayToken` (`<= 512`), `proxyExtraKeysOnly` (`bool`), `proxyBypassPlatforms` (`list <= 200` with Pillar 5 first-element guard), `healthCheckIntervalMs` (`int 60000..86400000`), `createdAt == request.time`, `updatedAt == request.time`.
   - **Update**: Authorized owner only, `uid`, `email`, and `createdAt` are immutable; only `['displayName', 'allowKeylessFailover', 'proxyEnabled', 'proxyMode', 'proxyUrl', 'fetchRelayToken', 'proxyExtraKeysOnly', 'proxyBypassPlatforms', 'healthCheckIntervalMs', 'updatedAt']` may change; `updatedAt == request.time` (existing legacy docs missing newly added optional fields are validated whenever those fields are present and backfilled on sync).
   - **Delete**: Denied (`if false;`) — parent user record cannot be deleted directly so subcollection ownership remains anchored.

2. `users/{userId}/byokKeys/{keyDocId}` (`ByokKey`)
   - **Get**: Authorized owner only (`isSignedIn() && isOwner(userId) && isValidId(keyDocId) && (resource == null || existing().ownerUid == request.auth.uid)`).
   - **List**: Authorized owner only (`isSignedIn() && isOwner(userId) && existing().ownerUid == request.auth.uid`) — forces queries to filter on `ownerUid == request.auth.uid` (no client trust delegation).
   - **Create**: Authorized owner only, `isValidId(keyDocId)`, static validation before parent `exists(/databases/$(database)/documents/users/$(userId))`, exact fields required (`ownerUid`, `platform`, `keyValue`, `label`, `enabled`, `baseUrl`, `groupLabel`, `proxyUrl`, `modelScope`, `customModels`, `monthlyRequestCap`, `monthlyTokenCap`, `createdAt`, `updatedAt`), `ownerUid == userId == request.auth.uid`, regex-validated `platform` (`^[a-zA-Z0-9_-]{1,64}$`), `baseUrl` (`== '' || matches('^https?://.*')`), and `proxyUrl` (`<= 2048`, `^$|^https?://.*|^socks(4|4a|5|5h)://.*`), bounded lengths (`keyValue <= 2048`, `label <= 200`, `modelScope <= 100`, `customModels <= 200`), Pillar 5 first-element array guards, non-negative integer caps, `createdAt == request.time`, `updatedAt == request.time`.
   - **Update**: Authorized owner only; `ownerUid`, `platform`, `baseUrl`, and `createdAt` are immutable. Only mutable key fields (`keyValue`, `label`, `enabled`, `groupLabel`, `proxyUrl`, `modelScope`, `customModels`, `monthlyRequestCap`, `monthlyTokenCap`) plus `updatedAt == request.time` may change.
   - **Delete**: Authorized owner only (`isSignedIn() && isOwner(userId) && isValidId(keyDocId)`).

3. `users/{userId}/conversations/{convDocId}` (`SavedConversation`)
   - **Get**: Authorized owner only (`isSignedIn() && isOwner(userId) && isValidId(convDocId) && (resource == null || existing().ownerUid == request.auth.uid)`).
   - **List**: Authorized owner only (`isSignedIn() && isOwner(userId) && existing().ownerUid == request.auth.uid`) — forces queries to filter on `ownerUid == request.auth.uid`.
   - **Create**: Authorized owner only, `isValidId(convDocId)`, static validation before parent `exists(/databases/$(database)/documents/users/$(userId))`, exact fields (`ownerUid`, `title`, `model`, `systemPrompt`, `surface`, `tutor`, `messages`, `createdAtMs`, `updatedAtMs`, `createdAt`, `updatedAt`), `surface in ['playground', 'school']`, `tutor in ['', 'mathgpt', 'physicsgpt', 'chemgpt']`, `messages.size() <= 500` with Pillar 5 first-element role/content/optional-field (`images`, `visionTranscription`, `isError`, `reasoning`, `meta`) guard, `title.size() <= 200`, `model.size() <= 200`, `systemPrompt.size() <= 32000`, `createdAt == request.time`, `updatedAt == request.time`.
   - **Update**: Authorized owner only; `ownerUid`, `createdAtMs`, `createdAt`, and (once present non-null) `surface` are immutable. Only `['title', 'model', 'systemPrompt', 'surface', 'tutor', 'messages', 'updatedAtMs', 'updatedAt']` may change (legacy docs missing `surface`/`tutor` or with `surface == null` can backfill `surface` once).
   - **Delete**: Authorized owner only (`isSignedIn() && isOwner(userId) && isValidId(convDocId)`).

4. `/test/connection` (Connectivity Probe) & Root Catch-All (`/{document=**}`)
   - `/test/connection` **Get**: Authorized owner only (`isSignedIn()`), **List, Create, Update, Delete**: Explicitly denied (`if false;`).
   - Root Catch-All **Read, Write**: Explicitly denied (`if false;`).

---

## Adversarial Test Cases ("The Dirty Dozen")

1. **Unauthenticated read of user profile or keys**:
   - Request: `GET /users/uidOwner/byokKeys/key1` with `auth = null`.
   - Expected: Denied (`isSignedIn()` fails).

2. **Unauthorized verified Google user access**:
   - Request: `GET` / `CREATE` `/users/uidOther` with `auth = { uid: 'uidOther', token: { email: 'otheruser@gmail.com', email_verified: true } }`.
   - Expected: Denied (`request.auth.token.email == "mymoneyinbank911@gmail.com"` fails).

3. **Email spoofing with unverified email token**:
   - Request: `CREATE /users/uidOwner` with `auth = { uid: 'uidOwner', token: { email: 'mymoneyinbank911@gmail.com', email_verified: false } }`.
   - Expected: Denied (`request.auth.token.email_verified == true` fails).

4. **User collection enumeration**:
   - Request: `LIST /users` as `mymoneyinbank911@gmail.com`.
   - Expected: Denied (`allow list: if false;` on `users/{userId}`).

5. **Unscoped `list` query omitting `ownerUid` filter**:
   - Request: `LIST /users/uidOwner/byokKeys` without `where('ownerUid', '==', uidOwner)`.
   - Expected: Denied (`allow list` evaluates `resource.data.ownerUid == request.auth.uid`).

6. **Ownership spoofing (`ownerUid` mismatch or wrong `userId` path)**:
   - Request: `CREATE /users/uidOwner/byokKeys/k1` as `uidOwner` with `ownerUid: 'uidOther'`, OR `GET /users/uidOther/byokKeys/k1`.
   - Expected: Denied (`isOwner(userId)` and `data.ownerUid == userId` fail).

7. **Orphaned subcollection write without parent `users/{userId}` document**:
   - Request: `CREATE /users/uidOwner/conversations/c1` when `/users/uidOwner` does not exist.
   - Expected: Denied (parent `exists(/databases/$(database)/documents/users/$(userId))` fails).

8. **Path traversal / invalid document ID**:
   - Request: `CREATE /users/uidOwner/byokKeys/bad.id$with` as `uidOwner`.
   - Expected: Denied (`isValidId` regex `^[a-zA-Z0-9_-]{1,128}$` fails).

9. **Timestamp forgery / backdating**:
   - Request: `CREATE /users/uidOwner/conversations/c1` with `createdAt: <past timestamp != request.time>`.
   - Expected: Denied (`createdAt == request.time` fails).

10. **Immutable field tampering or ghost field injection ("Shadow Update")**:
    - Request: `UPDATE /users/uidOwner/byokKeys/k1` changing `ownerUid`, `platform`, `baseUrl`, or injecting `isAdmin: true`.
    - Expected: Denied (`affectedKeys().hasOnly([...])` and `hasOnly([...])` fail).

11. **Array type poisoning / oversized list / invalid `baseUrl` scheme**:
    - Request: `CREATE /users/uidOwner/byokKeys/k1` with `modelScope: [12345]`, `baseUrl: 'javascript:alert(1)'`, or `messages` with `role: 'system'` / > 500 items.
    - Expected: Denied (Pillar 5 element guards, `baseUrl` regex, and `.size()` caps fail).

12. **Undeclared collection access or unauthenticated probe (e.g., `/admin/config`, `WRITE /test/connection`, `GET /test/connection` as `auth = null`)**:
    - Request: `GET` or `WRITE /admin/config`, `WRITE /test/connection` as `mymoneyinbank911@gmail.com`, or `GET /test/connection` unauthenticated.
    - Expected: Denied (`match /test/connection` denies all writes and requires `isSignedIn()`, and catch-all `match /{document=**} { allow read, write: if false; }`).

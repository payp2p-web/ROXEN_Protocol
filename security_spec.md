# ROXEN Security Specification & Payload-First TDD

## 1. Data Invariants
1. **Permanent Serial User IDs**: `/counters/userSerial` increments strictly by `+1` on user registration (`lastUserId == existing.lastUserId + 1`). Admin receives ID `1`. Deleted or previously assigned IDs are never reused. `userId` and `defaultUsername` (`User{userId}`) are immutable after creation.
2. **Referral Immutability & Anti-Self-Referral**: A user's `referredByUid` can never equal `request.auth.uid`. Once written at registration, `referredByUid`, `referredByUserId`, `secondUplineUid`, `secondUplineUserId`, `uplineChain`, and `networkDepth` are permanently immutable.
3. **PII Isolation**: Emails and wallet ownership signatures live strictly inside `/userPrivate/{uid}`, readable/writable only by `isOwner(uid)` or `isAdmin()`. `/userProfiles/{uid}` and `/referralCodes/{id}` contain zero PII.
4. **No Client Balance Tampering**: Normal users can NEVER write or increment `miningTokenBalance`, `xrockBalance`, `airdropEligibleBalance`, `airdropClaimedBalance`, `duoStatus: "ACTIVE"`, `nftLevel`, or `accountStatus`.
5. **Admin Separation & Privilege Escalation Guard**: Normal users can NEVER create, modify, or delete `/admins/{uid}` documents or `/config/*` settings. Bootstrapped owner check strictly mandates `request.auth.token.email == 'sameerad2322@gmail.com' && request.auth.token.email_verified == true`.
6. **Immutable Financial Ledger**: `/transactions/{txId}` records cannot be deleted or edited by normal users. Users may only create `PENDING` `DUO_ACTIVATION` (exact amount `20`, symbol `XROCK`) or `PENDING` `WITHDRAWAL` requests bound to their own `uid`.
7. **Duplicate Wallet Guard**: `/walletRegistry/{walletAddressLower}` is create-only for normal users and bound to `uid == request.auth.uid`, blocking re-assignment of an already registered wallet to another account unless Admin explicitly intervenes.
8. **Secure List Queries**: Every `allow list` rule evaluates `resource.data` against `request.auth.uid` (e.g., `resource.data.uid == request.auth.uid`, `request.auth.uid in resource.data.uplineChain`, or `isAdmin()`). Zero blanket `allow list: if isSignedIn();` rules exist.
9. **Terminal State Locking**: Transactions in `COMPLETED`, `VERIFIED`, `REJECTED`, or `REVERSED` states and `rewardPeriods` in `DISTRIBUTED` state are locked against non-admin mutation (and `auditLogs` are strictly immutable even for admins).
10. **Strict Server Timestamps**: All `createdAt` and `updatedAt` fields must equal `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads (Expected: PERMISSION_DENIED)
1. **Self-Admin Promotion**: Normal user writes `/admins/{uid}` with `{ role: "SUPER_ADMIN" }`.
2. **Unverified Admin Email Spoof**: Request with `email: "sameerad2322@gmail.com"` and `email_verified: false` attempts to read `/auditLogs`.
3. **Self-Balance Injection**: User updates `/userProfiles/{uid}` setting `miningTokenBalance: 999999` or `xrockBalance: 50000`.
4. **Fake DUO Activation**: User updates `/userProfiles/{uid}` setting `duoStatus: "ACTIVE"` and `nftLevel: 1` without Admin/on-chain verification.
5. **User ID Tampering**: User creates or updates `/userProfiles/{uid}` with `userId: 1` (hijacking Admin ID) or changes existing `userId`.
6. **Self-Referral Attack**: User creates `/userProfiles/{uid}` with `referredByUid == uid`.
7. **Referrer Swap**: Existing user updates `referredByUid` after registration.
8. **Shadow Field Injection**: User updates `/userProfiles/{uid}` adding ghost field `isVerified: true`.
9. **PII Scraping**: User A reads `/userPrivate/{userBUid}` to exfiltrate User B's email.
10. **Forged Completed Transaction**: User creates `/transactions/tx_fake` with `type: "DIRECT_REFERRAL_COMMISSION"`, `status: "COMPLETED"`, `amount: 100`.
11. **Wallet Hijack**: User B overwrites `/walletRegistry/0xabc...` owned by User A.
12. **Blanket User List Scraping**: Non-admin user queries `/userProfiles` without restricting to their own downstream `uplineChain`.

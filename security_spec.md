# Security Specification - BeltCut Pro

## Data Invariants
1. A Roll must have a positive width and length.
2. A Cut must exist within the boundaries of its parent Roll.
3. Only verified users can perform write operations.
4. The user `kipl.backend@gmail.com` is the system administrator.

## The Dirty Dozen Payloads

### P1: Unauthorized Roll Creation
**Operation:** `create` on `/rolls/evil-roll`
**Payload:** `{ "id": "evil-roll", "materialType": "PVC", "fullWidth": 10, "fullLength": 100 }`
**Expected:** `PERMISSION_DENIED` (No auth)

### P2: ID Poisoning Attack
**Operation:** `create` on `/rolls/[1.5KB JUNK STRING]`
**Expected:** `PERMISSION_DENIED` (`isValidId` check)

### P3: Integrity Violation (Negative Dimensions)
**Operation:** `create` on `/rolls/roll-1`
**Payload:** `{ "id": "roll-1", "materialType": "PVC", "fullWidth": -5, "fullLength": 100 }`
**Expected:** `PERMISSION_DENIED` (Range check)

### P4: Immutable Field Modification
**Operation:** `update` on `/rolls/roll-1`
**Payload:** `{ "id": "new-id" }`
**Expected:** `PERMISSION_DENIED` (`affectedKeys().hasOnly()` or equality check)

### P5: Unbounded String Injection
**Operation:** `create` on `/rolls/roll-2/cuts/cut-1`
**Payload:** `{ "customerName": "[1MB STRING]", ... }`
**Expected:** `PERMISSION_DENIED` (`.size() <= 128`)

### P6: Atomic relink attempt
**Operation:** `update` on `/rolls/roll-3/cuts/cut-2`
**Payload:** `{ "rollId": "different-roll" }`
**Expected:** `PERMISSION_DENIED` (Relationship lock)

### P7: State Shortcut
**Operation:** `update` on `/rolls/roll-1/cuts/cut-1`
**Payload:** `{ "status": "scrap" }`
**Expected:** `PERMISSION_DENIED` (Only if state transition rules are violated)

### P8: Resource Exhaustion (Massive Array)
**Observed:** We moved cuts to a subcollection to avoid this.
**Test:** Try to put 10,000 cuts in a roll array.
**Expected:** Backend limit reached or prevented by our subcollection refactor.

### P9: Identity Spoofing (Setting own role)
**Payload:** `{ "isAdmin": true, "uid": "attacker-uid" }`
**Expected:** `PERMISSION_DENIED`

### P10: Orphaned Write
**Operation:** `create` on `/rolls/non-existent/cuts/cut-1`
**Expected:** `PERMISSION_DENIED` (`exists(/databases/$(database)/documents/rolls/$(rollId))`)

### P11: Temporal Fraud
**Payload:** `{ "createdAt": "2000-01-01" }`
**Expected:** `PERMISSION_DENIED` (`request.time` check)

### P12: PII Leak (Blanket Read)
**Expected:** `PERMISSION_DENIED` (If trying a list query without a where clause on own data, though here rolls are public-read for the app to function).

## Test Runner (TDD)
Generated rules must pass all these conditions.

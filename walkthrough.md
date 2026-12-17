# Security Summary

**Reviewed Files**: 8
**Issues Resolved**: 5

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Weak Random Fallback | `src/utils/directTransferProtocol.ts` | 155 | `randomBytes()` fell back to `Math.random()` when Web Crypto was unavailable, weakening pairing codes, ephemeral keys, and AES-GCM IVs. | High | Fixed | Removed the `Math.random()` fallback so cryptographic operations fail closed when `crypto.getRandomValues` is missing. |
| Second-Device Session Hijack | `src/services/directShopTransferService.ts` | 300 | After an owner approved a receiving device, another device knowing the session ID could send `HELLO_RECEIVER` and obtain an accepted handshake. | High | Fixed | Locked `HELLO_RECEIVER` once `approvedReceiverId` is assigned, rejecting any second device immediately. |
| Unbounded Chunk Allocation | `src/utils/directTransferProtocol.ts` | 997 | `totalChunks` in incoming chunks was unchecked at the upper bound, allowing huge values to pass validation before assembly. | Medium | Fixed | Enforced integer validation and a strict `MAX_TRANSFER_CHUNKS` (`20,000`) ceiling in both `ResumableChunkAssembler` and `decryptAndAssembleChunks`. |
| Unsafe Restored Image URI | `src/utils/directTransferProtocol.ts` | 536 | Restored product `imageUrl` values from transferred bundles were preserved without scheme filtering. | Medium | Fixed | Added `sanitizeSafeImageUrl()` allowing only `https:`, `http:`, `/`, or `data:image/` paths while stripping unsafe schemes. |
| Multi-Shop & Cloud Account Leakage | `src/App.tsx` | 2472 | Receiving a shop directly while signed into Cloud or another local phone account kept stale Cloud UI or mismatched `ownerAccountId` active. | Medium | Fixed | Switched cleanly out of active Cloud display without altering Cloud Firestore, and linked `localAccount` only when `boutiqueId` matches. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Ephemeral Key Exchange & Mutual Proof | `src/utils/directTransferProtocol.ts` | Uses ECDH P-256 + 6-digit temporary pairing code bound to nonces, device IDs, and mutual proof verification with 3-attempt lockout. |
| Authenticated Chunk Encryption | `src/utils/directTransferProtocol.ts` | Encrypts each chunk individually using AES-256-GCM with session/index AAD binding and per-chunk SHA-256 verification. |
| Secret Stripping Before Export | `src/utils/directTransferProtocol.ts` | Zeroes `passwordHash`, `passwordSalt`, `ownerUid`, and `ownerAccountId` when creating a shop transfer envelope. |
| Android 14 Receiver Registration | `android/app/src/main/java/com/boutika/BoutikaDirectTransferPlugin.java` | Registers system Wi-Fi Direct broadcast receivers with `ContextCompat.RECEIVER_NOT_EXPORTED` and synchronizes socket teardown. |

## PoC Verification

### Blocking Second-Device Session Hijack After Approval

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Post-Approval Device Lock |
| Impact | High |
| Affected File | `src/services/directShopTransferService.ts:300` |
| Test Scenario | A second receiver device sends `HELLO_RECEIVER` with the valid session ID and pairing code after another device has already been approved by the sender. |

#### How It Was Fixed
`DirectTransferSenderController.handleIncomingMessage` now checks `this.approvedReceiverId !== null && msg.receiverDeviceId !== this.approvedReceiverId` before key derivation and rejects the second device.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Legitimate receiver completes pairing and sender calls `approveAndSendToReceiver()` (`src/services/directShopTransferService.ts:466`). | `approvedReceiverId` is locked to legitimate receiver ID. |
| 2 | Second receiver invokes `pairWithQrAndCode` sending `HELLO_RECEIVER` with the session ID (`src/services/directShopTransferService.ts:710`). | Handshake enters sender `handleIncomingMessage`. |
| 3 | Guard at `src/services/directShopTransferService.ts:300` checks `approvedReceiverId !== null && msg.receiverDeviceId !== this.approvedReceiverId`. | **Handled Safely** (`HELLO_ACK_SENDER` rejected with `unauthorized_device`). |

#### Conclusion
**Fix Verified** - Verified by automated test 13 in `src/services/__tests__/directShopTransfer.test.ts` and direct code trace.

### Sanitizing Unsafe Image URIs & Rejecting Oversized Chunk Counts

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unvalidated Transferred Payload Fields |
| Impact | Medium |
| Affected File | `src/utils/directTransferProtocol.ts:163` |
| Test Scenario | Incoming snapshot sets `product.imageUrl = "javascript:alert(1)"` and incoming chunk sets `totalChunks = MAX_TRANSFER_CHUNKS + 1`. |

#### How It Was Fixed
Added `MAX_TRANSFER_CHUNKS` integer validation on chunk reception and `sanitizeSafeImageUrl()` during snapshot restoration.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Malformed chunk arrives at `ResumableChunkAssembler.acceptChunk` (`src/utils/directTransferProtocol.ts:997`). | Rejected immediately before storing in map. |
| 2 | Snapshot passes to `envelopeToRestoredShopRecord` (`src/utils/directTransferProtocol.ts:539`). | `sanitizeSafeImageUrl` strips non-image/non-HTTP schemes to `""`. |

#### Conclusion
**Fix Verified** - Verified by automated test 14 in `src/services/__tests__/directShopTransfer.test.ts`.

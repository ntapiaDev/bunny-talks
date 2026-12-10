# Public API request — atomic initialization and explicit inspection of a local identity

Applications that persist a recovery attempt before installing a restored identity need a way to resume the same attempt after interruption. The current public SQLite store methods cannot distinguish a physically empty identity slot from every partial state. For example, when the key row exists but the registration ID is missing, `getIdentityKey` returns `null`, `hasIdentityKey` returns `false`, and `getLocalRegistrationId` returns `0`. `storeIdentityKey` atomically writes the two key pairs and registration ID, but overwrites an existing identity. A metadata CAS cannot make its condition cover an existing SDK identity row.

Could the public store API expose these two capabilities per identity type?

1. **Inspect the tuple.** Return an explicit absent, complete, or partial result from a consistent storage snapshot. Propagate read and validation failures distinctly. Absence means both the key row and registration ID are absent. A complete result contains the exact X25519 and Ed25519 pairs and registration ID.
2. **Initialize the tuple if absent.** Atomically check the underlying identity and registration ID and write all three components only when absent. Leave any complete or partial state intact, with a distinguishable result. Concurrent callers on the same backend file must admit at most one writer. After an uncertain commit result, a reopened store must support exact comparison through inspection.

This would keep the SDK-owned SQLite schema as the single source of truth and let the application keep its operation journal without storing another copy of the private keys. The same semantics on Node and Expo SQLite would let applications test partial states, concurrent writers, and interruptions before and after commit without using private SDK internals.

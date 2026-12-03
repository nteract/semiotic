import Publication

open Aeneas Aeneas.Std Result

namespace publication

private theorem room (x y : Usize) :
    (core.num.Usize.saturating_sub x y).val = x.val - y.val := by
  have h : x.bv.toNat < 2 ^ UScalarTy.Usize.numBits := x.bv.isLt
  simp only [core.num.Usize.saturating_sub, UScalar.saturating_sub, Nat.zero_max,
    UScalar.val, BitVec.toNat_ofNat, Nat.mod_eq_of_lt
      (by omega : x.bv.toNat - y.bv.toNat < 2 ^ UScalarTy.Usize.numBits)]

private theorem extend_bytes (v : alloc.vec.Vec U8) (chunk : Slice U8)
    (bounded : v.length + chunk.length ≤ Usize.max) :
    alloc.vec.Vec.extend_from_slice core.clone.CloneU8 v chunk ⦃ after => after.val = v.val ++ chunk.val ⦄ := by
  simp only [alloc.vec.Vec.extend_from_slice, dite_eq_left bounded]
  apply WP.spec_bind (List.clone_spec (l := chunk.val) (clone := core.clone.CloneU8.clone) (by intros; rfl))
  rintro ⟨bytes, _⟩ ⟨rfl, _⟩
  apply (WP.spec_ok _).mpr
  simp

/-- A write either appends every byte, in order, or rejects with the original vector.
This includes exact fits, empty chunks, and a limit equal to the largest usize. -/
theorem append_chunk_contract (v : alloc.vec.Vec U8) (chunk : Slice U8) (limit : Usize)
    (valid : v.val.length ≤ limit.val) :
    append_chunk v chunk limit ⦃ accepted after =>
      (accepted = true ↔ v.val.length + chunk.val.length ≤ limit.val) ∧
      after.val = (if v.val.length + chunk.val.length ≤ limit.val then v.val ++ chunk.val else v.val) ∧
      after.val.length ≤ limit.val ⦄ := by
  unfold append_chunk
  have comparison : (chunk.len > core.num.Usize.saturating_sub limit v.len) ↔
      limit.val < v.val.length + chunk.val.length := by
    change (core.num.Usize.saturating_sub limit v.len).val < chunk.len.val ↔ _
    simp [room]; omega
  simp only [lift, bind_ok, comparison]
  split
  next exceeds =>
    have full := Nat.not_le_of_lt exceeds
    simpa [full] using valid
  next available =>
    have fits := Nat.le_of_not_lt available
    have bounded : v.length + chunk.length ≤ Usize.max := le_trans fits (by scalar_tac)
    apply WP.spec_bind (extend_bytes v chunk bounded)
    intro after contents
    simp [fits, contents]

/-- Independent specification: a rejected write consumes no space, so callers may
retry with a smaller chunk. The concatenation order is the caller's order. -/
def retainedBytes (limit : Nat) : List U8 → List (Slice U8) → List U8
  | bytes, [] => bytes
  | bytes, c :: rest =>
    retainedBytes limit (if bytes.length + c.val.length ≤ limit then bytes ++ c.val else bytes) rest

def writeTrace (limit : Usize) : alloc.vec.Vec U8 → List (Slice U8) → Result (alloc.vec.Vec U8)
  | v, [] => ok v
  | v, c :: rest => do
    let (_, after) ← append_chunk v c limit
    writeTrace limit after rest

/-- Repeated calls to the actual writer produce precisely the admitted chunks
and stay within the budget for every finite history of chunks and retries. -/
theorem write_trace_contract (limit : Usize) (chunks : List (Slice U8)) (v : alloc.vec.Vec U8)
    (valid : v.val.length ≤ limit.val) :
    writeTrace limit v chunks ⦃ after =>
      after.val = retainedBytes limit.val v.val chunks ∧ after.val.length ≤ limit.val ⦄ := by
  induction chunks generalizing v with
  | nil => exact (WP.spec_ok _).mpr ⟨rfl, valid⟩
  | cons c rest ih =>
    simp only [writeTrace, retainedBytes]
    apply WP.spec_bind (append_chunk_contract v c limit valid)
    rintro ⟨_, after⟩ ⟨_, contents, bound⟩
    apply WP.spec_mono (ih after bound)
    intro final result
    exact ⟨result.1.trans (congrArg (fun bytes => retainedBytes limit.val bytes rest) contents), result.2⟩

/-- A successful staged callback publishes exactly its candidate and returns its report. -/
theorem publish_ok {S R E F : Type} (call : core.ops.function.FnOnce F (Option S) (core.result.Result (S × R) E))
    (current : Option S) (stage : F) (next : S) (report : R)
    (result : call.call_once stage current = ok (.Ok (next, report))) :
    publish call current stage = ok (.Ok report, some next) := by simp [publish, result]

/-- All reported preparation, validation, solver, or encoding errors preserve the old owner. -/
theorem publish_error {S R E F : Type} (call : core.ops.function.FnOnce F (Option S) (core.result.Result (S × R) E))
    (current : Option S) (stage : F) (error : E)
    (result : call.call_once stage current = ok (.Err error)) :
    publish call current stage = ok (.Err error, current) := by simp [publish, result]

/-- A Rust callback may inspect the current owner to prepare its next candidate. -/
abbrev Prepared (S R E : Type) := core.result.Result (S × R) E

def installedAfter (current : Option S) : Prepared S R E → Option S
  | .Ok (next, _) => some next
  | .Err _ => current

def publicationTrace {S R E F : Type} (call : core.ops.function.FnOnce F (Option S) (Prepared S R E)) :
    Option S → List F → Result (Option S)
  | current, [] => ok current
  | current, stage :: rest => do
    let (_, after) ← publish call current stage
    publicationTrace call after rest

/-- Starting from any owner, across arbitrarily interleaved failed and successful
operations, readers see the last successful candidate. An error never loses an
earlier success; a subsequent operation sees exactly the expected state.
The assumption concerns only callbacks that return an ordinary Rust Result. -/
theorem publication_trace_contract {S R E F : Type}
    (call : core.ops.function.FnOnce F (Option S) (Prepared S R E))
    (prepare : F → Option S → Prepared S R E)
    (returns : ∀ f state, call.call_once f state = ok (prepare f state))
    (stages : List F) (current : Option S) :
    publicationTrace call current stages =
      ok (stages.foldl (fun state stage => installedAfter state (prepare stage state)) current) := by
  induction stages generalizing current with
  | nil => rfl
  | cons f rest ih =>
    cases h : prepare f current with
    | Ok pair =>
      obtain ⟨next, report⟩ := pair
      simp [publicationTrace, publish_ok call current f next report ((returns f current).trans (by rw [h])),
        h, installedAfter, ih]
    | Err error =>
      simp [publicationTrace, publish_error call current f error ((returns f current).trans (by rw [h])),
        h, installedAfter, ih]

end publication

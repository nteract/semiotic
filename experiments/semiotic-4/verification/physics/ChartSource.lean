import Std

/-! Independent chart semantics for the integer PhysicsFrame projection profile. -/
namespace PhysicsChart

/-- The bridge obtains these fields from the native semantic row and its corresponding rendered body. -/
structure Row where
  id : String
  labels : List String
  values : List Int
  deriving DecidableEq, Repr

def column (i n : Nat) : List Int := [(8 + 304*i/n : Nat), (8 + 304*(i+1)/n : Nat)]
def categories (labels : List String) : List String := labels.eraseDups

structure Pile where
  id : String
  category : String
  value : Nat

/-- Use quotient and remainder directly, independently of Rust's ceiling-sized loop. -/
def chunks (v unit : Nat) : List Nat :=
  List.replicate (v / unit) unit ++ if v % unit = 0 then [] else [v % unit]

theorem chunks_conserve (v unit : Nat) : (chunks v unit).sum = v := by
  have split := Nat.mod_add_div v unit
  simp only [chunks, List.sum_append, List.sum_replicate_nat]
  split <;> rename_i remainder
  · simp [remainder, Nat.mul_comm] at *
    exact split
  · simp [Nat.mul_comm, Nat.add_comm] at *
    exact split

def pileRows (data : List Pile) (unit : Nat) : List Row :=
  let cats := categories (data.map Pile.category)
  data.flatMap fun d => (chunks d.value unit).zipIdx.map fun (amt, i) =>
    ⟨d.id ++ "-" ++ toString i, [d.id,d.category], [Int.ofNat amt] ++ column (cats.idxOf d.category) cats.length⟩

def bucket (offset width bins : Nat) : Nat := min (bins-1) (min width offset * bins / width)

theorem bucket_left (width bins : Nat) : bucket 0 width bins = 0 := by simp [bucket]

theorem bucket_right (offset width bins : Nat) (hw : 0 < width) (h : width ≤ offset) :
    bucket offset width bins = bins-1 := by
  simp [bucket, Nat.min_eq_left h, Nat.mul_div_cancel_left _ hw, Nat.min_eq_left (Nat.sub_le _ _)]

def binRows (data : List (String × Int)) (lo hi : Int) (n : Nat) : List Row :=
  data.map fun (id,v) =>
    let i := bucket (v-lo).toNat (hi-lo).toNat n
    ⟨id, [], [v,i] ++ column i n⟩

structure Event where
  id : String
  time : Nat
  watermark : Nat

def late (t watermark width : Nat) : Bool := decide ((t / width + 1) * width ≤ watermark)

theorem event_membership (t width : Nat) (hw : width > 0) :
    t / width * width ≤ t ∧ t < (t / width + 1) * width := by
  have base := Nat.div_mul_le_self t width
  have bound := Nat.mod_lt t hw
  have parts := Nat.mod_add_div t width
  rw [Nat.mul_comm width] at parts
  rw [Nat.add_mul, Nat.one_mul]
  omega

def eventRows (data : List Event) (width : Nat) : List Row :=
  let windows := data.map fun e => e.time / width
  let first := windows.min?.getD 0
  let n := windows.max?.getD 0 - first + 1
  data.map fun e =>
    let i := e.time / width
    let isLate := late e.time e.watermark width
    ⟨e.id, [], [Int.ofNat e.time, i, if isLate then 1 else 0] ++ column (if isLate then n else i-first) (n+1)⟩

structure Swarm where
  id : String
  group : String
  value : Int

def swarmRows (data : List Swarm) (lo hi : Int) : List Row :=
  data.map fun b =>
    let x := 20 + (b.value-lo)*280/(hi-lo)
    ⟨b.id, [b.group], [b.value, x, x, x]⟩

structure Stage where
  id : String
  stage : String
  work : Nat

def stageRows (data : List Stage) (stages : List String) : List Row :=
  data.map fun b => ⟨b.id,[b.stage],[Int.ofNat b.work] ++ column (stages.idxOf b.stage) stages.length⟩

structure Task where
  id : String
  lane : String
  done : Bool
  needs : List String

def taskDepth (tasks : List Task) : Nat → List Nat
  | 0 => tasks.map fun _ => 0
  | n+1 =>
    let before := taskDepth tasks n
    tasks.map fun t => t.needs.foldl (fun m name => max m (1 + (before[(tasks.map Task.id).idxOf name]?).getD 0)) 0

def chainRows (tasks : List Task) : List Row :=
  let depth := taskDepth tasks tasks.length
  let layers := (depth.max?.getD 0)+1
  tasks.zipIdx.map fun (t,i) =>
    let ready := t.needs.all fun s => ((tasks.find? (fun x => x.id == s)).map Task.done).getD false
    let label := if t.done then "done" else if ready then "ready" else "waiting"
    let d := depth[i]?.getD 0
    ⟨t.id,[t.lane,label] ++ t.needs,[Int.ofNat d] ++ column d layers⟩

def remaining (inventory removals : List String) : List String :=
  removals.foldl (fun active drop => (active.reverse.erase drop).reverse) inventory

def gatesRows (data : List (String × List String)) (removals : List String) : List Row :=
  data.map fun (id,inventory) =>
    let keep := remaining inventory removals
    ⟨id, keep, [Int.ofNat (75 - 8*keep.length)] ++ column (if keep.isEmpty then 0 else 1) 2⟩

structure Ingredient where
  id : String
  amount : Nat
  product : Bool
  deriving DecidableEq, Repr

structure Trade where
  product : String
  sources : List String
  loss : Nat

structure Ledger where
  active : List Ingredient
  loss : Nat
  deriving DecidableEq, Repr

def mass (inventory : List Ingredient) := (inventory.map Ingredient.amount).sum

theorem mass_split (items : List Ingredient) (used : Ingredient → Bool) :
    mass (items.filter used) + mass (items.filter fun x => !(used x)) = mass items := by
  induction items with
  | nil => simp [mass]
  | cons i rest ih =>
    cases h : used i <;> simp [mass,h] at * <;> omega

def combine (l : Ledger) (t : Trade) : Option Ledger := do
  let consume := fun (i : Ingredient) => t.sources.contains i.id
  let take := l.active.filter consume
  let keep := l.active.filter fun i => !(consume i)
  if t.sources.length < 2 || take.length != t.sources.length ||
      t.sources.eraseDups.length != t.sources.length || l.active.any (fun i => i.id == t.product) ||
      mass take < t.loss then none
  else some ⟨⟨t.product,mass take - t.loss,true⟩ :: keep, l.loss + t.loss⟩

theorem combine_conserves (before after : Ledger) (t : Trade) (h : combine before t = some after) :
    mass after.active + after.loss = mass before.active + before.loss := by
  simp only [combine] at h
  split at h
  · contradiction
  · have enough : ¬ mass (before.active.filter (fun i => t.sources.contains i.id)) < t.loss := by
      rename_i pass
      simp only [Bool.or_eq_true, decide_eq_true_eq] at pass
      intro bad
      apply pass
      exact Or.inr bad
    have total := mass_split before.active (fun i => t.sources.contains i.id)
    cases h
    simp only [mass, List.map_cons, List.sum_cons] at *
    omega

def ledger (data : List Ingredient) (trades : List Trade) := trades.foldlM combine (Ledger.mk data 0)

theorem sequence_conserves (trades : List Trade) (before after : Ledger)
    (executed : trades.foldlM combine before = some after) :
    mass after.active + after.loss = mass before.active + before.loss := by
  induction trades generalizing before with
  | nil => simpa using Option.some.inj executed.symm ▸ rfl
  | cons t ts ih =>
    cases h : combine before t with
    | none => simp [List.foldlM_cons, h] at executed
    | some next =>
      simp [List.foldlM_cons, h] at executed
      exact (ih next executed).trans (combine_conserves before next t h)

def crucibleRows (l : Ledger) : List Row :=
  l.active.map fun item =>
    ⟨item.id, [], [Int.ofNat item.amount, if item.product then 1 else 0,l.loss] ++ column (if item.product then 1 else 0) 2⟩

structure Route where
  id : String
  source : String
  target : String
  value : Nat

def packets (v unit : Nat) : Nat := if v=0 then 0 else max 1 ((2*v+unit)/(2*unit))

structure Pin where
  id : String
  x : Int
  y : Int
  deriving Inhabited

def packetRows (data : List Route) (nodes : List Pin) (unit : Nat) : List Row :=
  let node := fun name => (nodes.find? fun pin => pin.id == name).getD default
  data.flatMap fun e =>
    let n := packets e.value unit
    let a := node e.source
    let b := node e.target
    let dx := b.x-a.x
    let dy := b.y-a.y
    let distance := dx.natAbs + dy.natAbs
    (List.range n).map fun i =>
      let offset := ((distance * (2*i+1) / (2*n) : Nat) : Int)
      ⟨e.id ++ "-packet-" ++ toString i,[e.id,e.source,e.target],
      [e.value,n,a.x + offset*dx.sign, a.y + offset*dy.sign]⟩

def circuitRows (modules : List (String × Option Nat)) : List Row := modules.zipIdx.map fun ((id,q),i) =>
  let gauge : Nat := match q with | some v => 5 + ((List.range 10).filter (fun i => (i+1)*(i+1) ≤ v)).length | none => 4
  ⟨id,[],[(q.map Int.ofNat).getD (-1), gauge,1] ++ column i modules.length⟩

end PhysicsChart

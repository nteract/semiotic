import Mathlib.Algebra.Order.Field.Rat
import Mathlib.Tactic.Linarith
import Mathlib.Tactic.Ring

/-! Process Sankey profiles use affine ribbon sides and axis-aligned activity
bands. The time domain and the serialized SVG coordinate domain are each
scored exactly as rationals by the same geometric specification. -/
namespace ProcessClearance

structure Transfer where
  source : Nat
  target : Nat
  start : Nat
  finish : Nat
  amount : Nat
  deriving Repr

structure Band where
  id : Nat
  left : ℚ
  right : ℚ
  top : ℚ
  bottom : ℚ
  deriving Repr

structure Ribbon where
  source : Nat
  target : Nat
  left : ℚ
  right : ℚ
  topL : ℚ
  bottomL : ℚ
  topR : ℚ
  bottomR : ℚ
  deriving Repr

def atX (e : Ribbon) (a b x : ℚ) : ℚ :=
  a + (b-a) * ((x-e.left)/(e.right-e.left))

def center (e : Ribbon) (x : ℚ) : ℚ :=
  atX e ((e.topL+e.bottomL)/2) ((e.topR+e.bottomR)/2) x

def crosses (e f : Ribbon) : Bool :=
  let l := max e.left f.left
  let r := min e.right f.right
  let a := center e l - center f l
  let b := center e r - center f r
  decide (e.source ≠ f.source ∧ e.source ≠ f.target ∧ e.target ≠ f.source ∧ e.target ≠ f.target ∧
    l < r ∧ ((a < 0 ∧ 0 < b) ∨ (b < 0 ∧ 0 < a)))

def covers (e : Ribbon) (band : Band) : Bool :=
  let l := max e.left band.left
  let r := min e.right band.right
  let highest := min (atX e e.topL e.topR l) (atX e e.topL e.topR r)
  let lowest := max (atX e e.bottomL e.bottomR l) (atX e e.bottomL e.bottomR r)
  decide (e.source ≠ band.id ∧ e.target ≠ band.id ∧ l < r ∧ highest < band.bottom ∧ band.top < lowest)

def pairCrossings : List Ribbon → Nat
  | [] => 0
  | e :: others => others.countP (crosses e) + pairCrossings others

def score (ribbons : List Ribbon) (bands : List Band) : Nat × Nat :=
  (pairCrossings ribbons, (ribbons.map (fun e => bands.countP (covers e))).sum)

/-- Strict opposite endpoint signs imply an actual centerline meeting in
the open interval. The parameter is relative to the common time extent. -/
theorem sign_change_meets (a b : ℚ) (ha : a < 0) (hb : 0 < b) :
    ∃ s : ℚ, 0 < s ∧ s < 1 ∧ (1-s)*a + s*b = 0 := by
  have hd : 0 < b-a := by linarith
  refine ⟨(-a)/(b-a), div_pos (neg_pos.mpr ha) hd, (div_lt_one₀ hd).mpr (by linarith), ?_⟩
  have cancels := div_mul_cancel₀ (-a) (ne_of_gt hd)
  nlinarith only [cancels]

/-- A straight ribbon boundary reaches its extreme heights at the two
ends of the tested interval. This justifies the clipping height bounds. -/
theorem affine_bounds (a b s : ℚ) (h₀ : 0 ≤ s) (h₁ : s ≤ 1) :
    min a b ≤ (1-s)*a + s*b ∧ (1-s)*a + s*b ≤ max a b := by
  have hp : 0 ≤ 1-s := by linarith
  constructor
  · calc
      min a b = (1-s)*(min a b) + s*(min a b) := by ring
      _ ≤ _ := add_le_add (mul_le_mul_of_nonneg_left (min_le_left _ _) hp)
        (mul_le_mul_of_nonneg_left (min_le_right _ _) h₀)
  · calc
      _ ≤ (1-s)*(max a b) + s*(max a b) := add_le_add
        (mul_le_mul_of_nonneg_left (le_max_left _ _) hp) (mul_le_mul_of_nonneg_left (le_max_right _ _) h₀)
      _ = _ := by ring


private theorem interpolates (a b low high : ℚ) (hab : a < b) (alo : a < high)
    (lhi : low < high) (hib : low < b) :
    ∃ s : ℚ, 0 < s ∧ s < 1 ∧ low < (1-s)*a+s*b ∧ (1-s)*a+s*b < high := by
  let l := max a low
  let h := min b high
  have nonempty : l < h := max_lt (lt_min hab alo) (lt_min hib lhi)
  let z := (l+h)/2
  have zl : l < z := by dsimp [z]; linarith
  have zh : z < h := by dsimp [z]; linarith
  have az : a < z := (le_max_left _ _).trans_lt zl
  have zb : z < b := zh.trans_le (min_le_left _ _)
  have lz : low < z := (le_max_right _ _).trans_lt zl
  have zhi : z < high := zh.trans_le (min_le_right _ _)
  have den : 0 < b-a := by linarith
  let s := (z-a)/(b-a)
  have positive : 0 < s := div_pos (by linarith) den
  have small : s < 1 := (div_lt_one₀ den).mpr (by linarith)
  have cancel : s*(b-a) = z-a := div_mul_cancel₀ (z-a) (ne_of_gt den)
  have atZ : (1-s)*a+s*b=z := by nlinarith only [cancel]
  exact ⟨s,positive,small,atZ ▸ lz, atZ ▸ zhi⟩

theorem entersOpenBand (a b low high : ℚ) (realBand : low < high) :
    min a b < high ∧ low < max a b ↔
    ∃ s : ℚ, 0 < s ∧ s < 1 ∧ low < (1-s)*a+s*b ∧ (1-s)*a+s*b < high := by
  constructor
  · intro h
    rcases lt_trichotomy a b with forward | equal | reverse
    · rw [min_eq_left forward.le, max_eq_right forward.le] at h
      exact interpolates a b low high forward h.1 realBand h.2
    · subst b
      simp only [min_self, max_self] at h
      refine ⟨1/2, by decide +kernel, by decide +kernel, ?_, ?_⟩ <;> linarith
    · rw [min_eq_right reverse.le, max_eq_left reverse.le] at h
      obtain ⟨s,h₀,h₁,hl,hh⟩ := interpolates b a low high reverse h.1 realBand h.2
      refine ⟨1-s, by linarith, by linarith, ?_, ?_⟩ <;> nlinarith only [hl,hh]
  · rintro ⟨s,h₀,h₁,lo,hi⟩
    have bounds := affine_bounds a b s h₀.le h₁.le
    exact ⟨bounds.1.trans_lt hi,lo.trans_le bounds.2⟩


/-- A constant-width ribbon covers an open activity band somewhere in the
interior of a nonempty common time interval exactly when the extremal height
tests succeed. Contact only along the rim contributes zero. -/
theorem ribbon_meets_band_iff (a b half top bottom : ℚ) (hb : top < bottom) (hw : 0 ≤ half) :
    min a b - half < bottom ∧ top < max a b + half ↔
    ∃ s : ℚ, 0 < s ∧ s < 1 ∧ (1-s)*a+s*b-half < bottom ∧ top < (1-s)*a+s*b+half := by
  have interval := entersOpenBand a b (top-half) (bottom+half) (by linarith)
  constructor
  · rintro ⟨l,r⟩
    obtain ⟨s,s₀,s₁,inL,inR⟩ := interval.mp ⟨by linarith,by linarith⟩
    exact ⟨s,s₀,s₁,by linarith,by linarith⟩
  · rintro ⟨s,s₀,s₁,l,r⟩
    obtain ⟨a',b'⟩ := interval.mpr ⟨s,s₀,s₁,by linarith,by linarith⟩
    exact ⟨by linarith,by linarith⟩

def timeScore (row : List Nat) (edges : List Transfer) : Nat × Nat := Id.run do
  let height := fun i : Nat => (56 : ℚ) * row[i]?.getD 0
  let biggest := (edges.map Transfer.amount).max?.getD 1
  let ribbons := edges.map fun e =>
    let half : ℚ := 7 * e.amount / biggest
    let y₁ := height e.source
    let y₂ := height e.target
    (⟨e.source, e.target, e.start, e.finish, y₁-half, y₁+half, y₂-half, y₂+half⟩ : Ribbon)
  let bands := (List.range row.length).map fun i =>
    let incident := edges.filter (fun e => e.source == i || e.target == i)
    let times := if incident.isEmpty then edges else incident
    (⟨i, (times.map Transfer.start).min?.getD 0, (times.map Transfer.finish).max?.getD 1,
      height i - 7, height i + 7⟩ : Band)
  return score ribbons bands

end ProcessClearance

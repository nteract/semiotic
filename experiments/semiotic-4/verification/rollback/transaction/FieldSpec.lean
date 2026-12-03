import Fields

open Aeneas.Std Result fields fields.stream_state

namespace StreamFields

variable {S H I W HJ IJ WJ : Type}
variable (copy : core.marker.Copy S)
variable (held : Journaled H HJ) (ids : Journaled I IJ) (windows : Journaled W WJ)

theorem checkpoint_fields (before : StreamState S H I W) (h : HJ) (i : IJ) (w : WJ)
    (hh : held.begin before.held = ok h) (hi : ids.begin before.held_ids = ok i)
    (hw : windows.begin before.windows = ok w) :
    StreamState.checkpoint copy held ids windows before = ok ⟨before.scalars, h, i, w⟩ := by
  simp [StreamState.checkpoint, journal_core.checkpoint, hh, hi, hw]

/-- The shipping restore uses the matching journal for each field, including
the independent held-ID index, and reinstates the entire scalar checkpoint. -/
theorem restore_fields (s : StreamState S H I W) (j : StreamState S HJ IJ WJ)
    (h : H) (i : I) (w : W)
    (hh : held.rewind s.held j.held = ok h) (hi : ids.rewind s.held_ids j.held_ids = ok i)
    (hw : windows.rewind s.windows j.windows = ok w) :
    StreamState.restore copy held ids windows s j = ok ⟨j.scalars, h, i, w⟩ := by
  simp [StreamState.restore, journal_core.rewind, hh, hi, hw]

def view {A B C : Type} (h : H → A) (i : I → B) (w : W → C)
    (s : StreamState S H I W) : S × A × B × C :=
  (s.scalars, h s.held, i s.held_ids, w s.windows)

/-- Collection observations may be entire functions from keys to optional values.
A correct restore of each sparse table implies equality of all stream observations. -/
theorem restore_observations {A B C : Type} (hv : H → A) (iv : I → B) (wv : W → C)
    (before candidate : StreamState S H I W) (j : StreamState S HJ IJ WJ)
    (hs : j.scalars = before.scalars)
    (hh : ∃ h, held.rewind candidate.held j.held = ok h ∧ hv h = hv before.held)
    (hi : ∃ i, ids.rewind candidate.held_ids j.held_ids = ok i ∧ iv i = iv before.held_ids)
    (hw : ∃ w, windows.rewind candidate.windows j.windows = ok w ∧ wv w = wv before.windows) :
    ∃ restored, StreamState.restore copy held ids windows candidate j = ok restored ∧
      view hv iv wv restored = view hv iv wv before := by
  obtain ⟨h, eh, vh⟩ := hh
  obtain ⟨i, ei, vi⟩ := hi
  obtain ⟨w, ew, vw⟩ := hw
  exact ⟨_, restore_fields copy held ids windows candidate j h i w eh ei ew, by simp [view, hs, vh, vi, vw]⟩

end StreamFields

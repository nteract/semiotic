import Attachment
import Lean.Data.Json

namespace ChartAttachment

open Lean

deriving instance ToJson for Phase
deriving instance ToJson for Event
deriving instance ToJson for Effect

def phases : List Phase := [.mounting, .waiting, .published, .reporting, .failed, .cancelled, .closed]
def events : List Event := [.arrive, .ready, .reject, .notify, .detach]

theorem all_rows (p : Phase) : p ∈ phases := by cases p <;> decide
theorem all_columns (e : Event) : e ∈ events := by cases e <;> decide
private def wireName [ToJson α] (value : α) : String :=
  match toJson value with
  | .str name => name
  | _ => ""

theorem distinct_wire_names :
    (phases.map wireName).Nodup ∧
    (events.map wireName).Nodup := by decide

private def row (p : Phase) : String :=
  let entries := events.filterMap fun e =>
    let r := step p e
    if r = ⟨p, []⟩ then none else
      let actions := toJson r.next :: r.effects.map toJson
      some ((toJson e).compress ++ ": [" ++ String.intercalate ", " (actions.map Json.compress) ++ "]")
  "  " ++ (toJson p).compress ++ ": {" ++ String.intercalate ", " entries ++ "}"

def table : String :=
  "const initialPhase = " ++ (toJson initial.1).compress ++ "\nconst transitions = {\n"
  ++ String.intercalate ",\n" (phases.map row) ++ "\n}"

end ChartAttachment

def main : IO Unit := IO.println ChartAttachment.table

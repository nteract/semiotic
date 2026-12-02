import vocabulary from "../../../experiments/semiotic-4/contracts/frame-vocabulary.json"
import profiles from "../../../experiments/semiotic-4/target/docs-assets/chart-frames.json"

export const { frames, facts } = vocabulary
export const chartFrameMembership = Object.fromEntries(
  Object.entries(profiles).map(([path, profile]) => [path, profile.matches]),
)
export const chartFrameReadings = Object.fromEntries(
  Object.entries(profiles).map(([path, profile]) => [path, profile.reading]),
)

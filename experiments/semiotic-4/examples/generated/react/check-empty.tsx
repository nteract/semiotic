import { GeneratedChart } from "./empty/GeneratedChart"
import { populatedScatter } from "./updated"
import populated from "./scatter/fallback.json"

export const populatedAfterEmpty = <GeneratedChart request={populatedScatter} fallback={populated} />

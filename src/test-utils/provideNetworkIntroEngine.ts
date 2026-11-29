import { networkIntros } from "../components/stream/networkIntroEngine"
import { networkIntroEngine } from "../components/stream/networkIntro"

// The network intro engine loads on demand in the browser; tests that
// exercise intros synchronously install it up front.
networkIntros.provide(networkIntroEngine)

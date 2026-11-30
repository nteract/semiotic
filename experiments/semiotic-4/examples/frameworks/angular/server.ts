import { mergeApplicationConfig } from "@angular/core"
import { bootstrapApplication, type BootstrapContext } from "@angular/platform-browser"
import { provideServerRendering, RenderMode, withRoutes } from "@angular/ssr"
import { App, appConfig } from "./app"

const serverConfig = { providers: [provideServerRendering(withRoutes([{ path: "**", renderMode: RenderMode.Prerender }]))] }
export default (context: BootstrapContext) => bootstrapApplication(App, mergeApplicationConfig(appConfig, serverConfig), context)

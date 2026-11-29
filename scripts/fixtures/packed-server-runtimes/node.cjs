const verifyRender = require("./render.cjs")
verifyRender(require("semiotic/server"))
require("./bounded.cjs")(require("semiotic/server/node")).then(() => {
  console.log(require.resolve("semiotic/server"))
}).catch((error) => {
  console.error(error)
  process.exitCode = 1
})

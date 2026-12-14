# Semiotic native MCP preview

The Linux x86-64 image runs the developer-profile Semiotic MCP HTTP server with the version-matched Rust static, scatter and network executables. A current source build supports `renderChart` with explicit `nativeSource` inputs for line, bar, scatter, connected scatter, histogram, heatmap, waterfall and eight network and hierarchy charts. Use `component: "auto"` with `nativeIntent` for field binding and exact table fallback. Chart outputs include SVG or PNG, mark evidence and a navigable scene. Older release images support a subset. The server shares native workers across calls. JavaScript postprocessing and optional PNG conversion retain their per-operation process isolation.

## Run a preview

Set `sha` to the full source commit from a `semiotic4-preview-<sha>` GitHub prerelease. The release includes an image archive as well as native platform downloads. Use either the SHA-tagged GHCR image or the downloaded archive. A first-time GHCR package may need organization approval for public pulls. The public release assets can be verified and loaded locally.

```sh
image="ghcr.io/nteract/semiotic-native-mcp:$sha"
docker pull "$image"
# Or download the release archive and its manifest in the same directory.
gh release download "semiotic4-preview-$sha" --repo nteract/semiotic \
  --pattern 'semiotic4-mcp-linux-amd64.tar.gz' --pattern SHA256SUMS
grep '  semiotic4-mcp-linux-amd64.tar.gz$' SHA256SUMS | shasum -a 256 -c -
docker load -i semiotic4-mcp-linux-amd64.tar.gz
```

```sh
docker run --rm --read-only --cap-drop=ALL --security-opt=no-new-privileges \
  --memory=768m --pids-limit=96 -p 127.0.0.1:8080:8080 "$image"
```

Connect your client to `http://127.0.0.1:8080/mcp`. From a checkout with Node 22, `node deploy/v4-native/smoke.mjs http://127.0.0.1:8080` verifies health, MCP initialization, tool discovery, native rendering on all three engines, hierarchy citations, field binding, omission evidence and a cited answer over HTTP. Deployment operators can configure the MCP server's bearer token using `MCP_AUTH_TOKEN` and set their own admission, host and origin policy before exposing a network endpoint.

## Build from source

```sh
sha=$(git rev-parse HEAD)
image="ghcr.io/nteract/semiotic-native-mcp:$sha"
docker build -f deploy/v4-native/Dockerfile --build-arg "SEMIOTIC_GIT_SHA=$sha" -t "$image" .
docker image inspect --format '{{.Os}}/{{.Architecture}} {{.Size}} bytes' "$image"
```

The final image runs as the unprivileged `node` user and contains the production MCP dependencies. A source build needs network access to obtain the base images and locked build dependencies and sufficient memory to emit TypeScript declarations. The local Linux ARM64 build reported 115,761,684 bytes from Docker image inspection. Its gzip level-1 Docker archive measured 115,067,973 bytes (109.7 MiB). CI builds Linux x86-64, exercises the default container command, and records that build’s compressed size and image ID in its run summary. On an ARM Linux engine a local source build targets ARM64.

The protected v4 integration branch publishes an image under its full commit SHA after the HTTP check succeeds. Its registry job records the digest-qualified pull reference in the run summary. Pull requests run the image check with read-only repository permissions. CI stores a checksummed `docker save` archive named `semiotic4-mcp-linux-amd64.tar.gz` as the `semiotic4-mcp-linux-amd64` workflow artifact; the preview release consolidates that archive and the platform downloads under one SHA. Hosted endpoint rollout remains an operator action. [Native chart sources, SDK and offline embeds](../../experiments/semiotic-4/contracts/native-delivery.md)

Use `nativeAnswer` to ask a typed question about the supplied native source. Set `nativeView` to `"answer-chart"` to return a rendered answer with the original row citations in structured content. [Request and response examples](../../experiments/semiotic-4/contracts/chart-communication.md)

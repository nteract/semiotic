use std::{
    env, fs,
    path::{Path, PathBuf},
    process::{Command, ExitCode},
};

type TaskResult = Result<(), String>;
const HELP: &str = "Usage: pnpm task <test | wasm | browser | fast | dist | stage-preview SHA DIR | list | check NAME | build NAME | pack NAME> [args...]";
const SCATTER_PACKAGE: &str = "target/semiotic-experiment-scatter-host-0.0.0-experiment.tgz";
const SCATTER_CLI: &str = "target/debug/semiotic4-scatter";
const STATIC_PACKAGE: &str = "target/semiotic-experiment-static-host-0.0.0-experiment.tgz";
const COMMUNICATION_PACKAGE: &str = "target/semiotic-experiment-communication-0.0.0-experiment.tgz";
const FEEDS_PACKAGE: &str = "target/semiotic-experiment-chart-feeds-0.0.0-experiment.tgz";
const SNAPSHOT_PACKAGE: &str = "target/semiotic-experiment-snapshot-0.0.0-experiment.tgz";

fn run(command: &str, args: &[&str]) -> TaskResult {
    eprintln!("> {command} {}", args.join(" "));
    let status = Command::new(command)
        .args(args)
        .status()
        .map_err(|e| format!("{command}: {e}"))?;
    if status.success() {
        Ok(())
    } else {
        Err(format!("{command} exited with {status}"))
    }
}

fn scripts(kind: &str) -> Result<Vec<(String, PathBuf)>, String> {
    let prefix = format!("{kind}-");
    let mut tasks = Vec::new();
    for entry in fs::read_dir("scripts").map_err(|e| e.to_string())? {
        let path = entry.map_err(|e| e.to_string())?.path();
        if !matches!(
            path.extension().and_then(|x| x.to_str()),
            Some("mjs" | "mts")
        ) {
            continue;
        }
        if let Some(name) = path
            .file_stem()
            .and_then(|x| x.to_str())
            .and_then(|s| s.strip_prefix(&prefix))
        {
            tasks.push((name.to_string(), path));
        }
    }
    tasks.sort();
    Ok(tasks)
}

fn test() -> TaskResult {
    run("cargo", &["fmt", "--all", "--check"])?;
    for scope in [
        &["--workspace", "--exclude", "semiotic-retention"][..],
        &["-p", "semiotic-retention"][..],
    ] {
        let mut args = vec!["clippy"];
        args.extend_from_slice(scope);
        args.extend_from_slice(&[
            "--all-targets",
            "--all-features",
            "--locked",
            "--",
            // Check each selected crate once. Otherwise Clippy also lints
            // retention as a dependency before its scoped invocation below.
            "--no-deps",
            "-D",
            "clippy::correctness",
            "-D",
            "clippy::suspicious",
        ]);
        if scope[0] == "-p" {
            // The extracted Lean model covers Vec::resize. The lab binds the
            // retention source byte-for-byte, including this zero-length call.
            args.extend_from_slice(&["-A", "clippy::vec_resize_to_zero"]);
        }
        run("cargo", &args)?;
    }
    run(
        "cargo",
        &["test", "--workspace", "--all-features", "--locked"],
    )?;
    run("corepack", &["pnpm", "test"])
}

fn wasm() -> TaskResult {
    run(
        "cargo",
        &[
            "build",
            "--locked",
            "-p",
            "semiotic4-scatter",
            "-p",
            "semiotic4-static",
            "-p",
            "semiotic4-network",
        ],
    )?;
    for package in [
        "packages/browser",
        "packages/static-host",
        "packages/communication",
        "packages/snapshot",
    ] {
        run("npm", &["--prefix", package, "run", "build"])?;
    }
    run("node", &["scripts/check-wasm-parity.mjs", SCATTER_CLI])?;
    run("node", &["scripts/check-static-parity.mjs"])?;
    run("node", &["scripts/build-stream-primitives.mjs"])?;
    run("node", &["scripts/build-chart-feeds.mjs"])?;
    run("node", &["scripts/check-communication-owners.mjs"])?;
    run(
        "node",
        &[
            "--test",
            "packages/stream-primitives/primitives.test.mjs",
            "packages/static-host/interaction.test.mjs",
            "packages/host-core/test/core.test.mjs",
            "packages/host-core/test/dom.test.mjs",
            "packages/host-core/test/marks.test.mjs",
        ],
    )?;
    for package in [
        "./packages/host-core",
        "./packages/browser",
        "./packages/static-host",
        "./packages/communication",
        "./packages/layout-feed",
        "./packages/snapshot",
    ] {
        run("npm", &["pack", package, "--pack-destination", "target"])?;
    }
    Ok(())
}

fn browser() -> TaskResult {
    run(
        "node",
        &[
            "scripts/check-browser-host.mjs",
            SCATTER_PACKAGE,
            SCATTER_CLI,
            "--audit",
        ],
    )?;
    run(
        "node",
        &[
            "scripts/check-static-host.mjs",
            STATIC_PACKAGE,
            "target/debug/semiotic4-static",
            "--audit",
        ],
    )?;
    run(
        "node",
        &["scripts/check-connected-scatterplot.mjs", STATIC_PACKAGE],
    )?;
    run(
        "node",
        &[
            "scripts/check-chart-answers.mjs",
            STATIC_PACKAGE,
            COMMUNICATION_PACKAGE,
            SCATTER_PACKAGE,
            FEEDS_PACKAGE,
            SNAPSHOT_PACKAGE,
            SCATTER_CLI,
        ],
    )
}

fn distribution() -> TaskResult {
    run(
        "cargo",
        &[
            "build",
            "--locked",
            "--release",
            "-p",
            "semiotic4-static",
            "-p",
            "semiotic4-scatter",
            "-p",
            "semiotic4-network",
        ],
    )?;
    for package in [
        "packages/static-host",
        "packages/snapshot",
        "packages/stream-primitives",
        "packages/communication",
    ] {
        run("npm", &["--prefix", package, "run", "build"])?;
    }
    run(
        "node",
        &["tooling/package-native.mts", "target/native-delivery"],
    )?;
    run(
        "node",
        &[
            "tooling/check-native-delivery.mts",
            "target/native-delivery",
        ],
    )
}

fn main_task() -> TaskResult {
    let args: Vec<String> = env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    if !Path::new("scripts/check-wasm-parity.mjs").is_file() {
        return Err("Run the task runner from experiments/semiotic-4".into());
    }
    match args.as_slice() {
        ["test"] => test(),
        ["wasm"] => wasm(),
        ["browser"] => browser(),
        ["dist"] => distribution(),
        ["stage-preview", sha, dir] => run("node", &["tooling/stage-preview.mts", sha, dir]),
        ["fast"] => {
            test()?;
            wasm()?;
            browser()
        }
        ["list"] | ["--help"] | [] => {
            println!("{HELP}");
            for kind in ["build", "pack", "check"] {
                let names = scripts(kind)?
                    .into_iter()
                    .map(|(name, _)| name)
                    .collect::<Vec<_>>();
                println!("{kind}: {}", names.join(", "));
            }
            Ok(())
        }
        [kind @ ("build" | "pack" | "check"), name, rest @ ..] => {
            let (_, path) = scripts(kind)?
                .into_iter()
                .find(|(task, _)| task == name)
                .ok_or_else(|| format!("Unknown {kind} task: {name}"))?;
            let mut cmd = vec![path.to_str().ok_or("Invalid script path")?];
            cmd.extend_from_slice(rest);
            run("node", &cmd)
        }
        _ => Err(HELP.into()),
    }
}

fn main() -> ExitCode {
    match main_task() {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("{e}");
            ExitCode::FAILURE
        }
    }
}

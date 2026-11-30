# Sourced by retention and artifact projectors using the pinned translation tools.
: "${PROOF_TOOLS:?Set PROOF_TOOLS to the absolute directory containing the pinned charon and aeneas binaries}"
: "${PROOF_RUST:?Set PROOF_RUST to the absolute prefix of the matching Rust nightly}"

export PATH="$PROOF_RUST/bin:$PATH"
export CHARON_TOOLCHAIN_IS_IN_PATH=1
case "$(uname -s)" in
  Darwin) export DYLD_LIBRARY_PATH="$PROOF_RUST/lib${DYLD_LIBRARY_PATH:+:$DYLD_LIBRARY_PATH}" ;;
  Linux) export LD_LIBRARY_PATH="$PROOF_RUST/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}" ;;
esac

check_version() {
  if [ "$1" != "$2" ]; then
    printf 'Expected %s, found %s\n' "$2" "$1" >&2
    exit 1
  fi
}
check_version "$("$PROOF_TOOLS/charon" version)" '0.1.329 (d8d7ce8db0d39b017f79d139ecf838134e22c14e)'
check_version "$("$PROOF_TOOLS/aeneas" -version)" 'aeneas nightly-2026.11.29-b434e6e'
check_version "$(rustc -vV | sed -n 's/^commit-hash: //p')" '739adecd444342128b4ef32cbbd8352856cb1651'

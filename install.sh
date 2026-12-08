#!/usr/bin/env bash

set -Eeuo pipefail

PROJECT_NAME="iMessage AI Bridge"
DEFAULT_REPO_URL="https://github.com/Subakuin/imessage-bridge.git"
INSTALL_DIR="${IMESSAGE_BRIDGE_INSTALL_DIR:-$HOME/.imessage-ai-bridge}"
REPO_URL="${IMESSAGE_BRIDGE_REPO_URL:-$DEFAULT_REPO_URL}"
PROVIDER="${AI_PROVIDER:-ollama}"
WITH_BROWSER=0
HERMES_PROXY_DNS=0
SKIP_IMSG=0
BOOTSTRAP_BREW=1
DRY_RUN=0
SOURCE_DIR=""

info() {
  printf '\033[1;34m==>\033[0m %s\n' "$*"
}

success() {
  printf '\033[1;32m✓\033[0m %s\n' "$*"
}

warn() {
  printf '\033[1;33m!\033[0m %s\n' "$*" >&2
}

die() {
  printf '\033[1;31mError:\033[0m %s\n' "$*" >&2
  exit 1
}

print_command() {
  printf '  '
  printf '%q ' "$@"
  printf '\n'
}

run() {
  if [[ "$DRY_RUN" -eq 1 ]]; then
    print_command "$@"
  else
    "$@"
  fi
}

usage() {
  cat <<'EOF'
iMessage AI Bridge installer

Usage:
  ./install.sh [options]
  curl -fsSL <install.sh-url> | bash -s -- [options]

Options:
  --provider NAME       Initial provider (default: ollama)
  --with-browser       Install Chromium for local web search
  --hermes-proxy-dns   Allow Hermes behind 198.18/15 or 100.64/10 proxy DNS
  --skip-imsg          Do not install imsg with Homebrew
  --no-brew-bootstrap  Fail instead of installing Homebrew when it is missing
  --repo URL           Git repository used by curl/pipe installs
  --dir PATH           Install directory for curl/pipe installs
  --dry-run            Print planned commands without changing the system
  -h, --help           Show this help

Environment variables:
  IMESSAGE_BRIDGE_REPO_URL     Same as --repo
  IMESSAGE_BRIDGE_INSTALL_DIR  Same as --dir
  AI_PROVIDER                  Same as --provider
EOF
}

while [[ "$#" -gt 0 ]]; do
  case "$1" in
    --provider)
      [[ "$#" -ge 2 ]] || die "--provider requires a value"
      PROVIDER="$2"
      shift 2
      ;;
    --with-browser)
      WITH_BROWSER=1
      shift
      ;;
    --hermes-proxy-dns)
      HERMES_PROXY_DNS=1
      shift
      ;;
    --skip-imsg)
      SKIP_IMSG=1
      shift
      ;;
    --no-brew-bootstrap)
      BOOTSTRAP_BREW=0
      shift
      ;;
    --repo)
      [[ "$#" -ge 2 ]] || die "--repo requires a value"
      REPO_URL="$2"
      shift 2
      ;;
    --dir)
      [[ "$#" -ge 2 ]] || die "--dir requires a value"
      INSTALL_DIR="$2"
      shift 2
      ;;
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      die "unknown option: $1 (use --help)"
      ;;
  esac
done

case "$PROVIDER" in
  ollama|hermes|nvidia|openai|openai-compatible|qianfan) ;;
  *) die "unsupported provider: $PROVIDER" ;;
esac

[[ "$(uname -s)" == "Darwin" ]] || die "$PROJECT_NAME requires macOS"

macos_major="$(sw_vers -productVersion | cut -d. -f1)"
[[ "$macos_major" =~ ^[0-9]+$ ]] || die "unable to detect the macOS version"
[[ "$macos_major" -ge 14 ]] || die "$PROJECT_NAME requires macOS 14 or newer"

refresh_brew_path() {
  local brew_candidate
  for brew_candidate in /opt/homebrew/bin/brew /usr/local/bin/brew; do
    if [[ -x "$brew_candidate" ]]; then
      eval "$("$brew_candidate" shellenv)"
      return 0
    fi
  done
  return 1
}

ensure_brew() {
  if command -v brew >/dev/null 2>&1; then
    return 0
  fi

  if refresh_brew_path; then
    return 0
  fi

  [[ "$BOOTSTRAP_BREW" -eq 1 ]] || die \
    "Homebrew is required; install it from https://brew.sh/ or remove --no-brew-bootstrap"

  info "Installing Homebrew"
  if [[ "$DRY_RUN" -eq 1 ]]; then
    printf '  /bin/bash -c "$(curl -fsSL --proto '\''=https'\'' --tlsv1.2 https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"\n'
    return 0
  fi

  /bin/bash -c "$(curl -fsSL --proto '=https' --tlsv1.2 https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
  refresh_brew_path || die "Homebrew installed but its executable was not found"
}

ensure_git() {
  if command -v git >/dev/null 2>&1 && git --version >/dev/null 2>&1; then
    return 0
  fi
  ensure_brew
  info "Installing Git"
  run brew install git
}

resolve_source_dir() {
  local script_dir
  script_dir="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd || true)"

  if [[ -n "$script_dir" ]] && \
    [[ -f "$script_dir/package.json" ]] && \
    grep -Eq '"name"[[:space:]]*:[[:space:]]*"imessage-(ai-)?bridge"' \
      "$script_dir/package.json"; then
    SOURCE_DIR="$script_dir"
    return 0
  fi

  ensure_git

  if [[ -d "$INSTALL_DIR/.git" ]]; then
    info "Updating existing checkout at $INSTALL_DIR"
    run git -C "$INSTALL_DIR" pull --ff-only
  elif [[ -e "$INSTALL_DIR" ]]; then
    die "install directory already exists and is not a Git checkout: $INSTALL_DIR"
  else
    info "Cloning $REPO_URL"
    run git clone --depth 1 "$REPO_URL" "$INSTALL_DIR"
  fi
  SOURCE_DIR="$INSTALL_DIR"
}

node_is_supported() {
  local node_major node_minor
  command -v node >/dev/null 2>&1 || return 1
  node_major="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || true)"
  node_minor="$(node -p 'process.versions.node.split(".")[1]' 2>/dev/null || true)"
  [[ "$node_major" =~ ^[0-9]+$ && "$node_minor" =~ ^[0-9]+$ ]] || return 1
  [[ "$node_major" -gt 22 || ( "$node_major" -eq 22 && "$node_minor" -ge 5 ) ]]
}

ensure_node() {
  if node_is_supported && command -v npm >/dev/null 2>&1; then
    success "Node.js $(node --version) is available"
    return 0
  fi

  ensure_brew
  info "Installing Node.js 22.5+"
  run brew install node
  [[ "$DRY_RUN" -eq 1 ]] && return 0

  export PATH="$(brew --prefix node)/bin:$PATH"
  hash -r
  node_is_supported || die "Node.js 22.5+ was not found after installation"
  command -v npm >/dev/null 2>&1 || die "npm was not found after Node.js installation"
}

ensure_imsg() {
  [[ "$SKIP_IMSG" -eq 0 ]] || {
    warn "Skipping imsg installation"
    return 0
  }

  if command -v imsg >/dev/null 2>&1; then
    success "imsg $(imsg --version 2>/dev/null || printf 'is available')"
    return 0
  fi

  ensure_brew
  info "Installing imsg"
  run brew install steipete/tap/imsg
}

install_private_file() {
  local source_path="$1"
  local target_path="$2"

  if [[ -e "$target_path" ]]; then
    success "Keeping existing private config: ${target_path#$SOURCE_DIR/}"
    return 0
  fi

  info "Creating ${target_path#$SOURCE_DIR/}"
  run cp "$source_path" "$target_path"
  run chmod 600 "$target_path"
}

create_local_config() {
  local existing_provider=""
  local provider_example
  local provider_config

  if [[ -e "$SOURCE_DIR/.env" ]]; then
    success "Keeping existing private config: .env"
    existing_provider="$(
      awk -F= '
        /^[[:space:]]*AI_PROVIDER[[:space:]]*=/ {
          value = $2
          gsub(/^[[:space:]]+|[[:space:]]+$/, "", value)
          print value
          exit
        }
      ' "$SOURCE_DIR/.env"
    )"
    if [[ "$existing_provider" =~ ^[a-z0-9][a-z0-9_-]*$ ]]; then
      if [[ "$existing_provider" != "$PROVIDER" ]]; then
        warn "Existing AI_PROVIDER=$existing_provider takes precedence over --provider $PROVIDER"
      fi
      PROVIDER="$existing_provider"
    fi
  else
    info "Creating .env with AI_PROVIDER=$PROVIDER"
    if [[ "$DRY_RUN" -eq 1 ]]; then
      printf '  create %q with mode 600\n' "$SOURCE_DIR/.env"
    else
      (umask 077; printf 'AI_PROVIDER=%s\n' "$PROVIDER" > "$SOURCE_DIR/.env")
    fi
  fi

  provider_example="$SOURCE_DIR/config/providers/$PROVIDER.example.json"
  provider_config="$SOURCE_DIR/config/providers/$PROVIDER.json"
  if [[ ! -f "$provider_config" && ! -f "$provider_example" && "$DRY_RUN" -eq 0 ]]; then
    die "provider template not found: $provider_example"
  fi

  install_private_file \
    "$SOURCE_DIR/config/app.example.json" \
    "$SOURCE_DIR/config/app.json"
  if [[ ! -e "$provider_config" ]]; then
    install_private_file "$provider_example" "$provider_config"
  else
    success "Keeping existing private config: config/providers/$PROVIDER.json"
  fi
  install_private_file \
    "$SOURCE_DIR/prompt-routes.example.json" \
    "$SOURCE_DIR/prompt-routes.json"
}

install_node_dependencies() {
  info "Installing locked npm dependencies"
  if [[ "$DRY_RUN" -eq 1 ]]; then
    printf '  cd %q && npm ci\n' "$SOURCE_DIR"
  else
    (cd "$SOURCE_DIR" && npm ci)
  fi

  if [[ "$WITH_BROWSER" -eq 1 ]]; then
    info "Installing Playwright Chromium"
    if [[ "$DRY_RUN" -eq 1 ]]; then
      printf '  cd %q && npx playwright install chromium\n' "$SOURCE_DIR"
    else
      (cd "$SOURCE_DIR" && npx playwright install chromium)
    fi
  fi
}

check_config() {
  [[ "$DRY_RUN" -eq 0 ]] || return 0
  info "Checking the generated configuration"
  if (cd "$SOURCE_DIR" && npm run config:check); then
    success "Configuration is valid"
  else
    warn "Configuration needs provider credentials or model settings; edit config/providers/$PROVIDER.json"
  fi
}

setup_hermes_provider() {
  [[ "$PROVIDER" == "hermes" ]] || return 0

  local setup_args=()
  if [[ "$DRY_RUN" -eq 1 ]]; then
    setup_args+=(--dry-run)
  fi
  if [[ "$HERMES_PROXY_DNS" -eq 1 ]]; then
    setup_args+=(--proxy-dns)
  fi

  info "Connecting to Hermes Gateway and enabling web/browser tools"
  if [[ "$DRY_RUN" -eq 1 ]]; then
    printf '  cd %q && npm run hermes:setup --' "$SOURCE_DIR"
    printf ' %q' "${setup_args[@]}"
    printf '\n'
  elif ! (cd "$SOURCE_DIR" && npm run hermes:setup -- "${setup_args[@]}"); then
    die "Hermes setup failed; check that Hermes Agent is installed and ~/.hermes/.env contains API_SERVER_KEY"
  fi
}

printf '\n%s\n\n' "$PROJECT_NAME"
resolve_source_dir
ensure_node
ensure_imsg
install_node_dependencies
create_local_config
setup_hermes_provider
check_config

printf '\n'
success "Installation finished in $SOURCE_DIR"
printf '%s\n' \
  "Next:" \
  "  1. Grant your terminal Full Disk Access and Messages automation permission." \
  "  2. Review config/app.json; auto_reply is disabled by default." \
  "  3. Configure config/providers/$PROVIDER.json if the installer did not import it." \
  "  4. Run: cd \"$SOURCE_DIR\" && npm start"

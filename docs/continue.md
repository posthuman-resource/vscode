# posthuman-vscode Project Status

## Directory
```
/home/mike/Development/posthuman-vscode
```

## What This Is

A fork of VS Code designed to be a personal portfolio website that IS VS Code. Users navigate content by browsing files in the sidebar. Based on openvscode-server (Gitpod's web-deployable VS Code fork).

## Git Remote Setup

```bash
# Three remotes configured:
origin     git@github.com:posthuman-resource/vscode.git      # Your fork
upstream   git@github.com:microsoft/vscode.git               # Microsoft's VS Code
openvscode git@github.com:gitpod-io/openvscode-server.git    # Gitpod's web version
```

## Branches

- `main` - synced with upstream/main (vanilla Microsoft VS Code)
- `posthuman/main` - **THE WORKING BRANCH** - merged openvscode + upstream with custom branding

**Always work on `posthuman/main`:**
```bash
git checkout posthuman/main
```

## What Was Customized

### product.json Changes
- `nameShort`: "posthuman"
- `nameLong`: "posthuman - Portfolio IDE"
- `applicationName`: "posthuman-code"
- `enableTelemetry`: false
- Extension gallery: Open VSX (not Microsoft's)
- All URLs point to `posthuman-resource/vscode` repo

### Preserved from openvscode-server
- Web server functionality
- `npm run server:init` script
- `npm run server:smoketest` script
- Browser workbench code

## Next Steps

### 1. Set Up Development Environment
```bash
cd /home/mike/Development/posthuman-vscode
git checkout posthuman/main

# Install dependencies (uses npm, not yarn despite what some docs say)
npm install

# Initialize for server mode
npm run server:init
```

### 2. Build the Web Server
```bash
# Build for web (Linux x64)
npm run gulp vscode-reh-web-linux-x64-min

# Output will be in: ../vscode-reh-web-linux-x64/
```

### 3. Run Locally
```bash
# After build, run the server
../vscode-reh-web-linux-x64/bin/openvscode-server --host 0.0.0.0 --port 3000
```

### 4. Create Custom Extension
Create `extensions/posthuman-welcome/` with:
- Welcome panel (Webview API)
- MDX file renderer
- Read-only mode enforcement
- GitHub auth integration

### 5. Docker Setup
Create Docker configuration for Hetzner deployment with:
- Resource limits (`--memory=512m --cpus=0.5 --pids-limit=50`)
- Read-only filesystem with tmpfs
- Traefik reverse proxy for HTTPS

## Key Files

| File | Purpose |
|------|---------|
| `product.json` | Branding, telemetry settings, extension gallery |
| `src/vs/server/node/` | Web server code |
| `src/vs/code/browser/workbench/` | Browser workbench |
| `package.json` | Scripts including server:init |

## Syncing with Upstream

To pull latest Microsoft VS Code changes:
```bash
git checkout posthuman/main
git fetch upstream
git merge upstream/main
# Resolve any conflicts, keeping our customizations in product.json
git push origin posthuman/main
```

## Syncing with openvscode-server

If openvscode-server has important web patches:
```bash
git fetch openvscode
# Cherry-pick specific commits or review their changes
git log openvscode/main --oneline
```

## Architecture Notes

- VS Code source is MIT licensed (the binary is not, but source is)
- openvscode-server patches VS Code to run as a web server
- We merged both and added custom branding
- Extension marketplace uses Open VSX (open source alternative)
- Catppuccin theme will be pre-installed later

## Hosting Plan

- **Host**: Hetzner CX21 (~€4.50/month)
- **Container**: Docker with strict resource limits
- **Auth**: GitHub OAuth for write access
- **Domain**: posthuman.help (TBD)

## Related Project

The old React/TanStack Router project is at:
```
/home/mike/Development/posthuman-help
```
That project will be archived. This VS Code fork replaces it.

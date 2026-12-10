set working-directory := '../..'

# Bundle for Bun, not a standalone executable. plugin-host is a second entry
# because the CLI spawns it as its own process to run handler plugins.
build:
    /usr/bin/time -p bun build src/js/src/cli.ts src/js/src/plugin-host.ts --target=bun --outdir src/js/dist

smoke:
    /usr/bin/time -p sh utils/scripts/smoke.sh "$(command -v bun)" "$(pwd)/src/js/dist/cli.js"

# Backend plugins (#68): Bun port only, fake backends in a temporary plugin root.
backend-smoke:
    /usr/bin/time -p python3 utils/scripts/backend-smoke.py -- "$(command -v bun)" "$(pwd)/src/js/dist/cli.js"

# The oracle-lookup SDK (#75): bun test under a temporary MAW_HOME.
test:
    cd src/js && /usr/bin/time -p bun test

check: build smoke backend-smoke test

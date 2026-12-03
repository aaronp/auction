.PHONY: install dev test typecheck build

node_modules: package.json
	bun install
	@touch node_modules

install: node_modules

dev: node_modules
	bun run dev

test: node_modules
	bun run test

typecheck: node_modules
	bun run typecheck

build: node_modules
	bun run build

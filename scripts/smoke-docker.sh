#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
image="dellivery-p0-$$-$RANDOM:smoke"
trap 'docker image rm "$image" >/dev/null 2>&1 || true' EXIT

docker build --no-cache -t "$image" .
docker run --rm --network none --entrypoint node "$image" --input-type=module -e '
  import assert from "node:assert/strict";
  import { existsSync, readFileSync } from "node:fs";
  import express from "express";
  import { MongoClient } from "mongodb";
  assert.notEqual(process.getuid(), 0);
  assert.equal(process.env.NODE_ENV, "production");
  assert.equal(process.env.MONGODB_URI, undefined);
  assert.equal(existsSync(".env"), false);
  const html = readFileSync("web/dist/index.html", "utf8");
  assert.match(html, /Dellivery NDR Rescue/);
  const asset = html.match(/src="(\/assets\/[^\"]+\.js)"/)?.[1];
  assert.ok(asset && existsSync(`web/dist${asset}`));
  assert.equal(typeof express, "function");
  assert.equal(typeof MongoClient, "function");
'

# Without external Atlas configuration the production entrypoint must fail safely.
if output=$(docker run --rm --network none "$image" 2>&1); then
  echo 'App unexpectedly started without an Atlas URI' >&2
  exit 1
fi
grep -Fxq 'Invalid server config: MONGODB_URI' <<<"$output"
echo 'App-only production image, static assets, and missing-Atlas-config guard verified.'

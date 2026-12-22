#!/bin/zsh
# 웹을 filmchest.pages.dev에 올린다. 버전을 올리지 않았으면 멈춘다.
# 갤럭시도 함께 낼 때는 build-android.sh를 먼저 돌린다 (APK가 웹에 실려 올라간다).
set -e
cd "$(dirname "$0")/.."
node scripts/check-version.mjs web
cd web
npm run build
node -p "JSON.stringify({ version: require('../galaxy/app.json').expo.version })" > dist/version.json
npx --yes wrangler@4.156.1 pages deploy dist --project-name filmchest --branch main --commit-dirty=true

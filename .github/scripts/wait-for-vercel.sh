#!/usr/bin/env bash
# Waits until the Vercel project is serving the given commit's frontend.
#
# Vercel auto-deploys on push and reports each deployment to GitHub (Deployments API). We find
# the deployment for this SHA that belongs to the given Vercel project and wait for "success".
#
# Vercel can skip a commit that changes nothing under its root directory (client/). Then no
# deployment for the SHA ever appears. After NO_DEPLOY_SECONDS (default 120) with none registered,
# we accept the project's latest successful deployment only if nothing under $FRONTEND_PATH
# differs between that deployment's commit and the SHA (GitHub compare API). We never accept a site
# just because it answers over HTTP: that could be the OLD build, and tests would run against it.
# If neither a deployment nor an identical-code build is found, the script times out and fails.
#
# Needs: GH_TOKEN (deployments: read). web-url is only used in log messages.
#
# Usage: wait-for-vercel.sh <owner/repo> <full-sha> <vercel-project-name> <web-url> [timeout-seconds]
# Env:   FRONTEND_PATH     repo directory Vercel deploys from (default: client)
#        NO_DEPLOY_SECONDS seconds to wait for a deployment of the SHA before checking identical code (default: 120)
#        POLL_SECONDS      seconds between polls (default: 15)
set -euo pipefail

repo="${1:?owner/repo required}"
sha="${2:?commit sha required}"
project="${3:?vercel project name required}"
web_url="${4:?web url required}"
timeout="${5:-900}"

frontend_path="${FRONTEND_PATH:-client}"
no_deploy_after="${NO_DEPLOY_SECONDS:-120}"
poll="${POLL_SECONDS:-15}"
start=$(date +%s)
deadline=$(( start + timeout ))
checked=""

# Succeeds when nothing under $frontend_path differs between commit $1 and $sha.
# Fails (=> keep waiting) on any doubt: unknown commit, API error, or a truncated file list.
frontend_code_unchanged_since() {
  local out total changed
  out="$(gh api "repos/${repo}/compare/${1}...${sha}" 2>/dev/null \
        | jq -r --arg p "${frontend_path}/" '[(.files // [] | length), ([(.files // [])[].filename | select(startswith($p))] | length)] | @tsv' 2>/dev/null)" || return 1
  [ -n "$out" ] || return 1
  total="${out%%$'\t'*}"
  changed="${out##*$'\t'}"
  # The compare API lists at most 300 files; a full page may hide changes under $frontend_path.
  [ "$total" -lt 300 ] && [ "$changed" -eq 0 ]
}

# Prints the commit of the newest successful deployment of the project (empty if none in the last 100).
latest_live_commit() {
  local ids id state
  ids="$(gh api "repos/${repo}/deployments?per_page=100" 2>/dev/null \
        | jq -r --arg p "$project" '[.[] | select(.environment | endswith($p))] | sort_by(.created_at) | reverse | .[:10][] | "\(.id) \(.sha)"' 2>/dev/null || true)"
  while read -r id live_sha; do
    [ -n "$id" ] || continue
    state="$(gh api "repos/${repo}/deployments/${id}/statuses" --jq '.[0].state // "pending"' 2>/dev/null || true)"
    if [ "$state" = "success" ]; then echo "$live_sha"; return 0; fi
  done <<< "$ids"
}

echo "Waiting for Vercel project '${project}' (${web_url}) to deploy ${sha:0:7} (timeout ${timeout}s)"
while :; do
  now=$(date +%s)

  # Environment names look like "Preview – <project>" / "Production – <project>".
  id="$(gh api "repos/${repo}/deployments?sha=${sha}&per_page=100" 2>/dev/null \
        | jq -r --arg p "$project" '[.[] | select(.environment | endswith($p))] | sort_by(.created_at) | last | .id // empty' 2>/dev/null || true)"

  if [ -n "$id" ]; then
    state="$(gh api "repos/${repo}/deployments/${id}/statuses" --jq '.[0].state // "pending"')"
    echo "  deployment ${id}: ${state}"
    case "$state" in
      success) echo "Vercel deployment is live on ${sha:0:7}"; exit 0 ;;
      failure|error)
        echo "::error::Vercel deployment ${id} for '${project}' ended in state '${state}'"
        exit 1 ;;
    esac
  elif [ $(( now - start )) -ge "$no_deploy_after" ]; then
    live="$(latest_live_commit || true)"
    if [ -n "$live" ] && [ "$live" != "$checked" ]; then
      checked="$live"
      if frontend_code_unchanged_since "$live"; then
        echo "Vercel serves ${live:0:7}; nothing under ${frontend_path}/ changed between ${live:0:7} and ${sha:0:7}, so Vercel has no new build to deploy. Treating it as live."
        exit 0
      fi
    fi
    echo "  no deployment for '${project}' at ${sha:0:7} yet (latest live: '${live:0:7}')"
  else
    echo "  no deployment for '${project}' registered yet"
  fi

  if [ "$now" -ge "$deadline" ]; then
    echo "::error::Timed out waiting for Vercel project '${project}' to deploy ${sha:0:7} (check the project name and that its GitHub deployments are reported)"
    exit 1
  fi
  sleep "$poll"
done

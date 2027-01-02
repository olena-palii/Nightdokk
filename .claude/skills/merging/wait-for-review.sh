#!/bin/sh
# Waits until a review agent has answered on this exact commit, then prints what it said.
#
#   wait-for-review.sh <pull request> <full commit hash>
#
# Ends with 0 when there is an answer, 1 when a check failed, 2 when nothing came within an hour,
# 3 when the pull request conflicts with main, because then no check and no review starts.
set -u
[ $# -eq 2 ] && [ ${#2} -eq 40 ] || { echo "Usage: wait-for-review.sh <pull request> <full commit hash>" >&2; exit 64; }
pr=$1 sha=$2 repo='repos/{owner}/{repo}'
mark="review:$pr:$sha"
for _ in $(seq 1 120); do
  said=$(gh api "$repo/issues/$pr/comments?per_page=100" --paginate --jq ".[] | select(.body | contains(\"$mark\")) | .body" 2>/dev/null) || { sleep 30; continue; }
  found=$(gh api "$repo/pulls/$pr/reviews?per_page=100" --paginate --jq ".[] | select(.body | contains(\"$mark\")) | .body" 2>/dev/null) || { sleep 30; continue; }
  if [ -n "$said$found" ]; then
    printf '%s\n%s\n' "$said" "$found"
    gh api "$repo/pulls/$pr/comments?per_page=100" --paginate --jq ".[] | select(.original_commit_id == \"$sha\") | \"\(.id) \(.path):\(.line)\n\(.body)\n---\""
    exit 0
  fi
  if [ "$(gh pr view "$pr" --json state,mergeable --jq '.state + " " + .mergeable' 2>/dev/null)" = 'OPEN CONFLICTING' ]; then
    echo 'The pull request conflicts with main. Merge main into it first.'
    exit 3
  fi
  if gh pr checks "$pr" --json bucket --jq '.[].bucket' 2>/dev/null | grep -q fail; then
    echo "A check failed, so no review comes:"
    gh pr checks "$pr" --json name,bucket,link --jq '.[] | select(.bucket == "fail") | "\(.name) \(.link)"'
    exit 1
  fi
  sleep 30
done
echo "No review within an hour."
exit 2

#!/bin/sh
set -eu

url=$1
sha256=$2
destination=$3

curl --proto '=https' --tlsv1.2 -fsSL -o "$destination" "$url"
if ! echo "$sha256  $destination" | sha256sum -c -; then
  rm -f "$destination"
  echo "checksum mismatch for $url: expected $sha256" >&2
  exit 1
fi

#!/usr/bin/env bash
set -euo pipefail
# No workspace data is mounted in the official image. Only the runtime is copied.
image=docker.io/library/postgres@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328
docker pull "$image"
docker image inspect "$image" --format '{{index .RepoDigests 0}}' > image-digest.txt
digest=$(cat image-digest.txt)
[[ "$digest" =~ ^(docker.io/library/|library/)?postgres@sha256:[a-f0-9]{64}$ ]]
mkdir -p runtime
cid=$(docker create "$digest" true)
trap 'docker rm -f "$cid" >/dev/null' EXIT
docker run --rm --entrypoint sh "$digest" -ec '
  bindir=$(pg_config --bindir)
  sharedir=$(pg_config --sharedir)
  libdir=$(pg_config --pkglibdir)
  printf "%s\n%s\n%s\n" "$bindir" "$sharedir" "$libdir"
' > paths.txt
mapfile -t paths < paths.txt
for d in "${paths[@]}"; do
  [[ "$d" =~ ^/usr/(local/)?(lib|share)/postgresql(/[a-zA-Z0-9._-]+)*$ || "$d" == /usr/local/bin ]]
done
# Resolve Debian sample symlinks inside the pinned official image.
docker run --rm --entrypoint sh "$digest" -ec '
  b=$(pg_config --bindir); s=$(pg_config --sharedir); l=$(pg_config --pkglibdir)
  tar -C / -chf - "${b#/}" "${s#/}" "${l#/}"
' | tar -C runtime -xf -
# Copy only library dependencies from the image, not OS executables, configs,
# database files, entrypoint scripts, or credentials. Resolve symlink targets.
docker run --rm --entrypoint sh "$digest" -ec '
  for p in "$(pg_config --bindir)"/postgres "$(pg_config --bindir)"/initdb "$(pg_config --bindir)"/pg_ctl "$(pg_config --bindir)"/psql "$(pg_config --pkglibdir)"/*.so; do
    ldd "$p" 2>/dev/null || true
  done | awk "/=> \// {print \$3}" | sort -u
' > libraries.txt
mkdir -p runtime/libdeps
while IFS= read -r path; do
  [[ "$path" =~ ^/(usr/)?lib/[a-zA-Z0-9_./+-]+$ ]]
  name=$(basename "$path")
  # Keep the host loader/glibc intact: trixie to trixie.
  case "$name" in libc.so.*|libpthread.so.*|libm.so.*|libdl.so.*|librt.so.*|libresolv.so.*|libutil.so.*|libanl.so.*|ld-linux*) continue;; esac
  docker cp -L "$cid:$path" "runtime/libdeps/$name"
done < libraries.txt
cp image-digest.txt paths.txt libraries.txt runtime/
# Include hashes for each regular file. No symlinks outside the runtime.
find runtime -type l -print -delete
(cd runtime && find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS)
tar -C runtime -czf postgres18-trixie-runtime.tar.gz .
sha256sum postgres18-trixie-runtime.tar.gz > postgres18-trixie-runtime.tar.gz.sha256
du -h postgres18-trixie-runtime.tar.gz

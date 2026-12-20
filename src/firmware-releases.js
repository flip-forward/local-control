// Release manifest helpers: semver comparison and manifest parsing (pure, no Electron deps).

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

function parseSemver(v) {
  const m = SEMVER_RE.exec(String(v ?? '').trim());
  if (!m) return null;
  return {
    major: +m[1], minor: +m[2], patch: +m[3],
    pre: m[4] ? m[4].split('.') : [],
  };
}

// Returns <0, 0, >0. Invalid versions sort lowest.
function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return (pa ? 1 : 0) - (pb ? 1 : 0);
  for (const k of ['major', 'minor', 'patch']) {
    if (pa[k] !== pb[k]) return pa[k] - pb[k];
  }
  // A version without prerelease is higher than one with.
  if (!pa.pre.length || !pb.pre.length) return pb.pre.length - pa.pre.length;
  for (let i = 0; i < Math.max(pa.pre.length, pb.pre.length); i++) {
    const x = pa.pre[i];
    const y = pb.pre[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const nx = /^\d+$/.test(x);
    const ny = /^\d+$/.test(y);
    if (nx && ny) { if (+x !== +y) return +x - +y; }
    else if (nx) return -1;
    else if (ny) return 1;
    else if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

// Validates a manifest and returns well-formed releases (invalid entries dropped).
function parseManifest(json) {
  if (!json || json.schema !== 1 || !Array.isArray(json.releases)) {
    throw new Error('Unsupported firmware manifest');
  }
  return json.releases
    .filter((r) => r && parseSemver(r.version) && typeof r.flavor === 'string' && typeof r.url === 'string')
    .map((r) => ({
      version: String(r.version),
      flavor: r.flavor,
      url: r.url,
      size: Number.isFinite(r.size) ? r.size : null,
      md5: typeof r.md5 === 'string' ? r.md5.toLowerCase() : null,
      date: typeof r.date === 'string' ? r.date : '',
      notes: typeof r.notes === 'string' ? r.notes : '',
    }));
}

// Releases for `flavor` (or all if falsy), newest first, each tagged relative to `currentVersion`.
function listReleases(releases, flavor, currentVersion) {
  return releases
    .filter((r) => !flavor || r.flavor === flavor)
    .sort((a, b) => compareSemver(b.version, a.version))
    .map((r) => {
      let tag = null;
      if (currentVersion && parseSemver(currentVersion)) {
        const c = compareSemver(r.version, currentVersion);
        tag = c === 0 ? 'installed' : c > 0 ? 'newer' : 'older';
      }
      return { ...r, tag };
    });
}

module.exports = { parseSemver, compareSemver, parseManifest, listReleases };

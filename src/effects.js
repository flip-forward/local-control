// Whether text effects (SHOWCONTENT, PLAYCONTENT) are available.
const { parseSemver, compareSemver } = require('./firmware-releases');

// Hidden until tested on real modules. Until then LOCAL_CONTROL_EFFECTS=1 shows them, for any
// firmware: test builds still report an older version.
const EFFECTS_ENABLED = false;
const effectsForced = (env = process.env) => env.LOCAL_CONTROL_EFFECTS === '1';
const effectsShown = (env) => EFFECTS_ENABLED || effectsForced(env);

/** An unknown version counts as new enough, the controls say what is needed. */
function supportsEffects(version) {
  const v = parseSemver(version);
  // What a build without a version reports
  if (!v || version === '0.0.0-dev') return true;
  return compareSemver(`${v.major}.${v.minor}.${v.patch}`, '1.2.0') >= 0;
}

const isContentCommand = (command) => /^[^:]*:(SHOW|PLAY)CONTENT/.test(command);

module.exports = { effectsForced, effectsShown, supportsEffects, isContentCommand };

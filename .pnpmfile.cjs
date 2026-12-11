// sass-embedded ships no native compiler for FreeBSD: on that platform, install the pure-JS sass package instead
// Other platforms keep sass-embedded untouched
const SASS_EMBEDDED_FALLBACK_SPEC = 'npm:sass@^1.107.1'

module.exports = {
  hooks: {
    readPackage (pkg) {
      if (process.platform !== 'freebsd') return pkg

      for (const field of [ 'dependencies', 'devDependencies', 'optionalDependencies' ]) {
        if (pkg[field]?.['sass-embedded']) {
          pkg[field]['sass-embedded'] = SASS_EMBEDDED_FALLBACK_SPEC
        }
      }

      return pkg
    }
  }
}

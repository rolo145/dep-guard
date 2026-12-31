/**
 * How scfw reports an install it stopped.
 *
 * scfw exits 0 after blocking an install unless it is asked not to, so without the flag a blocked malicious package
 * looks like a successful install. The flag exists since scfw 2.2.0; older versions refuse it, which fails the install.
 *
 * @module install/scfw/blocking
 */
export const ERROR_ON_BLOCK = "--error-on-block";

/** What scfw prints when it ran nothing: a block, a declined warning, or a package manager it does not support. */
const NOT_INSTALLED = /installation request was (?:aborted|blocked)|--allow-unsupported/;

export function saysNotInstalled(output: string): boolean {
  return NOT_INSTALLED.test(output);
}

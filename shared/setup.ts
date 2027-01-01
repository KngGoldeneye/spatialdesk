/** Writes the script that turns a new rented server into a SpatialDesk, for pasting into the provider's sign-up form. */
export interface Setup { key: string; domain?: string; claudeKey?: string }
const INSTALLER = 'https://raw.githubusercontent.com/KngGoldeneye/spatialdesk/main/deploy/install.sh'

export function newKey(): string {
  const b = crypto.getRandomValues(new Uint8Array(18))
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_')
}
// Strict on purpose: these end up inside a script that runs as root.
export const DOMAIN_RE = /^(?=.{4,200}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i
export const CLAUDE_KEY_RE = /^sk-ant-[A-Za-z0-9_-]{10,300}$/
export const IP_RE = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/

export function setupScript({ key, domain, claudeKey }: Setup): string {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(key)) throw new Error('bad key')
  if (domain && !DOMAIN_RE.test(domain)) throw new Error('bad domain')
  if (claudeKey && !CLAUDE_KEY_RE.test(claudeKey)) throw new Error('bad Claude key')
  return `#!/bin/bash
export SPATIALDESK_KEY='${key}'
${claudeKey ? `export ANTHROPIC_API_KEY='${claudeKey}'\n` : ''}curl -fsSL ${INSTALLER} | bash -s -- ${domain ?? ''}`.trimEnd() + '\n'
}
/** Where that server will be found. Without a domain it has a free name made from its address. */
export const serverUrl = (ip: string, domain?: string) => `https://${domain || ip.replaceAll('.', '-') + '.sslip.io'}`

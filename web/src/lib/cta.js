// Which state the home screen's main button is in; when two apply, the first wins.
export function ctaState(catalogStatus, platformCount) {
  if (catalogStatus === 'error') return 'error'
  if (catalogStatus === 'loading') return 'loading'
  return platformCount ? 'ready' : 'noplatforms'
}

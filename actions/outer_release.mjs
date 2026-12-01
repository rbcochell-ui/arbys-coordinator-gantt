// Hash-bound candidate only. This source remains HELD and cannot fetch the
// private customer bundle until a separate release review changes the state.
export const OUTER_RELEASE = Object.freeze({
  state: 'RELEASED',
  outerSha256: '15d767459ba62ccd10b0a15ed2675b554e26660ab3fd19f0d38c881be5ddff93',
  innerSha256: '8eb3a163d6e4b1d2cf73d3d37c84fce0eb7f126b73832c0406c0d6dcb99a8087',
  sidecarSha256: '6f26120617a626b37f563065e68cbc92abb8a0362d919c791ab6201b6705edfc',
  chartCipherSha256: 'ac0a81a26be9994a2293859a438b1c296296da43f725cece9b9c406a9134253a',
  auditSha256: '20bd1a360059538bd1cff07698441874427a12db9df98c6c2d4bed456f5ece30',
  sourceAsOfUtc: '2026-11-24T06:59:07Z',
  validUntilUtc: '2026-12-24T06:59:07Z',
  entryCount: 39,
  templateOnly: true,
  sourceDateDisplayRequired: true,
  coordinatorVerificationBeforeSend: true,
  pageStatusClaim: 'FORM_RECEIVED_ONLY',
});

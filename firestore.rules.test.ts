/**
 * Security Rules Contract & Payload Verification Specification for SL TIKTOK.
 * Mirrors the "Dirty Dozen" adversarial payloads in security_spec.md.
 */
export const DIRTY_DOZEN_SPECS = [
  { name: 'Identity Spoofing on Video', path: '/videos/v1', expected: 'PERMISSION_DENIED' },
  { name: 'Privilege Escalation on Profile', path: '/users/attacker', expected: 'PERMISSION_DENIED' },
  { name: 'PII & Bank Vault Snooping', path: '/owner_settings/bank_vault', expected: 'PERMISSION_DENIED' },
  { name: 'Shadow Field Injection', path: '/videos/v1/comments/c1', expected: 'PERMISSION_DENIED' },
  { name: 'Counter Tampering', path: '/videos/v1', expected: 'PERMISSION_DENIED' },
  { name: 'Orphaned Comment', path: '/videos/nonexistent/comments/c1', expected: 'PERMISSION_DENIED' },
  { name: 'Chat Snooping', path: '/chats/a_b/messages/m1', expected: 'PERMISSION_DENIED' },
  { name: 'Chat Impersonation', path: '/chats/a_b/messages/m2', expected: 'PERMISSION_DENIED' },
  { name: 'Unauthorized Payout Approval', path: '/payout_requests/p1', expected: 'PERMISSION_DENIED' },
  { name: 'Timestamp Spoofing', path: '/videos/v2', expected: 'PERMISSION_DENIED' },
  { name: 'Terminal Status Bypass', path: '/liveRooms/room1', expected: 'PERMISSION_DENIED' },
  { name: 'Blanket List Scraping', path: '/owner_settings', expected: 'PERMISSION_DENIED' },
] as const;

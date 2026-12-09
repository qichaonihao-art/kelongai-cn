export type CreativeTaskDestination =
  | { kind: 'analysis'; id?: string; mode?: 'direct' | 'replace' }
  | { kind: 'video'; id?: string }
  | { kind: 'batch'; id: string };

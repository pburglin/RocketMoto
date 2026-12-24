import type { SupabaseClient } from '@supabase/supabase-js';

export type PendingSubmissionKind = 'route_create' | 'route_edit' | 'photo' | 'comment';
export type PendingSubmissionStatus = 'pending' | 'approved' | 'rejected';

export interface ModerationStatus {
  isAdmin: boolean;
  isTrusted: boolean;
  supported: boolean;
}

export interface PendingSubmission {
  id: string;
  authorId: string;
  kind: PendingSubmissionKind;
  targetRouteId: string | null;
  payload: Record<string, unknown>;
  status: PendingSubmissionStatus;
  reviewNote: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  publishedId: string | null;
  createdAt: string;
}

export const DEFAULT_MODERATION_STATUS: ModerationStatus = {
  isAdmin: false,
  isTrusted: true,
  supported: false,
};

function isMissingModerationSchema(code?: string): boolean {
  return ['42883', '42P01', 'PGRST202', 'PGRST205'].includes(code ?? '');
}

export async function loadModerationStatus(client: SupabaseClient): Promise<ModerationStatus> {
  const { data, error } = await client.rpc('moderation_status');
  if (error) {
    if (isMissingModerationSchema(error.code)) {
      return DEFAULT_MODERATION_STATUS;
    }
    throw Object.assign(new Error(error.message), { code: error.code });
  }
  const obj = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  return {
    isAdmin: obj.isAdmin === true,
    isTrusted: obj.isTrusted === true,
    supported: true,
  };
}

export async function submitPendingContribution(
  client: SupabaseClient,
  input: {
    kind: PendingSubmissionKind;
    targetRouteId?: string | null;
    payload: Record<string, unknown>;
  },
): Promise<{ id: string; status: 'pending'; kind: PendingSubmissionKind }> {
  const { data, error } = await client.rpc('submit_pending_contribution', {
    p_kind: input.kind,
    p_target_route_id: input.targetRouteId ?? null,
    p_payload: input.payload,
  });
  if (error) {
    throw Object.assign(new Error(error.message), { code: error.code });
  }
  const obj = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  return {
    id: String(obj.id ?? ''),
    status: 'pending',
    kind: input.kind,
  };
}

function mapSubmissionRow(row: Record<string, any>): PendingSubmission {
  return {
    id: String(row.id),
    authorId: String(row.author_id),
    kind: row.kind as PendingSubmissionKind,
    targetRouteId: typeof row.target_route_id === 'string' ? row.target_route_id : null,
    payload: row.payload && typeof row.payload === 'object' ? row.payload : {},
    status: row.status as PendingSubmissionStatus,
    reviewNote: typeof row.review_note === 'string' ? row.review_note : '',
    reviewedBy: typeof row.reviewed_by === 'string' ? row.reviewed_by : null,
    reviewedAt: typeof row.reviewed_at === 'string' ? row.reviewed_at : null,
    publishedId: typeof row.published_id === 'string' ? row.published_id : null,
    createdAt: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
  };
}

export const MODERATION_PAGE_SIZE = 20;

export async function loadMySubmissions(
  client: SupabaseClient,
  userId: string,
): Promise<PendingSubmission[]> {
  const { data, error } = await client
    .from('pending_submissions')
    .select('id,author_id,kind,target_route_id,payload,status,review_note,reviewed_by,reviewed_at,published_id,created_at')
    .eq('author_id', userId)
    .order('created_at', { ascending: false })
    .limit(MODERATION_PAGE_SIZE);
  if (error) {
    throw Object.assign(new Error(error.message), { code: error.code });
  }
  return ((data as Record<string, any>[]) ?? []).map(mapSubmissionRow);
}

export async function loadAdminPendingQueue(
  client: SupabaseClient,
): Promise<PendingSubmission[]> {
  const { data, error } = await client
    .from('pending_submissions')
    .select('id,author_id,kind,target_route_id,payload,status,review_note,reviewed_by,reviewed_at,published_id,created_at')
    .eq('status', 'pending')
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .limit(MODERATION_PAGE_SIZE);
  if (error) {
    throw Object.assign(new Error(error.message), { code: error.code });
  }
  return ((data as Record<string, any>[]) ?? []).map(mapSubmissionRow);
}

export async function reviewPendingSubmission(
  client: SupabaseClient,
  submissionId: string,
  decision: 'approve' | 'reject',
  note = '',
): Promise<{ id: string; status: 'approved' | 'rejected'; publishedId: string | null; trustGranted: boolean }> {
  const { data, error } = await client.rpc('review_pending_submission', {
    p_submission_id: submissionId,
    p_decision: decision,
    p_note: note.trim(),
  });
  if (error) {
    throw Object.assign(new Error(error.message), { code: error.code });
  }
  const obj = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  return {
    id: String(obj.id ?? submissionId),
    status: obj.status === 'approved' ? 'approved' : 'rejected',
    publishedId: typeof obj.publishedId === 'string' ? obj.publishedId : null,
    trustGranted: obj.trustGranted === true,
  };
}

export function formatSubmissionKindLabel(kind: PendingSubmissionKind): string {
  switch (kind) {
    case 'route_create':
      return 'New route';
    case 'route_edit':
      return 'Route edit';
    case 'photo':
      return 'Photo / Video';
    case 'comment':
      return 'Rider note';
  }
}

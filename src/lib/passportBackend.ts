import type { SupabaseClient } from '@supabase/supabase-js';
import { submitPendingContribution, type ModerationStatus } from './moderation.ts';
import {
  formatPublicConditionPayload,
  normalizeCheckinTags,
  type CheckinModerationStatus,
  type CheckinVisibility,
  type PassportCheckin,
  type PassportCheckinInput,
  type PerceivedDifficulty,
} from './passport.ts';

function isMissingSchemaError(code?: string): boolean {
  return ['42P01', '42883', 'PGRST202', 'PGRST205'].includes(code ?? '');
}

const MODERATION_HTTPS_RE = /^https:\/\/\S+$/;
const MODERATION_DATA_IMAGE_RE = /^data:image\/(?:png|jpe?g|gif|webp|avif);base64,[A-Za-z0-9+/=\s]+$/;
const MODERATION_MAX_URL_LENGTH = 2048;
const MODERATION_MAX_PHOTO_PAYLOAD_BYTES = 2097152;
const MODERATION_MAX_COMMENT_LENGTH = 4000;

export type CheckinShareSkippedReason =
  | 'trusted_use_route_tools'
  | 'moderation_unsupported'
  | 'nothing_to_share'
  | 'nothing_queued'
  | null;

export interface CheckinShareStatusBadge {
  label: string;
  tone: 'pending' | 'ok' | 'muted';
}

export interface PassportSaveFeedback {
  toast: string;
  warning: string | null;
}

/**
 * Formats honest user-facing feedback after a live saveOwnerPassportCheckin
 * call succeeds. Never reports a private check-in as shared, published, or approved.
 */
export function formatPassportSaveFeedback(
  result: {
    queuedForModeration: boolean;
    commentSubmissionId: string | null;
    photoSubmissionId: string | null;
    shareSkippedReason: CheckinShareSkippedReason;
    shareWarning?: string;
  },
  requestedShare: boolean,
): PassportSaveFeedback {
  if (result.shareWarning) {
    return {
      toast: 'Private check-in saved. Note queued for review, but the photo could not be queued.',
      warning: result.shareWarning,
    };
  }
  if (result.queuedForModeration) {
    if (result.commentSubmissionId && result.photoSubmissionId) {
      return {
        toast: 'Private check-in saved. Your note and photo copies were queued for moderation review.',
        warning: null,
      };
    }
    if (result.photoSubmissionId) {
      return {
        toast: 'Private check-in saved. A photo copy was queued for moderation review.',
        warning: null,
      };
    }
    return {
      toast: 'Private check-in saved. A note copy was queued for moderation review.',
      warning: null,
    };
  }
  if (requestedShare) {
    switch (result.shareSkippedReason) {
      case 'trusted_use_route_tools':
        return {
          toast: 'Private check-in saved. Share publicly from the route detail page using Rider notes and Photos.',
          warning: null,
        };
      case 'moderation_unsupported':
        return {
          toast: 'Private check-in saved. Public moderation is not enabled on this server.',
          warning: null,
        };
      case 'nothing_to_share':
        return {
          toast: 'Private check-in saved. Add a rating, difficulty, condition note, tag, or photo to send a copy for review.',
          warning: null,
        };
      case 'nothing_queued':
        return {
          toast: 'Private check-in saved. Nothing was queued for moderation.',
          warning: null,
        };
      case null:
        return { toast: 'Private check-in saved.', warning: null };
    }
  }
  return { toast: 'Private check-in saved.', warning: null };
}

/**
 * Only offer explicitly copying check-in feedback into the moderation queue
 * when the backend supports check-ins, the moderation pipeline is supported,
 * and the rider is NOT trusted (trusted riders share directly via route detail
 * Rider notes and Photos).
 */
export function canSubmitCheckinToModeration(
  moderation: ModerationStatus,
  backendSupported = true,
): boolean {
  return backendSupported && moderation.supported && !moderation.isTrusted;
}

/**
 * Honest UI badge for check-in moderation state.
 * Check-ins themselves are always private owner-only records. Only displays
 * pending/approved/rejected when backed by a real pending_submission_id so
 * legacy self-set rows without a queued submission are never shown as approved.
 */
export function describeCheckinShareStatus(
  checkin: PassportCheckin,
): CheckinShareStatusBadge | null {
  const hasSubmissionId = Boolean(checkin.pendingSubmissionId && checkin.pendingSubmissionId.trim());
  if (hasSubmissionId) {
    if (checkin.moderationStatus === 'pending') {
      return { label: 'Copy pending review', tone: 'pending' };
    }
    if (checkin.moderationStatus === 'approved') {
      return { label: 'Shared copy approved', tone: 'ok' };
    }
    if (checkin.moderationStatus === 'rejected') {
      return { label: 'Shared copy rejected', tone: 'muted' };
    }
  }
  if (checkin.visibility === 'public') {
    return { label: 'Not published', tone: 'muted' };
  }
  return null;
}

function validateModerationPhotoPayload(
  photoUrl: string,
  caption: string,
): { ok: true; payload: Record<string, unknown> } | { ok: false; error: string } {
  if (photoUrl.startsWith('data:')) {
    if (!MODERATION_DATA_IMAGE_RE.test(photoUrl)) {
      return {
        ok: false,
        error:
          'Public moderation requires a raster image upload (PNG, JPEG, GIF, WebP, or AVIF). Uncheck public sharing to keep this check-in private.',
      };
    }
    const payload = { photo_blob: photoUrl, caption };
    const byteLength = new TextEncoder().encode(JSON.stringify(payload)).length;
    if (byteLength > MODERATION_MAX_PHOTO_PAYLOAD_BYTES) {
      return {
        ok: false,
        error:
          'Photo exceeds the 2 MB moderation upload limit. Uncheck public sharing or choose a smaller image.',
      };
    }
    return { ok: true, payload };
  }

  if (photoUrl.length > MODERATION_MAX_URL_LENGTH || !MODERATION_HTTPS_RE.test(photoUrl)) {
    return {
      ok: false,
      error:
        'Public moderation requires a valid HTTPS photo URL (up to 2,048 characters). Uncheck public sharing to keep this check-in private.',
    };
  }
  return { ok: true, payload: { photo_url: photoUrl, caption } };
}

interface CheckinRow {
  id: string;
  user_id: string;
  route_id: string;
  completion_id: string | null;
  accuracy_rating: number | null;
  perceived_difficulty: string | null;
  conditions_summary: string | null;
  conditions_tags: unknown;
  photo_url: string | null;
  visibility: string;
  moderation_status: string;
  pending_submission_id: string | null;
  created_at: string;
  updated_at: string;
}

function rowToCheckin(row: CheckinRow): PassportCheckin {
  const diff =
    row.perceived_difficulty === 'Moderate' ||
    row.perceived_difficulty === 'Technical' ||
    row.perceived_difficulty === 'Backcountry'
      ? (row.perceived_difficulty as PerceivedDifficulty)
      : null;
  const rating =
    row.accuracy_rating !== null &&
    Number.isInteger(row.accuracy_rating) &&
    row.accuracy_rating >= 1 &&
    row.accuracy_rating <= 5
      ? (row.accuracy_rating as 1 | 2 | 3 | 4 | 5)
      : null;
  const visibility: CheckinVisibility = row.visibility === 'public' ? 'public' : 'private';
  const moderationStatus: CheckinModerationStatus =
    row.moderation_status === 'pending' ||
    row.moderation_status === 'approved' ||
    row.moderation_status === 'rejected'
      ? row.moderation_status
      : 'not_submitted';

  return {
    id: String(row.id),
    userId: String(row.user_id),
    routeId: String(row.route_id),
    completionId: typeof row.completion_id === 'string' ? row.completion_id : null,
    accuracyRating: rating,
    perceivedDifficulty: diff,
    conditionsSummary: typeof row.conditions_summary === 'string' ? row.conditions_summary : '',
    conditionsTags: normalizeCheckinTags(row.conditions_tags),
    photoUrl: typeof row.photo_url === 'string' && row.photo_url.trim() ? row.photo_url : null,
    visibility,
    moderationStatus,
    pendingSubmissionId:
      typeof row.pending_submission_id === 'string' ? row.pending_submission_id : null,
    createdAt: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
  };
}

export async function loadOwnerPassportCheckins(
  client: SupabaseClient | null,
  userId: string,
): Promise<{ supported: boolean; checkins: PassportCheckin[]; error?: string }> {
  if (!client) return { supported: false, checkins: [] };
  const { data, error } = await client
    .from('passport_checkins')
    .select(
      'id,user_id,route_id,completion_id,accuracy_rating,perceived_difficulty,conditions_summary,conditions_tags,photo_url,visibility,moderation_status,pending_submission_id,created_at,updated_at',
    )
    .eq('user_id', userId)
    .order('updated_at', { ascending: false });

  if (error) {
    if (isMissingSchemaError(error.code)) return { supported: false, checkins: [] };
    return { supported: true, checkins: [], error: error.message || 'Could not load check-ins.' };
  }
  const rows = (data as CheckinRow[] | null) ?? [];
  return { supported: true, checkins: rows.map(rowToCheckin) };
}

export async function saveOwnerPassportCheckin(params: {
  client: SupabaseClient | null;
  userId: string;
  routeId: string;
  completionId: string | null;
  existingId: string | null;
  input: PassportCheckinInput;
  moderation: ModerationStatus;
  /** Explicit opt-in consent required before copying any check-in data to moderation. */
  shareViaModeration?: boolean;
}): Promise<
  | {
      ok: true;
      supported: true;
      checkin: PassportCheckin;
      queuedForModeration: boolean;
      commentSubmissionId: string | null;
      photoSubmissionId: string | null;
      shareSkippedReason: CheckinShareSkippedReason;
      shareWarning?: string;
    }
  | { ok: false; supported: boolean; error: string }
> {
  const client = params.client;
  if (!client) return { ok: false, supported: false, error: 'Backend unavailable in demo mode.' };

  // Passport check-ins always remain private owner-only records.
  // Clients never self-set moderation_status to 'approved' or 'rejected'.
  let moderationStatus: Extract<CheckinModerationStatus, 'not_submitted' | 'pending'> = 'not_submitted';
  let pendingSubmissionId: string | null = null;
  let queuedForModeration = false;
  let commentSubmissionId: string | null = null;
  let photoSubmissionId: string | null = null;
  let shareSkippedReason: CheckinShareSkippedReason = null;
  let shareWarning: string | undefined;

  const cleanPhotoUrl =
    params.input.photoUrl && params.input.photoUrl.trim() ? params.input.photoUrl.trim() : null;
  const requestedShare = params.shareViaModeration === true;

  if (requestedShare) {
    if (!params.moderation.supported) {
      shareSkippedReason = 'moderation_unsupported';
    } else if (params.moderation.isTrusted) {
      shareSkippedReason = 'trusted_use_route_tools';
    } else {
      const tempCheckin: PassportCheckin = {
        id: params.existingId ?? 'temp',
        userId: params.userId,
        routeId: params.routeId,
        completionId: params.completionId,
        accuracyRating: params.input.accuracyRating,
        perceivedDifficulty: params.input.perceivedDifficulty,
        conditionsSummary: params.input.conditionsSummary,
        conditionsTags: params.input.conditionsTags,
        photoUrl: cleanPhotoUrl,
        visibility: 'private',
        moderationStatus: 'not_submitted',
        pendingSubmissionId: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      const commentPayload = formatPublicConditionPayload(tempCheckin);
      const commentContent = commentPayload.content.trim();
      const hasComment = commentContent.length > 0;
      const caption = params.input.conditionsSummary.trim().slice(0, 120);

      if (!hasComment && !cleanPhotoUrl) {
        shareSkippedReason = 'nothing_to_share';
      } else {
        // Preflight validate both payloads against SQL RPC rules before queuing anything.
        if (hasComment && commentContent.length > MODERATION_MAX_COMMENT_LENGTH) {
          return {
            ok: false,
            supported: true,
            error: 'Check-in summary is too long for public moderation (max 4,000 characters).',
          };
        }

        let validatedPhotoPayload: Record<string, unknown> | null = null;
        if (cleanPhotoUrl) {
          const photoCheck = validateModerationPhotoPayload(cleanPhotoUrl, caption);
          if (!photoCheck.ok) {
            return { ok: false, supported: true, error: photoCheck.error };
          }
          validatedPhotoPayload = photoCheck.payload;
        }

        if (hasComment) {
          try {
            const submitted = await submitPendingContribution(client, {
              kind: 'comment',
              targetRouteId: params.routeId,
              payload: { content: commentContent },
            });
            const id = submitted.id.trim();
            commentSubmissionId = id || null;
          } catch (e) {
            return {
              ok: false,
              supported: true,
              error: e instanceof Error ? e.message : 'Could not submit feedback for moderation.',
            };
          }
        }

        if (validatedPhotoPayload) {
          try {
            const submitted = await submitPendingContribution(client, {
              kind: 'photo',
              targetRouteId: params.routeId,
              payload: validatedPhotoPayload,
            });
            const id = submitted.id.trim();
            photoSubmissionId = id || null;
          } catch (e) {
            const msg = e instanceof Error ? e.message : 'Could not submit photo for moderation.';
            if (commentSubmissionId) {
              shareWarning = `Your condition note was queued for review, but the photo could not be queued: ${msg}`;
            } else {
              return {
                ok: false,
                supported: true,
                error: msg,
              };
            }
          }
        }

        pendingSubmissionId = commentSubmissionId ?? photoSubmissionId;
        if (pendingSubmissionId) {
          moderationStatus = 'pending';
          queuedForModeration = true;
        } else {
          moderationStatus = 'not_submitted';
          queuedForModeration = false;
          shareSkippedReason = 'nothing_queued';
        }
      }
    }
  }

  const record = {
    user_id: params.userId,
    route_id: params.routeId,
    completion_id: params.completionId,
    accuracy_rating: params.input.accuracyRating,
    perceived_difficulty: params.input.perceivedDifficulty,
    conditions_summary: params.input.conditionsSummary,
    conditions_tags: params.input.conditionsTags,
    photo_url: cleanPhotoUrl,
    visibility: 'private' as const,
    moderation_status: moderationStatus,
    pending_submission_id: pendingSubmissionId,
  };

  const query = params.existingId
    ? client
        .from('passport_checkins')
        .update(record)
        .eq('id', params.existingId)
        .eq('user_id', params.userId)
        .select(
          'id,user_id,route_id,completion_id,accuracy_rating,perceived_difficulty,conditions_summary,conditions_tags,photo_url,visibility,moderation_status,pending_submission_id,created_at,updated_at',
        )
        .single()
    : client
        .from('passport_checkins')
        .insert(record)
        .select(
          'id,user_id,route_id,completion_id,accuracy_rating,perceived_difficulty,conditions_summary,conditions_tags,photo_url,visibility,moderation_status,pending_submission_id,created_at,updated_at',
        )
        .single();

  const { data, error } = await query;
  if (error) {
    if (isMissingSchemaError(error.code)) {
      return {
        ok: false,
        supported: false,
        error: queuedForModeration
          ? 'A copy was queued for moderation, but the RM-303 migration must be applied to save check-ins online. Check My submissions.'
          : 'Apply the RM-303 migration to save check-ins online.',
      };
    }
    const baseMsg = error.message || 'Could not save check-in.';
    return {
      ok: false,
      supported: true,
      error: queuedForModeration
        ? `A copy was queued for moderation, but saving your private check-in failed: ${baseMsg} Check My submissions for queued items.`
        : baseMsg,
    };
  }

  return {
    ok: true,
    supported: true,
    checkin: rowToCheckin(data as CheckinRow),
    queuedForModeration,
    commentSubmissionId,
    photoSubmissionId,
    shareSkippedReason,
    ...(shareWarning ? { shareWarning } : {}),
  };
}

export async function deleteOwnerPassportCheckin(
  client: SupabaseClient | null,
  userId: string,
  checkinId: string,
): Promise<{ ok: boolean; supported: boolean; error?: string }> {
  if (!client) return { ok: false, supported: false };
  const { error } = await client
    .from('passport_checkins')
    .delete()
    .eq('id', checkinId)
    .eq('user_id', userId);
  if (error) {
    if (isMissingSchemaError(error.code)) return { ok: false, supported: false };
    return { ok: false, supported: true, error: error.message || 'Could not remove check-in.' };
  }
  return { ok: true, supported: true };
}
